/** Schema version of the canonical collectible variant record. */
export const COLLECTIBLE_VARIANT_SCHEMA_VERSION = 1 as const;

export type ResolutionState =
  | "unresolved"
  | "candidate"
  | "resolved"
  | "confirmed_by_staff"
  | "not_applicable";

export type MarketKind = "exact" | "reference" | "unavailable" | "manual";

export type BaseFinish = "nonfoil" | "foil" | "etched";

export type EvidenceNote = {
  source: string;
  field: string;
  detail: string;
};

export type RevisionEntry = {
  revision: number;
  at: string;
  operator?: string;
  reason: string;
  change: string;
};

export type ManualValuation = {
  amount: number;
  source: string;
  reason: string;
  operator: string;
  at: string;
};

export type CanonicalVariant = {
  /** Permanent id. Corrections do not mint a new one. */
  id: string;
  schemaVersion: typeof COLLECTIBLE_VARIANT_SCHEMA_VERSION;
  revision: number;
  game: string;
  /** Current match key. Not the primary key. */
  fingerprint: string;
  /** Earlier fingerprints that must keep resolving to this id. */
  aliases: string[];
  name: string;
  setCode: string;
  /** Exact collector number as published. Leading zeros are kept. */
  collectorNumber: string;
  printingId?: string;
  language: { state: ResolutionState; code?: string; assumedForSearch: boolean };
  baseFinish: { state: ResolutionState; value?: BaseFinish };
  treatment: { state: ResolutionState; values: string[]; labels: string[] };
  /** Promo and frame words that are not a physical finish. */
  promotional: string[];
  /** Provider words we do not yet treat as a confirmed treatment. */
  unknownTerms: string[];
  serialized: boolean;
  providers: {
    state: ResolutionState;
    scryfallId?: string;
    tcgplayerId?: string;
    tcgplayerEtchedId?: string;
    marketplacePrinting?: string;
    confidence: "high" | "low" | "none";
  };
  market: {
    kind: MarketKind;
    amount?: number;
    source?: string;
    reference: Array<{ label: string; amount: number; source: string }>;
    manual?: ManualValuation;
  };
  automaticOfferEligible: boolean;
  manualInventoryEligible: boolean;
  evidence: EvidenceNote[];
  history: RevisionEntry[];
};

export type MagicPrintingInput = {
  name: string;
  setCode: string;
  collectorNumber: string;
  scryfallId: string;
  finishes: string[];
  promoTypes?: string[];
  frameEffects?: string[];
  tcgplayerId?: string | null;
  tcgplayerEtchedId?: string | null;
  prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
  productName?: string;
  language?: string;
  languageConfirmed?: boolean;
  marketplacePrintings?: Array<{ printing: string; price: number | null; language?: string }>;
};

export type PhysicalEvidence = {
  finish?: BaseFinish | "unknown";
  treatment?: string;
  language?: string;
  languageConfirmed?: boolean;
  staffConfirmed?: boolean;
};

export type MagicResolution = {
  game: "magic";
  printingState: ResolutionState;
  logicalCardState: ResolutionState;
  artworkState: ResolutionState;
  candidates: CanonicalVariant[];
  /** Set only when one variant is established or staff confirmed one. */
  selected?: CanonicalVariant;
  automaticOfferEligible: boolean;
  manualInventoryEligible: boolean;
  warnings: string[];
};

export type ShadowComparison = {
  identityAgrees: boolean;
  printingAgrees: boolean;
  finishAgrees: boolean;
  priceAgrees: boolean;
  falseMergeRisk: boolean;
  falseSplitRisk: boolean;
  automaticOfferEligible: boolean;
  needsStaff: boolean;
  notes: string[];
};

export type Reassignment = {
  fromId: string;
  toId: string;
  operator: string;
  reason: string;
  at: string;
};
