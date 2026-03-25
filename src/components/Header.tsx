"use client";

import { AuditEntry } from "@/lib/types";
import { useState, useEffect, useRef } from "react";

interface Props {
  currentStep: number;
  goToStep: (n: number) => void;
  auditLog: AuditEntry[];
  onClearState: () => void;
}

const steps = [
  { num: 1, label: "Idea & Codes" },
  { num: 2, label: "Prior Art Search" },
  { num: 3, label: "Draft Claim" },
];

const auditLabels: Record<string, string> = {
  analyze: "Analyzed invention",
  search: "Prior art search",
  generate_claim: "Generated claims",
  export: "Exported claims",
  strategy_build: "Built strategy",
};

export default function Header({
  currentStep,
  goToStep,
  auditLog,
  onClearState,
}: Props) {
  const [showActivity, setShowActivity] = useState(false);
  const actRef = useRef<HTMLDivElement>(null);
  const actBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (
        actRef.current &&
        !actRef.current.contains(e.target as Node) &&
        actBtnRef.current &&
        !actBtnRef.current.contains(e.target as Node)
      ) {
        setShowActivity(false);
      }
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return (
    <header className="sticky top-0 z-50 flex items-center justify-between gap-4 border-b border-white/[0.06] bg-[#09090b]/80 px-6 py-4 backdrop-blur-xl md:px-10">
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/10">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="text-indigo-400"
          >
            <path d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48 2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48 2.83-2.83" />
          </svg>
        </div>
        <span className="text-sm font-semibold tracking-wide text-zinc-100">
          <span className="text-indigo-400">EDISON</span>{" "}
          <span className="font-normal text-zinc-400">INTELLIGENCE</span>
        </span>
      </div>

      <nav className="flex items-center gap-1" aria-label="Workflow steps">
        {steps.map((s, i) => {
          const isActive = currentStep === s.num;
          const isDone = currentStep > s.num;
          return (
            <div key={s.num} className="flex items-center gap-1">
              {i > 0 && (
                <div
                  className={`mx-1 h-px w-6 transition-colors ${
                    isDone ? "bg-indigo-500/40" : "bg-white/[0.06]"
                  }`}
                />
              )}
              <button
                onClick={() => goToStep(s.num)}
                className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                  isActive
                    ? "text-indigo-300"
                    : isDone
                    ? "text-zinc-500"
                    : "text-zinc-600"
                }`}
                aria-current={isActive ? "step" : undefined}
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border font-mono text-[10px] transition-all ${
                    isActive
                      ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-300"
                      : isDone
                      ? "border-indigo-500/20 bg-indigo-500/5 text-indigo-400/60"
                      : "border-white/[0.08] bg-[var(--surface-2)] text-zinc-600"
                  }`}
                >
                  {isDone ? (
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  ) : (
                    s.num
                  )}
                </span>
                <span className="hidden sm:inline">{s.label}</span>
              </button>
            </div>
          );
        })}
      </nav>

      <div className="relative flex items-center gap-2">
        <button
          ref={actBtnRef}
          className="btn-ghost"
          onClick={() => setShowActivity(!showActivity)}
        >
          Activity
        </button>
        <button
          className="btn-ghost opacity-60"
          onClick={() => {
            if (confirm("Clear all progress and start over?"))
              onClearState();
          }}
        >
          Start Over
        </button>

        {showActivity && (
          <div
            ref={actRef}
            className="absolute right-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-xl border border-white/[0.06] bg-[var(--surface-2)] shadow-2xl"
          >
            <div className="border-b border-white/[0.06] px-4 py-2.5 text-[10px] font-medium uppercase tracking-widest text-zinc-500">
              Session Activity
            </div>
            <div className="max-h-64 overflow-y-auto p-2">
              {auditLog.length === 0 ? (
                <div className="px-3 py-2 text-xs text-zinc-600">
                  No activity yet
                </div>
              ) : (
                [...auditLog].reverse().map((e, i) => {
                  const d = new Date(e.timestamp);
                  const label = auditLabels[e.action] || e.action;
                  const details = e.details as Record<string, number>;
                  const extra = details?.keywordCount
                    ? ` (${details.keywordCount} keywords)`
                    : details?.resultCount
                    ? ` (${details.resultCount} results)`
                    : details?.format
                    ? ` (${details.format})`
                    : "";
                  return (
                    <div
                      key={i}
                      className="rounded-md px-3 py-1.5 text-xs text-zinc-500"
                    >
                      <span className="font-medium text-indigo-400">
                        {label}
                      </span>
                      {extra} &mdash; {d.toLocaleTimeString()}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
