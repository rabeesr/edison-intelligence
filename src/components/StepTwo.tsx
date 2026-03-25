"use client";

import { useState, useCallback, useMemo } from "react";
import { AppState, PriorArtResult } from "@/lib/types";
import { searchPriorArt, getPatentCitations } from "@/lib/api";

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  goToStep: (n: number) => void;
  numIndependent: number;
  setNumIndependent: (n: number) => void;
  numDependent: number;
  setNumDependent: (n: number) => void;
}

/* ---------- helpers ---------- */

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function highlightKeywords(text: string, keywords: string[]): string {
  if (!keywords.length) return escapeHtml(text);
  const escaped = escapeHtml(text);
  const pattern = keywords
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const re = new RegExp(`(${pattern})`, "gi");
  return escaped.replace(re, '<mark class="pa-highlight">$1</mark>');
}

/* ---------- sub-components ---------- */

function TagList({
  tags,
  onRemove,
  className,
}: {
  tags: string[];
  onRemove: (tag: string) => void;
  className: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {tags.map((t) => (
        <span key={t} className={`${className} selected`}>
          {t}
          <button
            type="button"
            onClick={() => onRemove(t)}
            className="ml-1 opacity-60 hover:opacity-100"
            aria-label={`Remove ${t}`}
          >
            &times;
          </button>
        </span>
      ))}
    </div>
  );
}

/* ---------- main component ---------- */

