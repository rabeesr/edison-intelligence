const API_BASE = typeof window !== "undefined" ? window.location.origin : "";

async function request<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err.detail || `Server error (HTTP ${res.status})`
    );
  }
  return res.json();
}

export async function fetchStatus() {
  return request<{
    demoMode: boolean;
    geminiConfigured: boolean;
    patentsViewConfigured: boolean;
  }>("/api/status");
}

export async function analyzeInvention(text: string) {
  return request<{
    keywords: string[];
    kindCodes: { code: string; label: string; reason: string }[];
    cpcCodes: { code: string; reason: string }[];
    demoMode: boolean;
  }>("/api/analyze", {
    method: "POST",
    body: JSON.stringify({ text }),
  });
}

export async function strategyDecompose(text: string) {
  return request<{
    coreFeatures: string[];
    supportingFeatures: string[];
    claimedImprovements: string[];
    hardwareSoftware: string[];
    demoMode: boolean;
  }>("/api/strategy/decompose", {
    method: "POST",
    body: JSON.stringify({ text }),
  });
}

export async function strategySynonyms(
  text: string,
  decomposition: unknown
) {
  return request<{ coreFeatures: unknown[]; demoMode: boolean }>(
    "/api/strategy/synonyms",
    {
      method: "POST",
      body: JSON.stringify({ text, decomposition }),
    }
  );
}

export async function strategyCpc(
  text: string,
  decomposition: unknown
) {
  return request<{
    primary: { code: string; explanation: string }[];
    secondary: { code: string; explanation: string }[];
    demoMode: boolean;
  }>("/api/strategy/cpc", {
    method: "POST",
    body: JSON.stringify({ text, decomposition }),
  });
}

export async function strategyBooleanQueries(
  text: string,
  decomposition: unknown,
  synonym_expansion: unknown,
  cpc_candidates: unknown
) {
  return request<{
    broad: string[];
    intermediate: string[];
    noveltyAttack: string[];
    demoMode: boolean;
  }>("/api/strategy/boolean", {
    method: "POST",
    body: JSON.stringify({
      text,
      decomposition,
      synonym_expansion,
      cpc_candidates,
    }),
  });
}

export async function strategySeed(text: string) {
  return request<{ instructions: string; demoMode: boolean }>(
    "/api/strategy/seed",
    { method: "POST", body: JSON.stringify({ text }) }
  );
}

export async function strategyComparison(text: string) {
  return request<{
    checklist: { id: string; question: string; category?: string }[];
    demoMode: boolean;
  }>("/api/strategy/comparison", {
    method: "POST",
    body: JSON.stringify({ text }),
  });
}

export async function strategySaturation(text: string) {
  return request<{ instructions: string; demoMode: boolean }>(
    "/api/strategy/saturation",
    { method: "POST", body: JSON.stringify({ text }) }
  );
}

export async function searchPriorArt(params: {
  keywords: string[];
  query_groups?: string[];
  kind_codes: string[];
  cpc_codes: string[];
  sort_by: string;
  after?: unknown;
  date_from?: string | null;
  date_to?: string | null;
}) {
  return request<{
    results: {
      patentNumber: string;
      title: string;
      assignee: string;
      year: number;
      kindCode: string;
      abstract: string;
      cpc: string;
    }[];
    source: string;
    total: number;
    after: unknown;
    demoMode: boolean;
  }>("/api/search", {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export async function getPatentCitations(patentId: string) {
  return request<{
    citing: { patent_id: string }[];
    cited: { patent_id: string }[];
    demoMode: boolean;
  }>(`/api/patent/${patentId}/citations`);
}

export async function generateClaims(params: {
  invention_text: string;
  prior_art: unknown[];
  num_independent: number;
  num_dependent: number;
}) {
  return request<{ claims: string; demoMode: boolean }>(
    "/api/generate-claim",
    { method: "POST", body: JSON.stringify(params) }
  );
}

export async function validateClaims(claims: string) {
  return request<{
    valid: boolean;
    issues: string[];
    claimCount: number;
  }>("/api/validate-claims", {
    method: "POST",
    body: JSON.stringify({ claims }),
  });
}

export async function exportClaims(
  format: "pdf" | "docx",
  claims: string
): Promise<Blob> {
  const res = await fetch(`${API_BASE}/api/export/claims`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ format, claims }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err.detail || `Export failed (HTTP ${res.status})`
    );
  }
  return res.blob();
}
