"use client";

import { useState, useRef, useCallback } from "react";
import { AppState, KindCode, CpcCode } from "@/lib/types";
import {
  analyzeInvention,
  strategyDecompose,
  strategySynonyms,
  strategyCpc,
  strategyBooleanQueries,
  strategySeed,
  strategyComparison,
  strategySaturation,
} from "@/lib/api";

declare global {
  interface Window {
    pdfjsLib: any;
    mammoth: any;
  }
}

const MAX_FILE_CHARS = 25000;
const MAX_FILE_SIZE_MB = 10;

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  goToStep: (n: number) => void;
}

/* ---------- SVG icons ---------- */

function ChevronDown({ open }: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-zinc-500"
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

/* ---------- strategy step labels ---------- */

const STRATEGY_STEPS = [
  "Decomposing invention features...",
  "Expanding synonyms & terminology...",
  "Identifying CPC classifications...",
  "Generating boolean search queries...",
  "Building seed patent strategy...",
  "Creating examiner comparison checklist...",
  "Designing saturation test plan...",
];

const STRATEGY_BLOCK_TITLES = [
  "Feature Decomposition",
  "Synonym Expansion",
  "CPC Classifications",
  "Boolean Search Queries",
  "Seed Patent Strategy",
  "Examiner Comparison Checklist",
  "Saturation Test Plan",
];

/* ---------- file parsing helpers ---------- */

async function extractTextFromFile(file: File): Promise<string> {
  const ext = file.name.split(".").pop()?.toLowerCase();

  if (ext === "txt") {
    return file.text();
  }

  if (ext === "pdf") {
    if (!window.pdfjsLib) {
      throw new Error("PDF.js library not loaded. Please reload the page.");
    }
    const buf = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      pages.push(
        content.items
          .map((item: any) => item.str)
          .join(" ")
      );
    }
    return pages.join("\n\n");
  }

  if (ext === "docx") {
    if (!window.mammoth) {
      throw new Error("Mammoth library not loaded. Please reload the page.");
    }
    const buf = await file.arrayBuffer();
    const result = await window.mammoth.extractRawText({ arrayBuffer: buf });
    return result.value;
  }

  throw new Error(`Unsupported file type: .${ext}`);
}

/* ---------- main component ---------- */

