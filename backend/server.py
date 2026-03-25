import asyncio
import io
import os
import re
import json
import httpx
import google.generativeai as genai
from dotenv import load_dotenv
from collections import defaultdict
from time import time

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
from docx import Document
from docx.shared import Pt
from docx.enum.text import WD_LINE_SPACING

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
PATENTSVIEW_API_KEY = os.getenv("PATENTSVIEW_API_KEY", "")
PATENTSVIEW_BASE = "https://search.patentsview.org/api/v1/patent"
PATENTSVIEW_CITATIONS = "https://search.patentsview.org/api/v1/patent/us_patent_citation"

if GEMINI_API_KEY:
    genai.configure(api_key=GEMINI_API_KEY)

app = FastAPI(title="Edison Intelligence API")

CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*").split(",")
if "*" in CORS_ORIGINS:
    allow_origins = ["*"]
else:
    allow_origins = [o.strip() for o in CORS_ORIGINS if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Simple in-memory rate limit: 60 req/min per IP for /api/*
_rate_limit: dict[str, list[float]] = defaultdict(list)
RATE_LIMIT_REQUESTS = 60
RATE_LIMIT_WINDOW = 60  # seconds


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    if not request.url.path.startswith("/api/"):
        return await call_next(request)
    client = request.client.host if request.client else "unknown"
    now = time()
    window_start = now - RATE_LIMIT_WINDOW
    _rate_limit[client] = [t for t in _rate_limit[client] if t > window_start]
    if len(_rate_limit[client]) >= RATE_LIMIT_REQUESTS:
        return JSONResponse(
            status_code=429,
            content={"detail": "Too many requests. Please wait a minute."},
        )
    _rate_limit[client].append(now)
    return await call_next(request)


# ── Request / Response Models ────────────────────────────────────────────────

class AnalyzeRequest(BaseModel):
    text: str

class SearchRequest(BaseModel):
    """Supports either query_groups (parenthesized boolean expressions) or legacy keywords."""
    keywords: list[str] = []
    query_groups: list[str] | None = None  # e.g. ["(A AND B) OR (C)", "(D AND E)"]
    kind_codes: list[str] = []
    cpc_codes: list[str] = []
    sort_by: str = "date"
    after: list | None = None
    date_from: str | None = None  # YYYY-MM-DD
    date_to: str | None = None

class ClaimRequest(BaseModel):
    invention_text: str
    prior_art: list[dict]
    num_independent: int = 1
    num_dependent: int = 3


class ExportRequest(BaseModel):
    format: str  # "docx" | "pdf"
    claims: str


class ValidateRequest(BaseModel):
    claims: str


class StrategyStepRequest(BaseModel):
    """Body for USPTO strategy steps. text is required; other fields are optional context from prior steps."""
    text: str
    decomposition: dict | list | None = None
    synonym_expansion: dict | None = None
    cpc_candidates: dict | None = None
    boolean_queries: dict | list | None = None


# ── Helpers ──────────────────────────────────────────────────────────────────

async def call_gemini(system: str, user_message: str) -> str:
    if not GEMINI_API_KEY:
        raise HTTPException(503, "GEMINI_API_KEY not configured — get a free key at https://aistudio.google.com/apikey")
    last_err = None
    for attempt in range(3):
        try:
            model = genai.GenerativeModel(
                model_name="gemini-flash-lite-latest",
                system_instruction=system,
            )
            response = await model.generate_content_async(user_message)
            return response.text
        except Exception as e:
            last_err = e
            error_msg = str(e)
            print(f"[Gemini] Attempt {attempt+1} failed: {type(e).__name__}: {error_msg}")
            if "RESOURCE_EXHAUSTED" in error_msg or "429" in error_msg:
                if attempt < 2:
                    await asyncio.sleep(2 ** attempt)
                    continue
                raise HTTPException(
                    429,
                    "High demand — please wait 30 seconds and try again. Check https://aistudio.google.com for limits.",
                )
            raise HTTPException(502, f"Gemini API error: {error_msg}")
    raise HTTPException(502, f"Gemini API error: {str(last_err)}")


def _keyword_to_clause(kw: str) -> dict:
    """Parse keyword with optional AND/OR. Returns a clause for title OR abstract match."""
    kw = kw.strip()
    if " AND " in kw.upper():
        parts = re.split(r"\s+AND\s+", kw, flags=re.IGNORECASE)
        sub_clauses = []
        for p in parts:
            p = p.strip()
            if p:
                sub_clauses.append({"_or": [
                    {"_text_all": {"patent_abstract": p}},
                    {"_text_all": {"patent_title": p}},
                ]})
        return {"_and": sub_clauses} if len(sub_clauses) > 1 else sub_clauses[0]
    if " OR " in kw.upper():
        parts = re.split(r"\s+OR\s+", kw, flags=re.IGNORECASE)
        sub_clauses = []
        for p in parts:
            p = p.strip()
            if p:
                sub_clauses.append({"_or": [
                    {"_text_all": {"patent_abstract": p}},
                    {"_text_all": {"patent_title": p}},
                ]})
        return {"_or": sub_clauses} if len(sub_clauses) > 1 else sub_clauses[0]
    return {"_or": [
        {"_text_all": {"patent_abstract": kw}},
        {"_text_all": {"patent_title": kw}},
    ]}


def _text_term_clause(phrase: str) -> dict:
    """One search phrase → match patent_title OR patent_abstract."""
    phrase = phrase.strip()
    if not phrase:
        return {"_text_all": {"patent_abstract": "patent"}}
    return {"_or": [
        {"_text_all": {"patent_abstract": phrase}},
        {"_text_all": {"patent_title": phrase}},
    ]}


def _parse_boolean_expression(s: str) -> dict:
    """
    Parse a boolean search string with parentheses, AND, OR.
    E.g. "(machine learning AND classification) OR (neural network)" -> PatentsView query clause.
    """
    s = s.strip()
    if not s:
        return {"_text_all": {"patent_abstract": "patent"}}

    # Tokenize: split by ( ) and by AND/OR as whole words; collect keywords (may be multi-word).
    tokens: list[tuple[str, str]] = []  # ("paren"|"op"|"kw", value)
    i = 0
    n = len(s)
    while i < n:
        while i < n and s[i] in " \t\n":
            i += 1
        if i >= n:
            break
        if s[i] == "(":
            tokens.append(("paren", "("))
            i += 1
            continue
        if s[i] == ")":
            tokens.append(("paren", ")"))
            i += 1
            continue
        # Collect keyword or AND/OR
        start = i
        while i < n and (s[i] not in "()" or (start < i and s[i] in "()")):  # allow paren inside word? No - skip
            if s[i] in "()":
                break
            i += 1
        word = s[start:i].strip()
        if not word:
            continue
        u = word.upper()
        if u == "AND":
            tokens.append(("op", "AND"))
        elif u == "OR":
            tokens.append(("op", "OR"))
        else:
            tokens.append(("kw", word))

    def parse_expr(pos: int) -> tuple[dict, int]:
        # expr = term (OR term)*
        clause, pos = parse_term(pos)
        while pos < len(tokens) and tokens[pos] == ("op", "OR"):
            pos += 1
            right, pos = parse_term(pos)
            clause = {"_or": [clause, right]}
        return clause, pos

    def parse_term(pos: int) -> tuple[dict, int]:
        # term = factor (AND factor)*
        clause, pos = parse_factor(pos)
        while pos < len(tokens) and tokens[pos] == ("op", "AND"):
            pos += 1
            right, pos = parse_factor(pos)
            clause = {"_and": [clause, right]}
        return clause, pos

    def parse_factor(pos: int) -> tuple[dict, int]:
        if pos >= len(tokens):
            return {"_text_all": {"patent_abstract": "patent"}}, pos
        if tokens[pos] == ("paren", "("):
            pos += 1
            clause, pos = parse_expr(pos)
            if pos < len(tokens) and tokens[pos] == ("paren", ")"):
                pos += 1
            return clause, pos
        if tokens[pos][0] == "kw":
            kw = tokens[pos][1]
            pos += 1
            return _text_term_clause(kw), pos
        return {"_text_all": {"patent_abstract": "patent"}}, pos

    try:
        clause, pos = parse_expr(0)
        while pos < len(tokens):
            right, pos = parse_expr(pos)
            clause = {"_or": [clause, right]}
        return clause
    except Exception:
        return _text_term_clause(s)


def build_patentsview_query(
    keywords: list[str],
    kind_codes: list[str],
    cpc_codes: list[str],
    date_from: str | None = None,
    date_to: str | None = None,
    query_groups: list[str] | None = None,
) -> dict:
    """Build a PatentsView API query. Uses query_groups (parenthesized boolean) if provided; else keywords."""
    if query_groups:
        group_clauses = []
        for g in query_groups:
            g = g.strip()
            if g:
                group_clauses.append(_parse_boolean_expression(g))
        if group_clauses:
            text_clause = {"_or": group_clauses} if len(group_clauses) > 1 else group_clauses[0]
        else:
            text_clause = {"_text_all": {"patent_abstract": "patent"}}
    else:
        keyword_clauses = [_keyword_to_clause(kw) for kw in keywords if kw.strip()]
        if len(keyword_clauses) > 1:
            text_clause = {"_or": keyword_clauses}
        elif keyword_clauses:
            text_clause = keyword_clauses[0]
        else:
            text_clause = {"_text_all": {"patent_abstract": "patent"}}

    clauses = [text_clause]
    if kind_codes:
        clauses.append({"wipo_kind": kind_codes})
    if cpc_codes:
        clauses.append({"cpc_at_issue.cpc_group_id": cpc_codes})
    if date_from:
        clauses.append({"_gte": {"patent_date": date_from}})
    if date_to:
        clauses.append({"_lte": {"patent_date": date_to}})

    if len(clauses) > 1:
        return {"_and": clauses}
    return text_clause


# ── Endpoints ────────────────────────────────────────────────────────────────

@app.post("/api/analyze")
async def analyze_invention(req: AnalyzeRequest):
    """Step 1: Extract keywords and suggest kind codes from an invention description."""
    if not GEMINI_API_KEY:
        return {**DEMO_ANALYZE, "demoMode": True}

    system_prompt = """You are a USPTO patent expert. Given an invention description, extract:
1. 8-12 specific technical keywords/phrases for prior art search (precise, domain-specific)
2. 4-6 relevant USPTO Kind Codes with a one-line reason each
3. 3-5 relevant CPC (Cooperative Patent Classification) codes, e.g. G06F40/30, G06N20/00, with a one-line reason each

Respond ONLY with valid JSON in this exact format, no markdown:
{
  "keywords": ["keyword1", "keyword2"],
  "kindCodes": [
    {"code": "A1", "label": "Published Application", "reason": "relevant because..."}
  ],
  "cpcCodes": [
    {"code": "G06F40/30", "reason": "relevant because..."}
  ]
}"""
    raw = await call_gemini(system_prompt, f"Invention: {req.text}")
    clean = raw.replace("```json", "").replace("```", "").strip()
    json_match = re.search(r"\{[\s\S]*\}", clean)
    if json_match:
        clean = json_match.group(0)
    try:
        parsed = json.loads(clean)
    except json.JSONDecodeError:
        raise HTTPException(502, "Failed to parse Gemini response as JSON")
    return {**parsed, "demoMode": False}


# ── USPTO-structured prior art strategy (7 steps) ─────────────────────────────

def _extract_json_from_response(raw: str) -> dict | list:
    raw = raw.replace("```json", "").replace("```", "").strip()
    m = re.search(r"(\{[\s\S]*\}|\[[\s\S]*\])", raw)
    if m:
        return json.loads(m.group(1))
    return {}


USPTO_SYSTEM_PREFIX = """You are a patent search assistant trained to follow the search methodology of the United States Patent and Trademark Office (USPTO).
Use structured sections. No marketing language. No speculation about patentability. Focus only on search logic and classification strategy.
Input: invention description document (or prior step output)."""


@app.post("/api/strategy/decompose")
async def strategy_decompose(req: StrategyStepRequest):
    """STEP 1 — Decompose the invention into core features, supporting features, improvements, hardware/software."""
    if not GEMINI_API_KEY:
        return {"demoMode": True, "coreFeatures": [], "supportingFeatures": [], "claimedImprovements": [], "hardwareSoftware": []}
    system = USPTO_SYSTEM_PREFIX + """
Your task: Decompose the invention. Extract:
1. Core technical features (functional elements)
2. Supporting/secondary features
3. Claimed technical improvements
4. Hardware/software interaction components
Output ONLY valid JSON, no markdown, in this exact shape:
{"coreFeatures": ["feature1", "..."], "supportingFeatures": ["..."], "claimedImprovements": ["..."], "hardwareSoftware": ["..."]}"""
    raw = await call_gemini(system, f"Invention description:\n{req.text}")
    out = _extract_json_from_response(raw)
    if not isinstance(out, dict):
        out = {"coreFeatures": [], "supportingFeatures": [], "claimedImprovements": [], "hardwareSoftware": []}
    for k in ("coreFeatures", "supportingFeatures", "claimedImprovements", "hardwareSoftware"):
        if k not in out or not isinstance(out[k], list):
            out[k] = []
    return {**out, "demoMode": False}


@app.post("/api/strategy/synonyms")
async def strategy_synonyms(req: StrategyStepRequest):
    """STEP 2 — Synonym expansion for each core feature (technical synonyms, industry terms, broader/narrower)."""
    if not GEMINI_API_KEY:
        return {"demoMode": True, "coreFeatures": []}
    system = USPTO_SYSTEM_PREFIX + """
For EACH core feature from the decomposition, produce: technical synonyms, industry terminology equivalents, broader and narrower variations. Avoid marketing terms.
Output ONLY valid JSON, no markdown:
{"coreFeatures": [{"feature": "string", "synonyms": ["..."], "industryTerms": ["..."], "broader": ["..."], "narrower": ["..."]}]}"""
    ctx = f"Invention:\n{req.text}"
    if req.decomposition:
        ctx += f"\n\nDecomposition (use for core features):\n{json.dumps(req.decomposition, indent=2)}"
    raw = await call_gemini(system, ctx)
    out = _extract_json_from_response(raw)
    if not isinstance(out, dict) or "coreFeatures" not in out:
        out = {"coreFeatures": []}
    return {**out, "demoMode": False}


@app.post("/api/strategy/cpc")
async def strategy_cpc(req: StrategyStepRequest):
    """STEP 3 — Identify primary and secondary CPC classifications with explanations."""
    if not GEMINI_API_KEY:
        return {"demoMode": True, "primary": [], "secondary": []}
    system = USPTO_SYSTEM_PREFIX + """
Based on the invention's technical substance, suggest primary and secondary CPC classes. Explain why each applies.
Prioritize AI, data processing, memory, or hardware interaction classes when applicable.
Output ONLY valid JSON, no markdown:
{"primary": [{"code": "e.g. G06F40/30", "explanation": "..."}], "secondary": [{"code": "...", "explanation": "..."}]}"""
    ctx = f"Invention:\n{req.text}"
    if req.decomposition:
        ctx += f"\n\nDecomposition:\n{json.dumps(req.decomposition, indent=2)}"
    raw = await call_gemini(system, ctx)
    out = _extract_json_from_response(raw)
    if not isinstance(out, dict):
        out = {"primary": [], "secondary": []}
    for k in ("primary", "secondary"):
        if k not in out or not isinstance(out[k], list):
            out[k] = []
    return {**out, "demoMode": False}


@app.post("/api/strategy/boolean")
async def strategy_boolean(req: StrategyStepRequest):
    """STEP 4 — Construct Boolean search strings (broad, intermediate, novelty-attack). Use AND/OR and parentheses."""
    if not GEMINI_API_KEY:
        return {"demoMode": True, "broad": [], "intermediate": [], "noveltyAttack": []}
    system = USPTO_SYSTEM_PREFIX + """
Generate Boolean search strings. Use Boolean operators (AND, OR) and parentheses. Combine 1–2 core features + 1 secondary feature. Avoid over-constraining.
Provide: (1) broad exploratory queries, (2) intermediate narrowing queries, (3) examiner-style novelty attack queries.
Each string must be a single expression with parentheses where needed, e.g. "(machine learning AND classification) OR (neural network AND classifier)".
Output ONLY valid JSON, no markdown:
{"broad": ["(term1 AND term2) OR term3", "..."], "intermediate": ["..."], "noveltyAttack": ["..."]}"""
    ctx = f"Invention:\n{req.text}"
    if req.decomposition:
        ctx += f"\n\nDecomposition:\n{json.dumps(req.decomposition, indent=2)}"
    if req.synonym_expansion:
        ctx += f"\n\nSynonym expansion:\n{json.dumps(req.synonym_expansion, indent=2)}"
    raw = await call_gemini(system, ctx)
    out = _extract_json_from_response(raw)
    if not isinstance(out, dict):
        out = {"broad": [], "intermediate": [], "noveltyAttack": []}
    for k in ("broad", "intermediate", "noveltyAttack"):
        if k not in out or not isinstance(out[k], list):
            out[k] = []
    return {**out, "demoMode": False}


@app.post("/api/strategy/seed")
async def strategy_seed(req: StrategyStepRequest):
    """STEP 5 — Seed patent strategy: how to find seed patent, CPC extraction, backward/forward citations, expand via CPC."""
    if not GEMINI_API_KEY:
        return {"demoMode": True, "instructions": ""}
    system = USPTO_SYSTEM_PREFIX + """
Explain step-by-step how to: (1) identify a seed patent, (2) extract CPC codes from it, (3) mine backward citations, (4) mine forward citations, (5) expand via CPC subclasses.
Output plain text instructions only (no JSON). Structured sections with clear steps."""
    raw = await call_gemini(system, f"Invention:\n{req.text}")
    return {"instructions": raw.strip(), "demoMode": False}


@app.post("/api/strategy/comparison")
async def strategy_comparison(req: StrategyStepRequest):
    """STEP 6 — Examiner-level comparison framework: checklist (all elements?, equivalent structure?, same solution?, problem only?)."""
    if not GEMINI_API_KEY:
        return {"demoMode": True, "checklist": []}
    system = USPTO_SYSTEM_PREFIX + """
Provide a structured evaluation template (checklist) to determine if a reference anticipates the invention. Output ONLY valid JSON, no markdown:
{"checklist": [{"id": "q1", "question": "Does it disclose ALL functional elements?", "category": "elements"}, {"id": "q2", "question": "Does it disclose equivalent structure?", "category": "equivalence"}, {"id": "q3", "question": "Does it teach the same technical solution?", "category": "solution"}, {"id": "q4", "question": "Does it merely describe the problem?", "category": "problem"}]}
Include 4–8 questions covering: all elements, equivalent structure, same technical solution, problem-only disclosure."""
    raw = await call_gemini(system, f"Invention:\n{req.text}")
    out = _extract_json_from_response(raw)
    if isinstance(out, dict) and "checklist" in out and isinstance(out["checklist"], list):
        pass
    else:
        out = {"checklist": []}
    return {**out, "demoMode": False}


@app.post("/api/strategy/saturation")
async def strategy_saturation(req: StrategyStepRequest):
    """STEP 7 — Saturation test: how to determine when the search is sufficiently exhaustive."""
    if not GEMINI_API_KEY:
        return {"demoMode": True, "instructions": ""}
    system = USPTO_SYSTEM_PREFIX + """
Explain how to determine when the prior art search is sufficiently exhaustive (saturation test). Output plain text only. Structured, concise steps."""
    raw = await call_gemini(system, f"Invention:\n{req.text}")
    return {"instructions": raw.strip(), "demoMode": False}


@app.post("/api/search")
async def search_prior_art(req: SearchRequest):
    """Search PatentsView. Use query_groups (parenthesized boolean) or legacy keywords."""
    use_groups = req.query_groups and any(g.strip() for g in req.query_groups)
    if not use_groups and not req.keywords:
        raise HTTPException(400, "Provide at least one keyword or one query group (e.g. \"(A AND B) OR C\")")

    if not PATENTSVIEW_API_KEY:
        demo_patents = _load_demo_patents()
        return {
            "results": demo_patents,
            "source": "demo",
            "total": len(demo_patents),
            "after": None,
            "demoMode": True,
        }

    query = build_patentsview_query(
        req.keywords,
        req.kind_codes,
        req.cpc_codes,
        req.date_from,
        req.date_to,
        query_groups=req.query_groups if use_groups else None,
    )

    fields = [
        "patent_id", "patent_title", "patent_abstract", "patent_date",
        "patent_type", "wipo_kind",
        "assignees.assignee_organization",
        "cpc_at_issue.cpc_group_id", "cpc_at_issue.cpc_group",
    ]
    if req.sort_by == "citations":
        fields.append("patent_num_times_cited_by_us_patents")

    sort = (
        [{"patent_num_times_cited_by_us_patents": "desc"}, {"patent_id": "asc"}]
        if req.sort_by == "citations"
        else [{"patent_date": "desc"}, {"patent_id": "asc"}]
    )
    options = {"size": 25}
    if req.after:
        options["after"] = req.after

    headers = {"X-Api-Key": PATENTSVIEW_API_KEY, "Content-Type": "application/json"}
    params = {
        "q": query,
        "f": fields,
        "s": sort,
        "o": options,
    }

    resp = None
    for attempt in range(3):
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(PATENTSVIEW_BASE, headers=headers, json=params)
        if resp.status_code == 429 and attempt < 2:
            await asyncio.sleep(2 ** attempt)
            continue
        break

    if resp.status_code != 200:
        reason = resp.headers.get("X-Status-Reason", resp.text[:500])
        print(f"[PatentsView] HTTP {resp.status_code}: {reason}")
        if resp.status_code == 429:
            raise HTTPException(429, "PatentsView rate limit — please wait 30 seconds and try again.")
        raise HTTPException(502, f"PatentsView API error (HTTP {resp.status_code}): {reason}")

    data = resp.json()
    patents = data.get("patents", [])

    results = []
    for p in patents:
        assignee = "Unknown"
        assignees = p.get("assignees", [])
        if assignees and assignees[0].get("assignee_organization"):
            assignee = assignees[0]["assignee_organization"]

        cpcs = p.get("cpc_at_issue", [])
        cpc_str = cpcs[0]["cpc_group_id"] if cpcs else ""

        year = p.get("patent_date", "")[:4]

        results.append({
            "patentNumber": f"US{p.get('patent_id', '')}",
            "title": p.get("patent_title", ""),
            "assignee": assignee,
            "year": int(year) if year.isdigit() else 0,
            "kindCode": p.get("wipo_kind", ""),
            "abstract": p.get("patent_abstract", "")[:500],
            "cpc": cpc_str,
        })

    last = patents[-1] if patents else None
    after_cursor = None
    if last and len(patents) >= 25:
        if req.sort_by == "citations":
            after_cursor = [last.get("patent_num_times_cited_by_us_patents") or 0, last.get("patent_id")]
        else:
            after_cursor = [last.get("patent_date", ""), last.get("patent_id")]

    return {
        "results": results,
        "source": "patentsview",
        "total": data.get("total_hits", len(results)),
        "after": after_cursor,
        "demoMode": False,
    }


@app.get("/api/patent/{patent_id}/citations")
async def get_patent_citations(patent_id: str):
    """Fetch patents that cite this one (forward) and patents this one cites (backward)."""
    if not PATENTSVIEW_API_KEY:
        return {"citing": [], "cited": [], "demoMode": True}
    pid = patent_id.replace("US", "").replace(",", "").replace(" ", "").strip()
    if not pid or not pid.replace("0", ""):
        raise HTTPException(400, "Invalid patent ID")

    headers = {"X-Api-Key": PATENTSVIEW_API_KEY, "Content-Type": "application/json"}
    citing = []
    cited = []

    async with httpx.AsyncClient(timeout=30) as client:
        resp_forward = await client.post(
            PATENTSVIEW_CITATIONS,
            headers=headers,
            json={
                "q": {"citation_patent_id": pid},
                "f": ["patent_id"],
                "o": {"size": 10},
            },
        )
        if resp_forward.status_code == 200:
            data = resp_forward.json()
            for r in data.get("us_patent_citations", []):
                citing.append({"patent_id": r.get("patent_id", "")})

        resp_backward = await client.post(
            PATENTSVIEW_CITATIONS,
            headers=headers,
            json={
                "q": {"patent_id": pid},
                "f": ["citation_patent_id"],
                "o": {"size": 10},
            },
        )
        if resp_backward.status_code == 200:
            data = resp_backward.json()
            for r in data.get("us_patent_citations", []):
                cited.append({"patent_id": r.get("citation_patent_id", "")})

    return {"citing": citing, "cited": cited, "demoMode": False}


@app.post("/api/generate-claim")
async def generate_claim(req: ClaimRequest):
    """Step 3: Draft patent claims based on invention and approved prior art."""
    if not GEMINI_API_KEY:
        return {"claims": DEMO_CLAIMS, "demoMode": True}

    num_ind = max(1, min(3, req.num_independent))
    num_dep = max(3, min(10, req.num_dependent))

    prior_art_summary = "\n".join(
        f"- {p.get('patentNumber', 'N/A')}: \"{p.get('title', '')}\" ({p.get('assignee', '')}, {p.get('year', '')}): {p.get('abstract', '')}"
        for p in req.prior_art
    )
    system_prompt = f"""You are a senior USPTO patent attorney. Write a professional first-draft patent claim set.
Format: {num_ind} independent claim(s) + {num_dep} dependent claims. Use proper patent claim language per 37 CFR 1.436:
- Preamble: context for the invention
- Transitional phrase: "comprising" (open) or "consisting of" (closed)
- Body: limitations in clear, full, concise terms
Number each claim consecutively. Be precise and technically accurate. Distinguish from the provided prior art.
Dependent claims must reference prior claims (e.g., "The method of claim 1...")."""

    user_msg = f"Invention: {req.invention_text}\n\nPrior Art to distinguish from:\n{prior_art_summary}\n\nDraft the claim set."
    claim_text = await call_gemini(system_prompt, user_msg)
    return {"claims": claim_text.strip(), "demoMode": False}


def _escape_for_reportlab(s: str) -> str:
    """Escape special chars for ReportLab Paragraph."""
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _format_claims_for_export(claims: str) -> list[tuple[int, str]]:
    """Parse claims text into numbered (claim_num, claim_text) pairs."""
    lines = claims.strip().split("\n")
    result = []
    for line in lines:
        line = line.strip()
        if not line:
            continue
        # Match "1." or "1)" at start
        if line[0].isdigit():
            i = 1
            while i < len(line) and (line[i].isdigit() or line[i] in ".)"):
                i += 1
            num_str = line[:i].rstrip(".) ")
            try:
                num = int(num_str)
                text = line[i:].strip()
                if text:
                    result.append((num, text))
            except ValueError:
                result.append((len(result) + 1, line))
        else:
            result.append((len(result) + 1, line))
    return result if result else [(1, claims)]


@app.post("/api/validate-claims")
async def validate_claims(req: ValidateRequest):
    """Validate claim format per 37 CFR 1.436."""
    claims_text = req.claims.strip()
    if not claims_text:
        return {"valid": False, "issues": ["No claims to validate."]}

    issues: list[str] = []
    parsed = _format_claims_for_export(claims_text)

    # At least one claim
    if not parsed:
        return {"valid": False, "issues": ["No claims found."]}

    # Check consecutive numbering
    for i, (num, text) in enumerate(parsed):
        expected = i + 1
        if num != expected:
            issues.append(f"Claim {num}: Expected number {expected}. Claims should be numbered consecutively.")

    # Check each claim is a single sentence (capital to period)
    for num, text in parsed:
        if not text:
            issues.append(f"Claim {num}: Empty claim text.")
            continue
        if not text[0].isupper():
            issues.append(f"Claim {num}: Must start with a capital letter.")
        if not text.rstrip().endswith("."):
            issues.append(f"Claim {num}: Must end with a period.")
        # Check for multiple sentences (multiple periods before end)
        inner = text.rstrip()[:-1]  # exclude final period
        if "." in inner:
            issues.append(f"Claim {num}: Each claim should be a single sentence (one period at end only).")

    # Check for at least one independent claim
    dependent_phrases = ["the method of claim", "the system of claim", "the apparatus of claim", "the device of claim", "as claimed in claim"]
    has_independent = False
    for num, text in parsed:
        text_lower = text.lower()
        is_dependent = any(phrase in text_lower for phrase in dependent_phrases)
        if not is_dependent:
            has_independent = True
            break
    if not has_independent:
        issues.append("At least one independent claim is required.")

    # Check dependent claims reference prior claims
    for i, (num, text) in enumerate(parsed):
        if i == 0:
            continue
        text_lower = text.lower()
        if any(phrase in text_lower for phrase in dependent_phrases):
            refs = re.findall(r"claim\s+(\d+)", text_lower)
            for ref in refs:
                ref_num = int(ref)
                if ref_num >= num or ref_num < 1:
                    issues.append(f"Claim {num}: Dependent claim references claim {ref_num}, which must be a prior claim.")

    return {
        "valid": len(issues) == 0,
        "issues": issues,
        "claimCount": len(parsed),
    }


@app.post("/api/export/claims")
async def export_claims(req: ExportRequest):
    """Export claims as PDF or Word document per 37 CFR 1.436 format."""
    if not req.claims or not req.claims.strip():
        raise HTTPException(400, "No claims to export")
    fmt = req.format.lower()
    if fmt not in ("pdf", "docx"):
        raise HTTPException(400, "Format must be 'pdf' or 'docx'")

    parsed = _format_claims_for_export(req.claims)

    if fmt == "pdf":
        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=letter,
            rightMargin=inch,
            leftMargin=inch,
            topMargin=inch,
            bottomMargin=inch,
        )
        styles = getSampleStyleSheet()
        custom = ParagraphStyle(
            name="Claim",
            parent=styles["Normal"],
            fontSize=12,
            leading=18,  # 1.5 line spacing (12 * 1.5)
            spaceAfter=12,
        )
        header_style = ParagraphStyle(
            name="Header",
            parent=styles["Normal"],
            fontSize=14,
            fontName="Helvetica-Bold",
            spaceAfter=24,
        )
        story = [
            Paragraph("The invention claimed is:", header_style),
            Spacer(1, 12),
        ]
        for num, text in parsed:
            story.append(Paragraph(f"<b>{num}.</b> {_escape_for_reportlab(text)}", custom))
        doc.build(story)
        buffer.seek(0)
        return Response(
            content=buffer.getvalue(),
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="patent-claims.pdf"'},
        )

    else:  # docx
        document = Document()
        document.add_paragraph("The invention claimed is:", style="Heading 1")
        for num, text in parsed:
            p = document.add_paragraph()
            p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
            p.paragraph_format.space_after = Pt(12)
            run = p.add_run(f"{num}. {text}")
            run.font.size = Pt(12)
        buffer = io.BytesIO()
        document.save(buffer)
        buffer.seek(0)
        return Response(
            content=buffer.getvalue(),
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": 'attachment; filename="patent-claims.docx"'},
        )


# ── Serve the frontend ───────────────────────────────────────────────────────

_project_root = os.path.join(os.path.dirname(__file__), "..")
# Vercel puts static files in public/; local dev keeps them at the project root
_public = os.path.join(_project_root, "public")
FRONTEND_DIR = _public if os.path.isdir(_public) else _project_root

# ── Demo mode data (when API keys not configured) ────────────────────────────

DEMO_ANALYZE = {
    "keywords": [
        "machine learning", "patent classification", "document classification",
        "natural language processing", "text analysis", "CPC codes",
        "prior art search", "patent examiner", "automated routing"
    ],
    "kindCodes": [
        {"code": "A1", "label": "Published Application", "reason": "Search published applications for prior art"},
        {"code": "B1", "label": "Granted Patent", "reason": "Include granted patents in search"},
        {"code": "B2", "label": "Reissue", "reason": "Reissue patents may be relevant"}
    ],
    "cpcCodes": [
        {"code": "G06F40/30", "reason": "Natural language processing"},
        {"code": "G06N20/00", "reason": "Machine learning"},
        {"code": "G06F16/35", "reason": "Information retrieval; classification"}
    ],
}

DEMO_CLAIMS = """1. A method for classifying patent documents comprising: receiving a patent document; extracting technical features from the patent document using natural language processing; applying a machine learning model trained on classified patent data to assign at least one classification code to the patent document; and outputting the at least one classification code.

2. The method of claim 1, wherein the technical features comprise keywords, phrases, or semantic embeddings derived from the patent document.

3. The method of claim 1, wherein the machine learning model is a neural network trained on patent documents labeled with Cooperative Patent Classification codes.

4. The method of claim 1, further comprising routing the patent document to an examiner based on the assigned classification code."""


def _load_demo_patents() -> list[dict]:
    path = os.path.join(os.path.dirname(__file__), "demo_patents.json")
    try:
        with open(path) as f:
            return json.load(f)
    except Exception:
        return []


@app.get("/api/status")
async def api_status():
    """Return API status including whether demo mode is active."""
    return {
        "demoMode": not bool(GEMINI_API_KEY and PATENTSVIEW_API_KEY),
        "geminiConfigured": bool(GEMINI_API_KEY),
        "patentsViewConfigured": bool(PATENTSVIEW_API_KEY),
    }


@app.get("/")
async def serve_app():
    return FileResponse(os.path.join(FRONTEND_DIR, "edison-app.html"))

@app.get("/{filename}.html")
async def serve_html(filename: str):
    path = os.path.join(FRONTEND_DIR, f"{filename}.html")
    if os.path.exists(path):
        return FileResponse(path)
    raise HTTPException(404)
