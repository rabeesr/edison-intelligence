export interface KindCode {
  code: string;
  label: string;
  reason: string;
}

export interface CpcCode {
  code: string;
  reason: string;
}

export interface CpcCandidate {
  code: string;
  explanation: string;
}

export interface ChecklistItem {
  id: string;
  question: string;
  category?: string;
}

export interface PriorArtResult {
  patentNumber: string;
  title: string;
  assignee: string;
  year: number;
  kindCode: string;
  abstract: string;
  cpc: string;
}

export interface ClaimVersion {
  text: string;
  timestamp: string;
}

export interface AuditEntry {
  action: string;
  details: Record<string, unknown>;
  timestamp: string;
}

export interface AppState {
  ideaText: string;
  keywords: string[];
  selectedKeywords: string[];
  kindCodes: KindCode[];
  selectedKindCodes: string[];
  cpcCodes: CpcCode[];
  selectedCpcCodes: string[];
  priorArt: PriorArtResult[];
  approvedArt: number[];
  claimDraft: string;
  claimHistory: ClaimVersion[];
  auditLog: AuditEntry[];
  currentStep: number;
  searchAfter: unknown;
  searchTotal: number;
  searchKeywords: string[];
  strategyBuilt: boolean;
  strategyDecomposition: Record<string, string[]> | null;
  strategySynonyms: unknown;
  strategyCpc: { primary: CpcCandidate[]; secondary: CpcCandidate[] };
  strategyBoolean: {
    broad: string[];
    intermediate: string[];
    noveltyAttack: string[];
  };
  strategySeed: string;
  strategyComparison: { checklist: ChecklistItem[] };
  strategySaturation: string;
  searchQueryGroups: string[];
  searchCpcCodesList: string[];
}

export const initialState: AppState = {
  ideaText: "",
  keywords: [],
  selectedKeywords: [],
  kindCodes: [],
  selectedKindCodes: [],
  cpcCodes: [],
  selectedCpcCodes: [],
  priorArt: [],
  approvedArt: [],
  claimDraft: "",
  claimHistory: [],
  auditLog: [],
  currentStep: 1,
  searchAfter: null,
  searchTotal: 0,
  searchKeywords: [],
  strategyBuilt: false,
  strategyDecomposition: null,
  strategySynonyms: null,
  strategyCpc: { primary: [], secondary: [] },
  strategyBoolean: { broad: [], intermediate: [], noveltyAttack: [] },
  strategySeed: "",
  strategyComparison: { checklist: [] },
  strategySaturation: "",
  searchQueryGroups: [],
  searchCpcCodesList: [],
};