export default function StepOne({ state, setState, goToStep }: Props) {
  /* --- local UI state --- */
  const [analyzing, setAnalyzing] = useState(false);
  const [buildingStrategy, setBuildingStrategy] = useState(false);
  const [strategyStep, setStrategyStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadFileName, setUploadFileName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Collapsible strategy blocks
  const [openBlocks, setOpenBlocks] = useState<Record<number, boolean>>({});

  // Editable strategy local state
  const [editDecomposition, setEditDecomposition] = useState("");
  const [editSynonyms, setEditSynonyms] = useState("");
  const [editBooleanBroad, setEditBooleanBroad] = useState<string[]>([]);
  const [editBooleanIntermediate, setEditBooleanIntermediate] = useState<string[]>([]);
  const [editBooleanNovelty, setEditBooleanNovelty] = useState<string[]>([]);
  const [editCpcPrimary, setEditCpcPrimary] = useState<{ code: string; explanation: string }[]>([]);
  const [editCpcSecondary, setEditCpcSecondary] = useState<{ code: string; explanation: string }[]>([]);
  const [editSeed, setEditSeed] = useState("");
  const [editChecklist, setEditChecklist] = useState<{ id: string; question: string; category?: string }[]>([]);
  const [editSaturation, setEditSaturation] = useState("");

  // Add inputs
  const [newKeyword, setNewKeyword] = useState("");
  const [newCpc, setNewCpc] = useState("");
  const [newKindCode, setNewKindCode] = useState("");
  const [newBooleanQuery, setNewBooleanQuery] = useState("");
  const [newBooleanCategory, setNewBooleanCategory] = useState<"broad" | "intermediate" | "noveltyAttack">("broad");
  const [newStrategyCpc, setNewStrategyCpc] = useState("");
  const [newChecklistItem, setNewChecklistItem] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);

  const busy = analyzing || buildingStrategy;

  /* --- toggle helpers --- */

  const toggleBlock = (idx: number) => {
    setOpenBlocks((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const toggleKeyword = (kw: string) => {
    setState((prev) => ({
      ...prev,
      selectedKeywords: prev.selectedKeywords.includes(kw)
        ? prev.selectedKeywords.filter((k) => k !== kw)
        : [...prev.selectedKeywords, kw],
    }));
  };

  const removeKeyword = (kw: string) => {
    setState((prev) => ({
      ...prev,
      keywords: prev.keywords.filter((k) => k !== kw),
      selectedKeywords: prev.selectedKeywords.filter((k) => k !== kw),
    }));
  };

  const addKeyword = () => {
    const kw = newKeyword.trim();
    if (!kw) return;
    setState((prev) => ({
      ...prev,
      keywords: prev.keywords.includes(kw) ? prev.keywords : [...prev.keywords, kw],
      selectedKeywords: prev.selectedKeywords.includes(kw) ? prev.selectedKeywords : [...prev.selectedKeywords, kw],
    }));
    setNewKeyword("");
  };

  const toggleCpc = (code: string) => {
    setState((prev) => ({
      ...prev,
      selectedCpcCodes: prev.selectedCpcCodes.includes(code)
        ? prev.selectedCpcCodes.filter((c) => c !== code)
        : [...prev.selectedCpcCodes, code],
    }));
  };

  const removeCpc = (code: string) => {
    setState((prev) => ({
      ...prev,
      cpcCodes: prev.cpcCodes.filter((c) => c.code !== code),
      selectedCpcCodes: prev.selectedCpcCodes.filter((c) => c !== code),
    }));
  };

  const addCpc = () => {
    const code = newCpc.trim().toUpperCase();
    if (!code) return;
    setState((prev) => ({
      ...prev,
      cpcCodes: prev.cpcCodes.some((c) => c.code === code)
        ? prev.cpcCodes
        : [...prev.cpcCodes, { code, reason: "Manually added" }],
      selectedCpcCodes: prev.selectedCpcCodes.includes(code)
        ? prev.selectedCpcCodes
        : [...prev.selectedCpcCodes, code],
    }));
    setNewCpc("");
  };

  const toggleKindCode = (code: string) => {
    setState((prev) => ({
      ...prev,
      selectedKindCodes: prev.selectedKindCodes.includes(code)
        ? prev.selectedKindCodes.filter((c) => c !== code)
        : [...prev.selectedKindCodes, code],
    }));
  };

  const removeKindCode = (code: string) => {
    setState((prev) => ({
      ...prev,
      kindCodes: prev.kindCodes.filter((k) => k.code !== code),
      selectedKindCodes: prev.selectedKindCodes.filter((k) => k !== code),
    }));
  };

  const addKindCode = () => {
    const code = newKindCode.trim().toUpperCase();
    if (!code) return;
    setState((prev) => ({
      ...prev,
      kindCodes: prev.kindCodes.some((k) => k.code === code)
        ? prev.kindCodes
        : [...prev.kindCodes, { code, label: code, reason: "Manually added" }],
      selectedKindCodes: prev.selectedKindCodes.includes(code)
        ? prev.selectedKindCodes
        : [...prev.selectedKindCodes, code],
    }));
    setNewKindCode("");
  };

  /* --- file upload --- */

  const handleFile = useCallback(async (file: File) => {
    setUploadError(null);
    setUploadFileName(null);

    const sizeMb = file.size / (1024 * 1024);
    if (sizeMb > MAX_FILE_SIZE_MB) {
      setUploadError(`File too large (${sizeMb.toFixed(1)} MB). Maximum is ${MAX_FILE_SIZE_MB} MB.`);
      return;
    }

    const ext = file.name.split(".").pop()?.toLowerCase();
    if (!["txt", "pdf", "docx"].includes(ext || "")) {
      setUploadError("Unsupported file type. Please use .txt, .pdf, or .docx.");
      return;
    }

    try {
      let text = await extractTextFromFile(file);
      if (text.length > MAX_FILE_CHARS) {
        text = text.slice(0, MAX_FILE_CHARS);
      }
      setState((prev) => ({ ...prev, ideaText: text }));
      setUploadFileName(file.name);
    } catch (err: any) {
      setUploadError(err.message || "Failed to read file.");
    }
  }, [setState]);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragActive(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(true);
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
  };

  const onFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  /* --- quick analyze --- */

  const handleQuickAnalyze = async () => {
    if (!state.ideaText.trim()) return;
    setAnalyzing(true);
    setError(null);
    try {
      const result = await analyzeInvention(state.ideaText);
      setState((prev) => ({
        ...prev,
        keywords: result.keywords,
        selectedKeywords: [...result.keywords],
        kindCodes: result.kindCodes,
        selectedKindCodes: result.kindCodes.map((k) => k.code),
        cpcCodes: result.cpcCodes,
        selectedCpcCodes: result.cpcCodes.map((c) => c.code),
        auditLog: [
          ...prev.auditLog,
          {
            action: "analyze",
            details: { keywordCount: result.keywords.length, demoMode: result.demoMode },
            timestamp: new Date().toISOString(),
          },
        ],
      }));
    } catch (err: any) {
      setError(err.message || "Analysis failed.");
    } finally {
      setAnalyzing(false);
    }
  };

  /* --- build strategy --- */

  const handleBuildStrategy = async () => {
    if (!state.ideaText.trim()) return;
    setBuildingStrategy(true);
    setStrategyStep(0);
    setError(null);

    try {
      // Step 1: Decompose
      setStrategyStep(0);
      const decomp = await strategyDecompose(state.ideaText);

      // Step 2: Synonyms
      setStrategyStep(1);
      const syns = await strategySynonyms(state.ideaText, decomp);

      // Step 3: CPC
      setStrategyStep(2);
      const cpc = await strategyCpc(state.ideaText, decomp);

      // Step 4: Boolean queries
      setStrategyStep(3);
      const bool = await strategyBooleanQueries(state.ideaText, decomp, syns, cpc);

      // Step 5: Seed
      setStrategyStep(4);
      const seed = await strategySeed(state.ideaText);

      // Step 6: Comparison
      setStrategyStep(5);
      const comp = await strategyComparison(state.ideaText);

      // Step 7: Saturation
      setStrategyStep(6);
      const sat = await strategySaturation(state.ideaText);

      // Collect all boolean queries into search groups
      const allQueries = [...bool.broad, ...bool.intermediate, ...bool.noveltyAttack];
      const allCpcCodes = [...cpc.primary, ...cpc.secondary].map((c) => c.code);

      setState((prev) => ({
        ...prev,
        strategyBuilt: true,
        strategyDecomposition: {
          coreFeatures: decomp.coreFeatures,
          supportingFeatures: decomp.supportingFeatures,
          claimedImprovements: decomp.claimedImprovements,
          hardwareSoftware: decomp.hardwareSoftware,
        },
        strategySynonyms: syns,
        strategyCpc: { primary: cpc.primary, secondary: cpc.secondary },
        strategyBoolean: {
          broad: bool.broad,
          intermediate: bool.intermediate,
          noveltyAttack: bool.noveltyAttack,
        },
        strategySeed: seed.instructions,
        strategyComparison: { checklist: comp.checklist },
        strategySaturation: sat.instructions,
        searchQueryGroups: allQueries,
        searchCpcCodesList: allCpcCodes,
        auditLog: [
          ...prev.auditLog,
          {
            action: "strategy_build",
            details: {
              steps: 7,
              queryCount: allQueries.length,
              cpcCount: allCpcCodes.length,
            },
            timestamp: new Date().toISOString(),
          },
        ],
      }));

      // Populate local editable state
      setEditDecomposition(
        JSON.stringify(
          {
            coreFeatures: decomp.coreFeatures,
            supportingFeatures: decomp.supportingFeatures,
            claimedImprovements: decomp.claimedImprovements,
            hardwareSoftware: decomp.hardwareSoftware,
          },
          null,
          2
        )
      );
      setEditSynonyms(JSON.stringify(syns, null, 2));
      setEditCpcPrimary(cpc.primary);
      setEditCpcSecondary(cpc.secondary);
      setEditBooleanBroad(bool.broad);
      setEditBooleanIntermediate(bool.intermediate);
      setEditBooleanNovelty(bool.noveltyAttack);
      setEditSeed(seed.instructions);
      setEditChecklist(comp.checklist);
      setEditSaturation(sat.instructions);

      // Open all blocks by default
      const allOpen: Record<number, boolean> = {};
      for (let i = 0; i < 7; i++) allOpen[i] = true;
      setOpenBlocks(allOpen);
    } catch (err: any) {
      setError(err.message || "Strategy build failed.");
    } finally {
      setBuildingStrategy(false);
    }
  };

  /* --- sync strategy edits to state --- */

  const syncStrategyEditsToState = () => {
    const allQueries = [...editBooleanBroad, ...editBooleanIntermediate, ...editBooleanNovelty].filter(Boolean);
    const allCpc = [...editCpcPrimary, ...editCpcSecondary].map((c) => c.code).filter(Boolean);

    setState((prev) => ({
      ...prev,
      strategyBoolean: {
        broad: editBooleanBroad.filter(Boolean),
        intermediate: editBooleanIntermediate.filter(Boolean),
        noveltyAttack: editBooleanNovelty.filter(Boolean),
      },
      strategyCpc: { primary: editCpcPrimary, secondary: editCpcSecondary },
      strategySeed: editSeed,
      strategyComparison: { checklist: editChecklist },
      strategySaturation: editSaturation,
      searchQueryGroups: allQueries,
      searchCpcCodesList: allCpc,
    }));
  };

  /* --- populate editable state from app state (when revisiting) --- */

  const ensureEditState = useCallback(() => {
    if (state.strategyBuilt && !editDecomposition && state.strategyDecomposition) {
      setEditDecomposition(JSON.stringify(state.strategyDecomposition, null, 2));
      setEditSynonyms(JSON.stringify(state.strategySynonyms, null, 2));
      setEditCpcPrimary(state.strategyCpc.primary);
      setEditCpcSecondary(state.strategyCpc.secondary);
      setEditBooleanBroad(state.strategyBoolean.broad);
      setEditBooleanIntermediate(state.strategyBoolean.intermediate);
      setEditBooleanNovelty(state.strategyBoolean.noveltyAttack);
      setEditSeed(state.strategySeed);
      setEditChecklist(state.strategyComparison.checklist);
      setEditSaturation(state.strategySaturation);
    }
  }, [state, editDecomposition]);

  // Populate on mount if strategy already built
  if (state.strategyBuilt && !editDecomposition && state.strategyDecomposition) {
    ensureEditState();
  }

  /* --- boolean query helpers --- */

  const updateBooleanQuery = (
    category: "broad" | "intermediate" | "noveltyAttack",
    index: number,
    value: string
  ) => {
    const setter =
      category === "broad"
        ? setEditBooleanBroad
        : category === "intermediate"
        ? setEditBooleanIntermediate
        : setEditBooleanNovelty;
    setter((prev) => prev.map((q, i) => (i === index ? value : q)));
  };

  const removeBooleanQuery = (category: "broad" | "intermediate" | "noveltyAttack", index: number) => {
    const setter =
      category === "broad"
        ? setEditBooleanBroad
        : category === "intermediate"
        ? setEditBooleanIntermediate
        : setEditBooleanNovelty;
    setter((prev) => prev.filter((_, i) => i !== index));
  };

  const addBooleanQuery = () => {
    const q = newBooleanQuery.trim();
    if (!q) return;
    const setter =
      newBooleanCategory === "broad"
        ? setEditBooleanBroad
        : newBooleanCategory === "intermediate"
        ? setEditBooleanIntermediate
        : setEditBooleanNovelty;
    setter((prev) => [...prev, q]);
    setNewBooleanQuery("");
  };

  /* --- strategy CPC helpers --- */

  const removeStrategyCpc = (code: string, tier: "primary" | "secondary") => {
    if (tier === "primary") {
      setEditCpcPrimary((prev) => prev.filter((c) => c.code !== code));
    } else {
      setEditCpcSecondary((prev) => prev.filter((c) => c.code !== code));
    }
  };

  const addStrategyCpc = () => {
    const code = newStrategyCpc.trim().toUpperCase();
    if (!code) return;
    const exists =
      editCpcPrimary.some((c) => c.code === code) || editCpcSecondary.some((c) => c.code === code);
    if (!exists) {
      setEditCpcSecondary((prev) => [...prev, { code, explanation: "Manually added" }]);
    }
    setNewStrategyCpc("");
  };

  /* --- checklist helpers --- */

  const updateChecklistItem = (index: number, value: string) => {
    setEditChecklist((prev) => prev.map((item, i) => (i === index ? { ...item, question: value } : item)));
  };

  const removeChecklistItem = (index: number) => {
    setEditChecklist((prev) => prev.filter((_, i) => i !== index));
  };

  const addChecklistItem = () => {
    const q = newChecklistItem.trim();
    if (!q) return;
    setEditChecklist((prev) => [
      ...prev,
      { id: `custom-${Date.now()}`, question: q },
    ]);
    setNewChecklistItem("");
  };

  /* ---------- render ---------- */

  return (
    <div className="mx-auto max-w-4xl space-y-6 animate-fade-up">
      {/* --- Invention Description --- */}
      <section className="edison-card">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-zinc-100">Describe Your Invention</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Provide a detailed description of your invention, including key features, improvements, and
            technical specifications.
          </p>
        </div>

        <textarea
          className="edison-input min-h-[180px] resize-y"
          placeholder="Describe your invention in detail..."
          value={state.ideaText}
          onChange={(e) => setState((prev) => ({ ...prev, ideaText: e.target.value }))}
          disabled={busy}
        />

        <div className="mt-2 flex items-center justify-between">
          <span className="text-[11px] text-zinc-600 font-mono">
            {state.ideaText.length.toLocaleString()} characters
          </span>
        </div>
      </section>

      {/* --- File Upload --- */}
      <section className="edison-card">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-zinc-100">Upload Document</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Or upload a .txt, .pdf, or .docx file (max {MAX_FILE_SIZE_MB} MB).
          </p>
        </div>

        <div
          className={`relative flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed px-6 py-8 transition-colors ${
            dragActive
              ? "border-indigo-500/60 bg-indigo-500/[0.04]"
              : "border-white/[0.08] bg-[var(--surface-2)] hover:border-white/[0.15]"
          }`}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
        >
          <UploadIcon />
          <p className="text-sm text-zinc-400">
            Drag and drop a file here, or{" "}
            <button
              type="button"
              className="text-indigo-400 hover:text-indigo-300 underline underline-offset-2"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              browse
            </button>
          </p>
          <p className="text-[11px] text-zinc-600">.txt, .pdf, .docx</p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.pdf,.docx"
            className="hidden"
            onChange={onFileInput}
            disabled={busy}
          />
        </div>

        {uploadFileName && (
          <div className="mt-3 flex items-center gap-2 text-xs text-zinc-400">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="text-emerald-400"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
            Loaded: <span className="font-mono text-zinc-300">{uploadFileName}</span>
          </div>
        )}

        {uploadError && (
          <div className="mt-3 rounded-md border border-red-500/20 bg-red-500/[0.06] px-3 py-2 text-xs text-red-400">
            {uploadError}
          </div>
        )}
      </section>

      {/* --- Action Buttons --- */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          className="btn-primary"
          onClick={handleBuildStrategy}
          disabled={busy || !state.ideaText.trim()}
        >
          {buildingStrategy && <span className="spinner" />}
          Build USPTO Search Strategy
        </button>
        <button
          className="btn-secondary"
          onClick={handleQuickAnalyze}
          disabled={busy || !state.ideaText.trim()}
        >
          {analyzing && <span className="spinner" />}
          Quick Analyze
        </button>
      </div>

      {/* --- Error --- */}
      {error && (
        <div className="rounded-lg border border-red-500/20 bg-red-500/[0.06] px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}

      {/* --- Strategy Build Progress --- */}
      {buildingStrategy && (
        <div className="edison-card animate-fade-up">
          <div className="flex items-center gap-4">
            <div className="spinner spinner-lg" />
            <div>
              <p className="text-sm font-medium text-zinc-100">Building Search Strategy</p>
              <p className="mt-0.5 text-xs text-zinc-500">
                Step {strategyStep + 1} of 7 &mdash; {STRATEGY_STEPS[strategyStep]}
              </p>
            </div>
          </div>
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-indigo-500 transition-all duration-500"
              style={{ width: `${((strategyStep + 1) / 7) * 100}%` }}
            />
          </div>
          <div className="mt-3 space-y-1">
            {STRATEGY_STEPS.map((label, i) => (
              <div key={i} className="flex items-center gap-2 text-xs">
                {i < strategyStep ? (
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    className="text-emerald-400"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                ) : i === strategyStep ? (
                  <span className="spinner" style={{ width: 12, height: 12, borderWidth: 1.5 }} />
                ) : (
                  <div className="h-3 w-3 rounded-full border border-white/[0.08]" />
                )}
                <span
                  className={
                    i < strategyStep
                      ? "text-zinc-500"
                      : i === strategyStep
                      ? "text-indigo-300 font-medium"
                      : "text-zinc-600"
                  }
                >
                  {label}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* --- Strategy Section --- */}
      {state.strategyBuilt && !buildingStrategy && (
        <section className="space-y-3 animate-fade-up">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-zinc-100">USPTO Search Strategy</h2>
            <span className="text-[10px] font-medium uppercase tracking-widest text-zinc-600">
              7 components
            </span>
          </div>

          {/* Block 0: Decomposition */}
          <div className="edison-card !p-0 overflow-hidden">
            <button
              className="flex w-full items-center justify-between px-5 py-3.5 text-left"
              onClick={() => toggleBlock(0)}
            >
              <span className="text-sm font-medium text-zinc-200">{STRATEGY_BLOCK_TITLES[0]}</span>
              <ChevronDown open={!!openBlocks[0]} />
            </button>
            {openBlocks[0] && (
              <div className="border-t border-white/[0.06] px-5 py-4">
                <textarea
                  className="edison-input min-h-[160px] resize-y text-xs"
                  value={editDecomposition}
                  onChange={(e) => setEditDecomposition(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* Block 1: Synonyms */}
          <div className="edison-card !p-0 overflow-hidden">
            <button
              className="flex w-full items-center justify-between px-5 py-3.5 text-left"
              onClick={() => toggleBlock(1)}
            >
              <span className="text-sm font-medium text-zinc-200">{STRATEGY_BLOCK_TITLES[1]}</span>
              <ChevronDown open={!!openBlocks[1]} />
            </button>
            {openBlocks[1] && (
              <div className="border-t border-white/[0.06] px-5 py-4">
                <textarea
                  className="edison-input min-h-[160px] resize-y text-xs"
                  value={editSynonyms}
                  onChange={(e) => setEditSynonyms(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* Block 2: CPC Classifications */}
          <div className="edison-card !p-0 overflow-hidden">
            <button
              className="flex w-full items-center justify-between px-5 py-3.5 text-left"
              onClick={() => toggleBlock(2)}
            >
              <span className="text-sm font-medium text-zinc-200">{STRATEGY_BLOCK_TITLES[2]}</span>
              <ChevronDown open={!!openBlocks[2]} />
            </button>
            {openBlocks[2] && (
              <div className="border-t border-white/[0.06] px-5 py-4 space-y-4">
                {editCpcPrimary.length > 0 && (
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-widest text-zinc-500">
                      Primary
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {editCpcPrimary.map((c) => (
                        <span key={c.code} className="tag-cpc selected group" title={c.explanation}>
                          {c.code}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeStrategyCpc(c.code, "primary");
                            }}
                            className="ml-1 opacity-60 hover:opacity-100"
                            aria-label={`Remove ${c.code}`}
                          >
                            &times;
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {editCpcSecondary.length > 0 && (
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-widest text-zinc-500">
                      Secondary
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {editCpcSecondary.map((c) => (
                        <span key={c.code} className="tag-cpc group" title={c.explanation}>
                          {c.code}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeStrategyCpc(c.code, "secondary");
                            }}
                            className="ml-1 opacity-60 hover:opacity-100"
                            aria-label={`Remove ${c.code}`}
                          >
                            &times;
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <input
                    className="edison-input !w-auto flex-1"
                    placeholder="Add CPC code..."
                    value={newStrategyCpc}
                    onChange={(e) => setNewStrategyCpc(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addStrategyCpc()}
                  />
                  <button className="btn-ghost" onClick={addStrategyCpc}>
                    <PlusIcon /> Add
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Block 3: Boolean Search Queries */}
          <div className="edison-card !p-0 overflow-hidden">
            <button
              className="flex w-full items-center justify-between px-5 py-3.5 text-left"
              onClick={() => toggleBlock(3)}
            >
              <span className="text-sm font-medium text-zinc-200">{STRATEGY_BLOCK_TITLES[3]}</span>
              <ChevronDown open={!!openBlocks[3]} />
            </button>
            {openBlocks[3] && (
              <div className="border-t border-white/[0.06] px-5 py-4 space-y-4">
                {/* Broad */}
                {editBooleanBroad.length > 0 && (
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-widest text-zinc-500">
                      Broad
                    </p>
                    <div className="space-y-1.5">
                      {editBooleanBroad.map((q, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input
                            className="edison-input flex-1 text-xs"
                            value={q}
                            onChange={(e) => updateBooleanQuery("broad", i, e.target.value)}
                          />
                          <button
                            className="btn-ghost !px-2 !py-1 text-zinc-600 hover:text-red-400"
                            onClick={() => removeBooleanQuery("broad", i)}
                            aria-label="Remove query"
                          >
                            &times;
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {/* Intermediate */}
                {editBooleanIntermediate.length > 0 && (
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-widest text-zinc-500">
                      Intermediate
                    </p>
                    <div className="space-y-1.5">
                      {editBooleanIntermediate.map((q, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input
                            className="edison-input flex-1 text-xs"
                            value={q}
                            onChange={(e) => updateBooleanQuery("intermediate", i, e.target.value)}
                          />
                          <button
                            className="btn-ghost !px-2 !py-1 text-zinc-600 hover:text-red-400"
                            onClick={() => removeBooleanQuery("intermediate", i)}
                            aria-label="Remove query"
                          >
                            &times;
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {/* Novelty Attack */}
                {editBooleanNovelty.length > 0 && (
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-widest text-zinc-500">
                      Novelty Attack
                    </p>
                    <div className="space-y-1.5">
                      {editBooleanNovelty.map((q, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input
                            className="edison-input flex-1 text-xs"
                            value={q}
                            onChange={(e) => updateBooleanQuery("noveltyAttack", i, e.target.value)}
                          />
                          <button
                            className="btn-ghost !px-2 !py-1 text-zinc-600 hover:text-red-400"
                            onClick={() => removeBooleanQuery("noveltyAttack", i)}
                            aria-label="Remove query"
                          >
                            &times;
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {/* Add new */}
                <div className="flex items-center gap-2">
                  <select
                    className="edison-input !w-auto !font-sans text-xs"
                    value={newBooleanCategory}
                    onChange={(e) => setNewBooleanCategory(e.target.value as any)}
                  >
                    <option value="broad">Broad</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="noveltyAttack">Novelty Attack</option>
                  </select>
                  <input
                    className="edison-input flex-1 text-xs"
                    placeholder="Add boolean query..."
                    value={newBooleanQuery}
                    onChange={(e) => setNewBooleanQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addBooleanQuery()}
                  />
                  <button className="btn-ghost" onClick={addBooleanQuery}>
                    <PlusIcon /> Add
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Block 4: Seed Patent Strategy */}
          <div className="edison-card !p-0 overflow-hidden">
            <button
              className="flex w-full items-center justify-between px-5 py-3.5 text-left"
              onClick={() => toggleBlock(4)}
            >
              <span className="text-sm font-medium text-zinc-200">{STRATEGY_BLOCK_TITLES[4]}</span>
              <ChevronDown open={!!openBlocks[4]} />
            </button>
            {openBlocks[4] && (
              <div className="border-t border-white/[0.06] px-5 py-4">
                <textarea
                  className="edison-input min-h-[120px] resize-y text-xs"
                  value={editSeed}
                  onChange={(e) => setEditSeed(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* Block 5: Examiner Comparison Checklist */}
          <div className="edison-card !p-0 overflow-hidden">
            <button
              className="flex w-full items-center justify-between px-5 py-3.5 text-left"
              onClick={() => toggleBlock(5)}
            >
              <span className="text-sm font-medium text-zinc-200">{STRATEGY_BLOCK_TITLES[5]}</span>
              <ChevronDown open={!!openBlocks[5]} />
            </button>
            {openBlocks[5] && (
              <div className="border-t border-white/[0.06] px-5 py-4 space-y-2">
                {editChecklist.map((item, i) => (
                  <div key={item.id} className="flex items-center gap-2">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-white/[0.04] font-mono text-[10px] text-zinc-600">
                      {i + 1}
                    </span>
                    <input
                      className="edison-input flex-1 text-xs"
                      value={item.question}
                      onChange={(e) => updateChecklistItem(i, e.target.value)}
                    />
                    <button
                      className="btn-ghost !px-2 !py-1 text-zinc-600 hover:text-red-400"
                      onClick={() => removeChecklistItem(i)}
                      aria-label="Remove item"
                    >
                      &times;
                    </button>
                  </div>
                ))}
                <div className="flex items-center gap-2 pt-1">
                  <input
                    className="edison-input flex-1 text-xs"
                    placeholder="Add checklist item..."
                    value={newChecklistItem}
                    onChange={(e) => setNewChecklistItem(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addChecklistItem()}
                  />
                  <button className="btn-ghost" onClick={addChecklistItem}>
                    <PlusIcon /> Add
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Block 6: Saturation Test */}
          <div className="edison-card !p-0 overflow-hidden">
            <button
              className="flex w-full items-center justify-between px-5 py-3.5 text-left"
              onClick={() => toggleBlock(6)}
            >
              <span className="text-sm font-medium text-zinc-200">{STRATEGY_BLOCK_TITLES[6]}</span>
              <ChevronDown open={!!openBlocks[6]} />
            </button>
            {openBlocks[6] && (
              <div className="border-t border-white/[0.06] px-5 py-4">
                <textarea
                  className="edison-input min-h-[120px] resize-y text-xs"
                  value={editSaturation}
                  onChange={(e) => setEditSaturation(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* Continue Button */}
          <div className="pt-2">
            <button
              className="btn-primary"
              onClick={() => {
                syncStrategyEditsToState();
                goToStep(2);
              }}
            >
              Continue to Prior Art Search
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            </button>
          </div>
        </section>
      )}

      {/* --- Extracted Tags Section (from quick analyze) --- */}
      {state.keywords.length > 0 && (
        <section className="space-y-5 animate-fade-up">
          {/* Keywords */}
          <div className="edison-card">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-200">Keywords</h3>
              <span className="text-[10px] font-medium uppercase tracking-widest text-zinc-600">
                {state.selectedKeywords.length} / {state.keywords.length} selected
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {state.keywords.map((kw) => {
                const selected = state.selectedKeywords.includes(kw);
                return (
                  <span
                    key={kw}
                    className={`tag-keyword ${selected ? "selected" : ""}`}
                    onClick={() => toggleKeyword(kw)}
                  >
                    {kw}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeKeyword(kw);
                      }}
                      className="ml-1 opacity-60 hover:opacity-100"
                      aria-label={`Remove ${kw}`}
                    >
                      &times;
                    </button>
                  </span>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <input
                className="edison-input !w-auto flex-1 text-xs"
                placeholder="Add keyword..."
                value={newKeyword}
                onChange={(e) => setNewKeyword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addKeyword()}
              />
              <button className="btn-ghost" onClick={addKeyword}>
                <PlusIcon /> Add
              </button>
            </div>
          </div>

          {/* CPC Codes */}
          {state.cpcCodes.length > 0 && (
            <div className="edison-card">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-200">CPC Classifications</h3>
                <span className="text-[10px] font-medium uppercase tracking-widest text-zinc-600">
                  {state.selectedCpcCodes.length} / {state.cpcCodes.length} selected
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {state.cpcCodes.map((c) => {
                  const selected = state.selectedCpcCodes.includes(c.code);
                  return (
                    <span
                      key={c.code}
                      className={`tag-cpc ${selected ? "selected" : ""}`}
                      onClick={() => toggleCpc(c.code)}
                      title={c.reason}
                    >
                      {c.code}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeCpc(c.code);
                        }}
                        className="ml-1 opacity-60 hover:opacity-100"
                        aria-label={`Remove ${c.code}`}
                      >
                        &times;
                      </button>
                    </span>
                  );
                })}
              </div>
              <div className="mt-3 flex items-center gap-2">
                <input
                  className="edison-input !w-auto flex-1 text-xs"
                  placeholder="Add CPC code..."
                  value={newCpc}
                  onChange={(e) => setNewCpc(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addCpc()}
                />
                <button className="btn-ghost" onClick={addCpc}>
                  <PlusIcon /> Add
                </button>
              </div>
            </div>
          )}

          {/* Kind Codes */}
          {state.kindCodes.length > 0 && (
            <div className="edison-card">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-200">Kind Codes</h3>
                <span className="text-[10px] font-medium uppercase tracking-widest text-zinc-600">
                  {state.selectedKindCodes.length} / {state.kindCodes.length} selected
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {state.kindCodes.map((k) => {
                  const selected = state.selectedKindCodes.includes(k.code);
                  return (
                    <span
                      key={k.code}
                      className={`tag-kind ${selected ? "selected" : ""}`}
                      onClick={() => toggleKindCode(k.code)}
                      title={`${k.label} - ${k.reason}`}
                    >
                      {k.code}
                      <span className="ml-1 text-[10px] opacity-70">{k.label}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeKindCode(k.code);
                        }}
                        className="ml-1 opacity-60 hover:opacity-100"
                        aria-label={`Remove ${k.code}`}
                      >
                        &times;
                      </button>
                    </span>
                  );
                })}
              </div>
              <div className="mt-3 flex items-center gap-2">
                <input
                  className="edison-input !w-auto flex-1 text-xs"
                  placeholder="Add kind code (e.g. A1)..."
                  value={newKindCode}
                  onChange={(e) => setNewKindCode(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addKindCode()}
                />
                <button className="btn-ghost" onClick={addKindCode}>
                  <PlusIcon /> Add
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* --- Continue without strategy (quick analyze path) --- */}
      {state.keywords.length > 0 && !state.strategyBuilt && !buildingStrategy && (
        <div className="pt-2 animate-fade-up">
          <button
            className="btn-primary"
            onClick={() => goToStep(2)}
          >
            Continue to Prior Art Search
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