export default function StepTwo({ state, setState, goToStep, numIndependent, setNumIndependent, numDependent, setNumDependent }: Props) {
  /* local UI state */
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<"date" | "citations">("date");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [newKeyword, setNewKeyword] = useState("");
  const [newCpc, setNewCpc] = useState("");
  const [citationsMap, setCitationsMap] = useState<
    Record<number, { citing: { patent_id: string }[]; cited: { patent_id: string }[]; loading: boolean }>
  >({});
  const [rejectedArt, setRejectedArt] = useState<number[]>([]);

  /* derived */
  const queryGroups = state.searchQueryGroups;
  const keywords = state.searchKeywords;
  const cpcCodes = state.searchCpcCodesList;
  const kindCodes = state.selectedKindCodes;

  const approvedCount = state.approvedArt.length;
  const hasMore = state.searchAfter !== null && state.priorArt.length < state.searchTotal;

  const allSearchKeywords = useMemo(() => {
    const kw = [...keywords];
    queryGroups.forEach((q) => {
      const words = q.match(/\b[a-zA-Z]{3,}\b/g);
      if (words) kw.push(...words);
    });
    return [...new Set(kw.map((w) => w.toLowerCase()))];
  }, [keywords, queryGroups]);

  /* ---------- query group handlers ---------- */

  const updateQueryGroup = useCallback(
    (idx: number, value: string) => {
      setState((prev) => {
        const groups = [...prev.searchQueryGroups];
        groups[idx] = value;
        return { ...prev, searchQueryGroups: groups };
      });
    },
    [setState]
  );

  const addQueryGroup = useCallback(() => {
    setState((prev) => ({
      ...prev,
      searchQueryGroups: [...prev.searchQueryGroups, ""],
    }));
  }, [setState]);

  const removeQueryGroup = useCallback(
    (idx: number) => {
      setState((prev) => ({
        ...prev,
        searchQueryGroups: prev.searchQueryGroups.filter((_, i) => i !== idx),
      }));
    },
    [setState]
  );

  /* ---------- keyword handlers ---------- */

  const addKeyword = useCallback(() => {
    const kw = newKeyword.trim();
    if (!kw) return;
    setState((prev) => ({
      ...prev,
      searchKeywords: prev.searchKeywords.includes(kw)
        ? prev.searchKeywords
        : [...prev.searchKeywords, kw],
    }));
    setNewKeyword("");
  }, [newKeyword, setState]);

  const removeKeyword = useCallback(
    (kw: string) => {
      setState((prev) => ({
        ...prev,
        searchKeywords: prev.searchKeywords.filter((k) => k !== kw),
      }));
    },
    [setState]
  );

  /* ---------- CPC handlers ---------- */

  const addCpc = useCallback(() => {
    const code = newCpc.trim().toUpperCase();
    if (!code) return;
    setState((prev) => ({
      ...prev,
      searchCpcCodesList: prev.searchCpcCodesList.includes(code)
        ? prev.searchCpcCodesList
        : [...prev.searchCpcCodesList, code],
    }));
    setNewCpc("");
  }, [newCpc, setState]);

  const removeCpc = useCallback(
    (code: string) => {
      setState((prev) => ({
        ...prev,
        searchCpcCodesList: prev.searchCpcCodesList.filter((c) => c !== code),
      }));
    },
    [setState]
  );

  /* ---------- approve / reject ---------- */

  const toggleApprove = useCallback(
    (idx: number) => {
      setState((prev) => ({
        ...prev,
        approvedArt: prev.approvedArt.includes(idx)
          ? prev.approvedArt.filter((i) => i !== idx)
          : [...prev.approvedArt, idx],
      }));
      setRejectedArt((prev) => prev.filter((i) => i !== idx));
    },
    [setState]
  );

  const toggleReject = useCallback(
    (idx: number) => {
      setRejectedArt((prev) =>
        prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
      );
      setState((prev) => ({
        ...prev,
        approvedArt: prev.approvedArt.filter((i) => i !== idx),
      }));
    },
    [setState]
  );

  /* ---------- citations ---------- */

  const loadCitations = useCallback(
    async (idx: number, patentNumber: string) => {
      if (citationsMap[idx] && !citationsMap[idx].loading) {
        setCitationsMap((prev) => {
          const next = { ...prev };
          delete next[idx];
          return next;
        });
        return;
      }
      setCitationsMap((prev) => ({
        ...prev,
        [idx]: { citing: [], cited: [], loading: true },
      }));
      try {
        const data = await getPatentCitations(patentNumber);
        setCitationsMap((prev) => ({
          ...prev,
          [idx]: { citing: data.citing, cited: data.cited, loading: false },
        }));
      } catch {
        setCitationsMap((prev) => ({
          ...prev,
          [idx]: { citing: [], cited: [], loading: false },
        }));
      }
    },
    [citationsMap]
  );

  /* ---------- search ---------- */

  const runSearch = useCallback(
    async (append = false) => {
      const effectiveKeywords = queryGroups.length > 0 ? keywords : keywords;
      if (queryGroups.length === 0 && effectiveKeywords.length === 0) {
        setError("Add at least one search keyword or boolean query group.");
        return;
      }

      append ? setLoadingMore(true) : setSearching(true);
      setError(null);

      try {
        const data = await searchPriorArt({
          keywords: effectiveKeywords,
          query_groups: queryGroups.length > 0 ? queryGroups.filter((q) => q.trim()) : undefined,
          kind_codes: kindCodes,
          cpc_codes: cpcCodes,
          sort_by: sortBy,
          after: append ? state.searchAfter : undefined,
          date_from: dateFrom || null,
          date_to: dateTo || null,
        });

        setState((prev) => {
          const newResults: PriorArtResult[] = append
            ? [...prev.priorArt, ...data.results]
            : data.results;
          return {
            ...prev,
            priorArt: newResults,
            searchAfter: data.after,
            searchTotal: data.total,
            approvedArt: append ? prev.approvedArt : [],
            auditLog: [
              ...prev.auditLog,
              {
                action: "search",
                details: { resultCount: data.results.length, total: data.total },
                timestamp: new Date().toISOString(),
              },
            ],
          };
        });

        if (!append) {
          setRejectedArt([]);
          setCitationsMap({});
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Search failed.");
      } finally {
        setSearching(false);
        setLoadingMore(false);
      }
    },
    [queryGroups, keywords, kindCodes, cpcCodes, sortBy, dateFrom, dateTo, state.searchAfter, setState]
  );

  /* ---------- draft claim ---------- */

  const handleDraftClaim = useCallback(() => {
    if (state.approvedArt.length === 0) return;
    goToStep(3);
  }, [state.approvedArt, goToStep]);

  /* ---------- render ---------- */

  return (
    <div className="animate-fade-up space-y-6">
      {/* Panel header */}
      <div>
        <span className="mb-2 inline-block rounded-md border border-indigo-500/20 bg-indigo-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-indigo-400">
          Step 02 / 03
        </span>
        <h2 className="text-2xl font-semibold tracking-tight text-zinc-100">
          Prior Art Search
        </h2>
        <p className="mt-1 text-sm text-zinc-400">
          Search and evaluate existing patents to identify relevant prior art.
          Approve the most relevant results, then proceed to claim drafting.
        </p>
      </div>

      {/* Search configuration card */}
      <div className="edison-card space-y-5">
        {/* Boolean query groups */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-xs font-medium uppercase tracking-wider text-zinc-400">
              Boolean Query Groups
            </label>
            <button
              type="button"
              onClick={addQueryGroup}
              className="btn-ghost text-[11px]"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              Add Group
            </button>
          </div>
          {queryGroups.length === 0 ? (
            <p className="text-xs text-zinc-600">
              No boolean query groups defined. Use search keywords below, or add a group.
            </p>
          ) : (
            <div className="space-y-2">
              {queryGroups.map((q, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    className="edison-input flex-1 text-xs"
                    placeholder='e.g. ("machine learning" OR "deep learning") AND "patent"'
                    value={q}
                    onChange={(e) => updateQueryGroup(idx, e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => removeQueryGroup(idx)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-red-500/20 text-red-400 transition-colors hover:border-red-500/40 hover:bg-red-500/10"
                    aria-label="Remove query group"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Search keywords */}
        <div>
          <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-400">
            Search Keywords
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              className="edison-input flex-1 text-xs"
              placeholder="Add a keyword..."
              value={newKeyword}
              onChange={(e) => setNewKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addKeyword();
                }
              }}
            />
            <button type="button" onClick={addKeyword} className="btn-ghost text-[11px]">
              Add
            </button>
          </div>
          {keywords.length > 0 && (
            <div className="mt-2">
              <TagList tags={keywords} onRemove={removeKeyword} className="tag-keyword" />
            </div>
          )}
        </div>

        {/* CPC codes */}
        <div>
          <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-400">
            CPC Codes Filter
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              className="edison-input flex-1 text-xs"
              placeholder="Add CPC code (e.g. G06F)"
              value={newCpc}
              onChange={(e) => setNewCpc(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCpc();
                }
              }}
            />
            <button type="button" onClick={addCpc} className="btn-ghost text-[11px]">
              Add
            </button>
          </div>
          {cpcCodes.length > 0 && (
            <div className="mt-2">
              <TagList tags={cpcCodes} onRemove={removeCpc} className="tag-cpc" />
            </div>
          )}
        </div>

        {/* Kind codes display */}
        {kindCodes.length > 0 && (
          <div>
            <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-400">
              Kind Codes
            </label>
            <div className="flex flex-wrap gap-1.5">
              {kindCodes.map((code) => {
                const meta = state.kindCodes.find((k) => k.code === code);
                return (
                  <span
                    key={code}
                    className="tag-kind selected"
                    title={meta?.reason}
                  >
                    {code}
                    {meta?.label && (
                      <span className="ml-1 text-sky-400/60">{meta.label}</span>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* Sort and date filters */}
        <div className="flex flex-wrap items-end gap-4">
          {/* Sort by */}
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
              Sort By
            </label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "date" | "citations")}
              className="edison-input w-auto min-w-[140px] cursor-pointer text-xs"
            >
              <option value="date">Date (newest first)</option>
              <option value="citations">Citations (most cited)</option>
            </select>
          </div>

          {/* Date range */}
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
              Date From
            </label>
            <input
              type="date"
              className="edison-input w-auto text-xs"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
              Date To
            </label>
            <input
              type="date"
              className="edison-input w-auto text-xs"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
        </div>

        {/* Search button */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="btn-primary"
            disabled={searching}
            onClick={() => runSearch(false)}
          >
            {searching && <span className="spinner" />}
            {searching ? "Searching..." : "Search Prior Art"}
          </button>
          {error && (
            <span className="text-sm text-red-400">{error}</span>
          )}
        </div>
      </div>

      {/* Search results */}
      {state.priorArt.length > 0 && (
        <div className="space-y-4">
          {/* Results header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <h3 className="text-lg font-semibold text-zinc-100">
                Search Results
              </h3>
              <span className="rounded-md bg-[var(--surface-2)] px-2 py-0.5 font-mono text-xs text-zinc-400">
                {state.priorArt.length} of {state.searchTotal}
              </span>
            </div>
            {approvedCount > 0 && (
              <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-300">
                {approvedCount} approved
              </span>
            )}
          </div>

          {/* Result cards */}
          <div className="space-y-3">
            {state.priorArt.map((result, idx) => {
              const isApproved = state.approvedArt.includes(idx);
              const isRejected = rejectedArt.includes(idx);
              const citations = citationsMap[idx];

              return (
                <div
                  key={`${result.patentNumber}-${idx}`}
                  className={`edison-card transition-all ${
                    isApproved
                      ? "border-indigo-500/30 bg-indigo-500/[0.03]"
                      : isRejected
                      ? "border-red-500/20 opacity-50"
                      : "hover:border-white/[0.1]"
                  }`}
                >
                  {/* Title */}
                  <h4
                    className="text-sm font-semibold leading-snug text-zinc-100"
                    dangerouslySetInnerHTML={{
                      __html: highlightKeywords(result.title, allSearchKeywords),
                    }}
                  />

                  {/* Patent number badge + meta */}
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                    <a
                      href={`https://patents.google.com/patent/${result.patentNumber}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-md border border-indigo-500/20 bg-indigo-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-indigo-300 transition-colors hover:border-indigo-500/40 hover:text-indigo-200"
                    >
                      {result.patentNumber}
                    </a>
                    {result.assignee && (
                      <span>{result.assignee}</span>
                    )}
                    {result.year > 0 && (
                      <span>{result.year}</span>
                    )}
                    {result.kindCode && (
                      <span className="rounded border border-sky-500/20 bg-sky-500/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                        {result.kindCode}
                      </span>
                    )}
                    {result.cpc && (
                      <span className="rounded border border-violet-500/20 bg-violet-500/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-violet-300">
                        {result.cpc}
                      </span>
                    )}
                  </div>

                  {/* Abstract */}
                  {result.abstract && (
                    <p
                      className="mt-3 text-xs leading-relaxed text-zinc-400"
                      dangerouslySetInnerHTML={{
                        __html: highlightKeywords(result.abstract, allSearchKeywords),
                      }}
                    />
                  )}

                  {/* Action buttons */}
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleApprove(idx)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all ${
                        isApproved
                          ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-300"
                          : "border-white/[0.06] text-zinc-500 hover:border-indigo-500/30 hover:text-indigo-400"
                      }`}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      {isApproved ? "Approved" : "Approve"}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleReject(idx)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all ${
                        isRejected
                          ? "border-red-500/40 bg-red-500/15 text-red-300"
                          : "border-white/[0.06] text-zinc-500 hover:border-red-500/30 hover:text-red-400"
                      }`}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                      {isRejected ? "Rejected" : "Reject"}
                    </button>
                    <button
                      type="button"
                      onClick={() => loadCitations(idx, result.patentNumber)}
                      className="btn-ghost text-[11px]"
                    >
                      {citations?.loading ? (
                        <span className="spinner" />
                      ) : (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                        </svg>
                      )}
                      Related patents
                    </button>
                  </div>

                  {/* Citations expanded */}
                  {citations && !citations.loading && (
                    <div className="mt-3 rounded-lg border border-white/[0.04] bg-[var(--surface-2)] p-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        {/* Forward citations (cited by) */}
                        <div>
                          <h5 className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
                            Forward Citations ({citations.citing.length})
                          </h5>
                          {citations.citing.length === 0 ? (
                            <p className="text-xs text-zinc-600">None found</p>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {citations.citing.slice(0, 10).map((c) => (
                                <a
                                  key={c.patent_id}
                                  href={`https://patents.google.com/patent/${c.patent_id}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded border border-white/[0.06] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] text-indigo-400 transition-colors hover:border-indigo-500/30"
                                >
                                  {c.patent_id}
                                </a>
                              ))}
                              {citations.citing.length > 10 && (
                                <span className="px-1.5 py-0.5 text-[10px] text-zinc-600">
                                  +{citations.citing.length - 10} more
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Backward citations (cites) */}
                        <div>
                          <h5 className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
                            Backward Citations ({citations.cited.length})
                          </h5>
                          {citations.cited.length === 0 ? (
                            <p className="text-xs text-zinc-600">None found</p>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {citations.cited.slice(0, 10).map((c) => (
                                <a
                                  key={c.patent_id}
                                  href={`https://patents.google.com/patent/${c.patent_id}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded border border-white/[0.06] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] text-indigo-400 transition-colors hover:border-indigo-500/30"
                                >
                                  {c.patent_id}
                                </a>
                              ))}
                              {citations.cited.length > 10 && (
                                <span className="px-1.5 py-0.5 text-[10px] text-zinc-600">
                                  +{citations.cited.length - 10} more
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Load more */}
          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                className="btn-secondary"
                disabled={loadingMore}
                onClick={() => runSearch(true)}
              >
                {loadingMore && <span className="spinner" />}
                {loadingMore ? "Loading..." : "Load More Results"}
              </button>
            </div>
          )}

          {/* Claim drafting options */}
          {approvedCount > 0 && (
            <div className="edison-card space-y-4">
              <h3 className="text-sm font-semibold text-zinc-100">
                Claim Drafting Options
              </h3>
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                    Independent Claims
                  </label>
                  <select
                    value={numIndependent}
                    onChange={(e) => setNumIndependent(Number(e.target.value))}
                    className="edison-input w-auto min-w-[80px] cursor-pointer text-xs"
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                    Dependent Claims
                  </label>
                  <select
                    value={numDependent}
                    onChange={(e) => setNumDependent(Number(e.target.value))}
                    className="edison-input w-auto min-w-[80px] cursor-pointer text-xs"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleDraftClaim}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                  Draft Claim from Approved Art
                </button>
              </div>
              <p className="text-xs text-zinc-500">
                {approvedCount} patent{approvedCount !== 1 ? "s" : ""} approved as prior art reference{approvedCount !== 1 ? "s" : ""}.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
