---
title: Edison Intelligence
sdk: docker
app_port: 7860
---

<div align="center">

# ⚡ EDISON INTELLIGENCE

**The AI co-pilot for patent prosecutors.**

Edison helps patent attorneys draft stronger claims, search prior art using USPTO methodology, and compare inventions against existing patents — in a fraction of the time.

[How It Works](#how-it-works) · [The Problem](#the-problem) · [Our Approach](#our-approach) · [Quick Start](#quick-start) · [Tech Stack](#tech-stack)

[![Try Edison Live](https://img.shields.io/badge/Try%20Edison-Live%20App-C8F135?style=for-the-badge&logo=lightning&logoColor=black)](https://EdisonIntelligence-intelligence.hf.space)

---

</div>

## The Problem

Patent prosecution is slow, expensive, and inaccessible.

- A single patent costs **$10K–$15K** to push through the USPTO
- Professional prior art searches cost **hundreds to thousands** of dollars (often outsourced overseas)
- Patent claims — the only legally enforceable part of a patent — require specialized drafting skill to balance breadth and defensibility
- Small businesses and solo inventors are priced out or intimidated by the process
- Most AI tools today aren't connected to patent databases, and don't understand USPTO search methodology

> *"The claim is everything. It's the only legally important part of the whole patent."*
> — John Bretscher, Patent Attorney

## Our Approach

Edison targets **patent prosecutors at small-to-regional law firms** — attorneys working on fixed fees who are incentivized to be more productive. We follow the USPTO's own three-part search methodology:

1. **Text Searching** — Identify core concepts, develop keyword synonyms, run broad-to-narrow queries
2. **Classification Searching** — Map inventions to Cooperative Patent Classification (CPC) codes
3. **Citation Searching** — Trace patent families through forward and backward citations

Then we help draft claims using proper legal structure: preamble, transitional phrase, and body with interrelated limitations — following the same format taught by the USPTO Pro Se Assistance Center.

## How It Works

The prototype walks through three guided steps:

### `01` Describe Your Invention
Paste a description or upload notes. Edison uses AI to extract domain-specific technical keywords and recommend relevant USPTO Kind Codes (A1 = Published Application, B1 = Granted Patent, B2 = Reissue, etc.).

### `02` Prior Art Search
Review extracted search parameters, refine keywords, and run a prior art search. Approve or reject results to build the evidentiary context for your claim — and to fulfill the duty of disclosure.

### `03` Draft Claims
Edison generates a first-draft patent claim set — configurable independent and dependent claims — written in formal patent language per 37 CFR 1.436, distinguished from approved prior art. Edit inline, validate format, export to PDF or Word, or restore previous versions.

## Quick Start

### Live App

Visit **[EdisonIntelligence-intelligence.hf.space](https://EdisonIntelligence-intelligence.hf.space)** — no setup needed.

### Local Setup

```bash
git clone https://github.com/enricoxpioppi98/edison-intelligence.git
cd edison-intelligence/backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env and add your keys
uvicorn server:app --port 8000
# → http://localhost:8000
```

### Running Without API Keys (Demo Mode)

Run without configuring `.env` — Edison uses built-in demo data so you can try the full workflow. A banner indicates when demo mode is active.

### API Key Setup

| Key | Purpose | Get it |
|-----|---------|--------|
| **GEMINI_API_KEY** | AI analysis, claim drafting | [Google AI Studio](https://aistudio.google.com/apikey) (free) |
| **PATENTSVIEW_API_KEY** | Real U.S. prior art search | [PatentsView](https://patentsview.org/apis/keyrequest) (free) |

### Running Tests

```bash
cd backend
GEMINI_API_KEY= PATENTSVIEW_API_KEY= python -m pytest tests/ -v
```

## Tech Stack

| Layer | Details |
|-------|---------|
| **Frontend** | Single-file HTML / CSS / JS — zero build step |
| **Backend** | Python + FastAPI — 7 API endpoints |
| **AI** | Gemini API for keyword extraction and claim drafting |
| **Patent Data** | PatentsView API for real U.S. patent search |
| **Design** | Dark theme · Bebas Neue + DM Sans + DM Mono typography |
| **Fallback** | Built-in demo data when API keys are not configured |

## For Lawyers and Patent Attorneys

- **Export:** PDF and Word export for claims (37 CFR 1.436 format: "The invention claimed is", 1.5 line spacing)
- **Compliance:** Validate claim format (single sentence, numbering, dependent references) before filing
- **Version history:** Restore previous claim drafts within a session
- **Advanced search:** Boolean operators (AND, OR) in keywords; date range filter
- **Limitations:** Edison drafts first-pass claims — a licensed attorney must review and approve before filing. No USPTO filing integration.

## Data Sources (Planned)

| Source | Purpose |
|--------|---------|
| **USPTO PatFT / AppFT** | Full-text search of U.S. patents and published applications |
| **WIPO PATENTSCOPE** | International patent search (94M+ documents) |
| **CPC Classification** | Technology classification codes for targeted search |
| **PTAB Decisions** | Validate claim robustness against appeal board rulings |
| **Google Patents** | Broad keyword and citation search |
| **IEEE / Standards Bodies** | Non-patent literature prior art |

## Project Structure

```
.
├── backend/
│   ├── server.py         # FastAPI backend (Gemini + PatentsView)
│   ├── demo_patents.json # Sample patents for demo mode
│   ├── requirements.txt  # Python dependencies
│   ├── .env.example      # API key template
│   └── tests/            # API tests
├── edison-app.html      # Patent assistant frontend (3-step workflow)
├── edison-slide.html    # Problem & solution pitch deck
└── README.md
```

## Team

Built at the **University of Chicago** — Booth School of Business MBA & Department of Computer Science.
