"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { AppState, ClaimVersion } from "@/lib/types";
import { generateClaims, validateClaims, exportClaims } from "@/lib/api";

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  goToStep: (n: number) => void;
  shouldGenerate: boolean;
  numIndependent: number;
  numDependent: number;
}

interface ValidationResult {
  valid: boolean;
  issues: string[];
  claimCount: number;
}

const MAX_VERSIONS = 10;

export default function StepThree({
  state,
  setState,
  goToStep,
  shouldGenerate,
  numIndependent,
  numDependent,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [exporting, setExporting] = useState<"pdf" | "docx" | null>(null);

  const contentRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const historyBtnRef = useRef<HTMLButtonElement>(null);
  const generatedRef = useRef(false);

  // Close history dropdown on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (
        historyRef.current &&
        !historyRef.current.contains(e.target as Node) &&
        historyBtnRef.current &&
        !historyBtnRef.current.contains(e.target as Node)
      ) {
        setShowHistory(false);
      }
    }
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, []);

  // Sync contentEditable with state
  useEffect(() => {
    if (contentRef.current && state.claimDraft) {
      contentRef.current.innerText = state.claimDraft;
    }
  }, [state.claimDraft]);

  const pushToHistory = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      const version: ClaimVersion = {
        text,
        timestamp: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        claimHistory: [version, ...prev.claimHistory].slice(0, MAX_VERSIONS),
      }));
    },
    [setState]
  );

  const doGenerate = useCallback(async () => {
    setLoading(true);
    setError(null);
    setValidation(null);
    try {
      const approvedPriorArt = state.approvedArt.map(
        (idx) => state.priorArt[idx]
      );
      const result = await generateClaims({
        invention_text: state.ideaText,
        prior_art: approvedPriorArt,
        num_independent: numIndependent,
        num_dependent: numDependent,
      });

      const claimsText = result.claims;
      const version: ClaimVersion = {
        text: claimsText,
        timestamp: new Date().toISOString(),
      };

      setState((prev) => ({
        ...prev,
        claimDraft: claimsText,
        claimHistory: [version, ...prev.claimHistory].slice(0, MAX_VERSIONS),
        auditLog: [
          ...prev.auditLog,
          {
            action: "generate_claim",
            details: {
              numIndependent,
              numDependent,
              demoMode: result.demoMode,
            },
            timestamp: new Date().toISOString(),
          },
        ],
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate claims");
    } finally {
      setLoading(false);
    }
  }, [
    state.approvedArt,
    state.priorArt,
    state.ideaText,
    numIndependent,
    numDependent,
    setState,
  ]);

  // Generate on mount when shouldGenerate is true
  useEffect(() => {
    if (shouldGenerate && !generatedRef.current) {
      generatedRef.current = true;
      doGenerate();
    }
  }, [shouldGenerate, doGenerate]);

  const getCurrentText = useCallback((): string => {
    return contentRef.current?.innerText ?? state.claimDraft;
  }, [state.claimDraft]);

  const handleContentBlur = useCallback(() => {
    const text = getCurrentText();
    if (text !== state.claimDraft) {
      setState((prev) => ({ ...prev, claimDraft: text }));
    }
  }, [getCurrentText, state.claimDraft, setState]);

  const handleRegenerate = useCallback(async () => {
    const current = getCurrentText();
    if (current.trim()) {
      pushToHistory(current);
    }
    await doGenerate();
  }, [getCurrentText, pushToHistory, doGenerate]);

  const handleValidate = useCallback(async () => {
    const text = getCurrentText();
    if (!text.trim()) return;
    setValidating(true);
    setValidation(null);
    try {
      const result = await validateClaims(text);
      setValidation(result);
    } catch (err) {
      setValidation({
        valid: false,
        issues: [err instanceof Error ? err.message : "Validation request failed"],
        claimCount: 0,
      });
    } finally {
      setValidating(false);
    }
  }, [getCurrentText]);

  const handleCopy = useCallback(async () => {
    const text = getCurrentText();
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for older browsers
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [getCurrentText]);

  const handleExport = useCallback(
    async (format: "pdf" | "docx") => {
      const text = getCurrentText();
      if (!text.trim()) return;
      setExporting(format);
      try {
        const blob = await exportClaims(format, text);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `patent-claims.${format === "pdf" ? "pdf" : "docx"}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        setState((prev) => ({
          ...prev,
          auditLog: [
            ...prev.auditLog,
            {
              action: "export",
              details: { format },
              timestamp: new Date().toISOString(),
            },
          ],
        }));
      } catch (err) {
        setError(
          err instanceof Error ? err.message : `Export to ${format} failed`
        );
      } finally {
        setExporting(null);
      }
    },
    [getCurrentText, setState]
  );

  const handleRestoreVersion = useCallback(
    (version: ClaimVersion) => {
      // Save current text before restoring
      const current = getCurrentText();
      if (current.trim() && current !== version.text) {
        pushToHistory(current);
      }
      setState((prev) => ({ ...prev, claimDraft: version.text }));
      setShowHistory(false);
      setValidation(null);
    },
    [getCurrentText, pushToHistory, setState]
  );

  // ------ Loading state ------
  if (loading) {
    return (
      <section className="animate-fade-up mx-auto flex max-w-4xl flex-col items-center justify-center py-32">
        <div className="spinner-lg mb-6" />
        <h2 className="text-lg font-semibold text-zinc-100">
          Drafting patent claims&hellip;
        </h2>
        <p className="mt-2 text-sm text-zinc-500">
          Analyzing invention against prior art and generating structured claims
        </p>
      </section>
    );
  }

  // ------ Error state ------
  if (error && !state.claimDraft) {
    return (
      <section className="animate-fade-up mx-auto max-w-4xl py-16">
        <div className="edison-card border-red-500/20 bg-red-500/[0.04]">
          <div className="flex items-start gap-4 p-6">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/10">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="text-red-400"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="15" y1="9" x2="9" y2="15" />
                <line x1="9" y1="9" x2="15" y2="15" />
              </svg>
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-red-300">
                Claim Generation Failed
              </h3>
              <p className="mt-1 text-sm text-zinc-400">{error}</p>
              <div className="mt-4 flex gap-3">
                <button className="btn-primary" onClick={doGenerate}>
                  Retry
                </button>
                <button
                  className="btn-secondary"
                  onClick={() => goToStep(2)}
                >
                  Back to Prior Art
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // ------ Empty state (no draft yet, not generating) ------
  if (!state.claimDraft && !loading) {
    return (
      <section className="animate-fade-up mx-auto max-w-4xl py-16">
        <div className="edison-card p-8 text-center">
          <p className="text-sm text-zinc-500">
            No claim draft available. Generate claims to get started.
          </p>
          <button className="btn-primary mt-4" onClick={doGenerate}>
            Generate Claims
          </button>
        </div>
      </section>
    );
  }

  // ------ Main claim editor ------
  return (
    <section className="animate-fade-up mx-auto max-w-4xl py-8">
      {/* Step header */}
      <div className="mb-6">
        <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-600">
          Step 03 / 03
        </p>
        <h2 className="mt-1 text-xl font-semibold text-zinc-100">
          First Claim Draft
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          Review and refine the generated patent claims. Edit inline, validate
          format, or export when ready.
        </p>
      </div>

      {/* Error banner (non-blocking) */}
      {error && (
        <div className="mb-4 rounded-lg border border-red-500/20 bg-red-500/[0.04] px-4 py-3 text-sm text-red-300">
          {error}
          <button
            className="ml-3 text-red-400 underline underline-offset-2 hover:text-red-300"
            onClick={() => setError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Claim card */}
      <div className="edison-card overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-5 py-3">
          {/* Status badge */}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-400">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
            Draft Ready
          </span>

          <div className="flex-1" />

          {/* Validate */}
          <button
            className="btn-ghost text-xs"
            onClick={handleValidate}
            disabled={validating}
          >
            {validating ? (
              <>
                <span className="spinner mr-1.5" />
                Validating&hellip;
              </>
            ) : (
              <>
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="mr-1.5"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                Validate Format
              </>
            )}
          </button>

          {/* Version history */}
          <div className="relative">
            <button
              ref={historyBtnRef}
              className="btn-ghost text-xs"
              onClick={() => setShowHistory(!showHistory)}
              disabled={state.claimHistory.length === 0}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="mr-1.5"
              >
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              History
              {state.claimHistory.length > 0 && (
                <span className="ml-1 text-zinc-600">
                  ({state.claimHistory.length})
                </span>
              )}
            </button>

            {showHistory && state.claimHistory.length > 0 && (
              <div
                ref={historyRef}
                className="absolute right-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-xl border border-white/[0.06] bg-[#19191d] shadow-2xl"
              >
                <div className="border-b border-white/[0.06] px-4 py-2.5 text-[10px] font-medium uppercase tracking-widest text-zinc-500">
                  Version History
                </div>
                <div className="max-h-64 overflow-y-auto p-1.5">
                  {state.claimHistory.map((v, i) => {
                    const date = new Date(v.timestamp);
                    const preview =
                      v.text.length > 80
                        ? v.text.slice(0, 80) + "..."
                        : v.text;
                    return (
                      <button
                        key={`${v.timestamp}-${i}`}
                        className="w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/[0.04]"
                        onClick={() => handleRestoreVersion(v)}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-indigo-400">
                            Version {state.claimHistory.length - i}
                          </span>
                          <span className="text-[10px] text-zinc-600">
                            {date.toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                          {preview}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Copy */}
          <button className="btn-ghost text-xs" onClick={handleCopy}>
            {copied ? (
              <span className="text-emerald-400">Copied!</span>
            ) : (
              <>
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="mr-1.5"
                >
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
                Copy
              </>
            )}
          </button>

          {/* Export PDF */}
          <button
            className="btn-ghost text-xs"
            onClick={() => handleExport("pdf")}
            disabled={exporting !== null}
          >
            {exporting === "pdf" ? (
              <>
                <span className="spinner mr-1.5" />
                Exporting&hellip;
              </>
            ) : (
              <>
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="mr-1.5"
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
                PDF
              </>
            )}
          </button>

          {/* Export Word */}
          <button
            className="btn-ghost text-xs"
            onClick={() => handleExport("docx")}
            disabled={exporting !== null}
          >
            {exporting === "docx" ? (
              <>
                <span className="spinner mr-1.5" />
                Exporting&hellip;
              </>
            ) : (
              <>
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="mr-1.5"
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                </svg>
                Word
              </>
            )}
          </button>
        </div>

        {/* Content area */}
        <div
          ref={contentRef}
          contentEditable
          suppressContentEditableWarning
          onBlur={handleContentBlur}
          className="min-h-[320px] whitespace-pre-wrap px-6 py-5 text-sm leading-7 text-zinc-200 outline-none focus:ring-1 focus:ring-indigo-500/30"
          style={{ fontFamily: "'Inter', system-ui, sans-serif" }}
          role="textbox"
          aria-label="Claim draft editor"
          aria-multiline="true"
        />
      </div>

      {/* Validation result */}
      {validation && (
        <div
          className={`mt-4 rounded-lg border px-5 py-4 ${
            validation.valid
              ? "border-emerald-500/20 bg-emerald-500/[0.04]"
              : "border-red-500/20 bg-red-500/[0.04]"
          }`}
        >
          <div className="flex items-center gap-2">
            {validation.valid ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="text-emerald-400"
              >
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="text-red-400"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            )}
            <span
              className={`text-sm font-medium ${
                validation.valid ? "text-emerald-300" : "text-red-300"
              }`}
            >
              {validation.valid
                ? `Valid format — ${validation.claimCount} claim${
                    validation.claimCount !== 1 ? "s" : ""
                  } detected`
                : `${validation.issues.length} issue${
                    validation.issues.length !== 1 ? "s" : ""
                  } found`}
            </span>
          </div>

          {!validation.valid && validation.issues.length > 0 && (
            <ul className="mt-3 space-y-1.5 pl-6">
              {validation.issues.map((issue, i) => (
                <li
                  key={i}
                  className="text-sm text-red-300/80 before:mr-2 before:text-red-500/40 before:content-['•']"
                  style={{ listStyleType: "none" }}
                >
                  <span className="text-red-500/40 mr-2">&bull;</span>
                  {issue}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Bottom action row */}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button className="btn-secondary" onClick={handleCopy}>
          {copied ? (
            <span className="text-emerald-400">Copied!</span>
          ) : (
            <>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="mr-1.5"
              >
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              Copy Claims
            </>
          )}
        </button>

        <button
          className="btn-secondary"
          onClick={() => handleExport("pdf")}
          disabled={exporting !== null}
        >
          {exporting === "pdf" ? (
            <>
              <span className="spinner mr-1.5" />
              Exporting&hellip;
            </>
          ) : (
            "Export PDF"
          )}
        </button>

        <button
          className="btn-secondary"
          onClick={() => handleExport("docx")}
          disabled={exporting !== null}
        >
          {exporting === "docx" ? (
            <>
              <span className="spinner mr-1.5" />
              Exporting&hellip;
            </>
          ) : (
            "Export Word"
          )}
        </button>

        <div className="flex-1" />

        <button className="btn-primary" onClick={handleRegenerate}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="mr-1.5"
          >
            <polyline points="23 4 23 10 17 10" />
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
          </svg>
          Regenerate
        </button>

        <button className="btn-ghost" onClick={() => goToStep(2)}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="mr-1.5"
          >
            <line x1="19" y1="12" x2="5" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
          Back to Prior Art
        </button>
      </div>
    </section>
  );
}
