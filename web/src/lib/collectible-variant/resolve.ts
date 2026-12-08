import type {
  BaseFinish,
  CanonicalVariant,
  EvidenceNote,
  MagicPrintingInput,
  MagicResolution,
  MarketKind,
  PhysicalEvidence,
  ResolutionState,
  ShadowComparison,
} from "./types";
import { COLLECTIBLE_VARIANT_SCHEMA_VERSION } from "./types";

const FOIL_TREATMENTS: Record<string, { id: string; label: string }> = {
  surgefoil: { id: "surge", label: "Surge Foil" },
  galaxyfoil: { id: "galaxy", label: "Galaxy Foil" },
  chocobotrackfoil: { id: "chocobo_track", label: "Chocobo Track Foil" },
  texturedfoil: { id: "textured", label: "Textured Foil" },
  textured: { id: "textured", label: "Textured Foil" },
  confettifoil: { id: "confetti", label: "Confetti Foil" },
  ripplefoil: { id: "ripple", label: "Ripple Foil" },
  raisedfoil: { id: "raised", label: "Raised Foil" },
  halofoil: { id: "halo", label: "Halo Foil" },
  stepandcompleat: { id: "step_and_compleat", label: "Step-and-Compleat" },
  doublerainbow: { id: "double_rainbow", label: "Double Rainbow" },
  etchedfoil: { id: "etched", label: "Etched Foil" },
};

/** Provider words that describe a release, not a physical foil. */
const PROMOTIONAL = new Set([
  "universesbeyond",
  "boosterfun",
  "promo",
  "buyabox",
  "prerelease",
  "release",
  "fnm",
  "judgegift",
  "instore",
  "convention",
  "setpromo",
  "league",
  "tourney",
  "playerrewards",
  "starterdeck",
  "giftbox",
  "themepack",
  "serialized",
  "ffvii",
  "ffxiv",
  "ffvi",
  "ffx",
  "ffxv",
  "ffxii",
  "ffix",
  "ffviii",
  "ffi",
  "ffii",
  "ffiii",
  "ffiv",
  "ffv",
  "ffxi",
  "ffxiii",
  "ffxvi",
]);

type Draft = {
  baseFinish: BaseFinish;
  treatments: string[];
  labels: string[];
};

export function variantFingerprint(input: {
  game: string;
  setCode: string;
  collectorNumber: string;
  printingId: string;
  baseFinish: BaseFinish;
  treatments: string[];
  language?: string;
}): string {
  const treats = [...input.treatments].sort().join("+") || "none";
  const language = input.language ? `|lang:${input.language.toLowerCase()}` : "";
  return [
    "cv1",
    input.game,
    input.setCode.trim().toLowerCase(),
    input.collectorNumber.trim(),
    input.printingId.trim(),
    input.baseFinish,
    treats,
  ].join("|") + language;
}

const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(n: number, x: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * SHA-256, 256-bit hex. Collision resistance is the standard SHA-256 level.
 * Canonical string: `cv1|game|set|exact collector number|printing id|finish|sorted treatments`,
 * plus `|lang:code` only when a non-English language is confirmed.
 * Collector numbers are trimmed, not stripped. Set codes are lowercased.
 * Fingerprint version is the `cv1` prefix. A future version is a new prefix,
 * and the old fingerprint is kept as an alias. SHA-256 is not the permanent id.
 */
export function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLength = bytes.length * 8;
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, bitLength >>> 0);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000));
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA_K[i] + w[i]) >>> 0;
      const s0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((word) => word.toString(16).padStart(8, "0")).join("");
}

/** Id assigned once from the creation fingerprint. Later corrections must not recompute it. */
export function variantIdForFingerprint(fingerprint: string): string {
  const hex = sha256Hex(`collectible-variant-v1:${fingerprint}`);
  const variantNibble = (Number.parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80;
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `${variantNibble.toString(16).padStart(2, "0")}${hex.slice(18, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

function positive(raw: string | null | undefined): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function classifyPromos(promoTypes: string[]): {
  treatments: Array<{ id: string; label: string }>;
  promotional: string[];
  unknownTerms: string[];
  serialized: boolean;
} {
  const treatments: Array<{ id: string; label: string }> = [];
  const promotional: string[] = [];
  const unknownTerms: string[] = [];
  let serialized = false;
  const seen = new Set<string>();
  for (const raw of promoTypes) {
    const key = raw.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (key === "serialized") serialized = true;
    const treatment = FOIL_TREATMENTS[key];
    if (treatment) {
      if (!treatments.some((row) => row.id === treatment.id)) treatments.push(treatment);
      continue;
    }
    if (PROMOTIONAL.has(key)) {
      promotional.push(key);
      continue;
    }
    unknownTerms.push(raw.trim());
  }
  return { treatments, promotional, unknownTerms, serialized };
}

/** Only finish and treatment pairs the printing's own evidence supports. */
export function supportedMagicDrafts(input: MagicPrintingInput): Draft[] {
  const finishes = new Set(input.finishes.map((row) => row.toLowerCase()));
  const { treatments } = classifyPromos(input.promoTypes ?? []);
  const foilTreatments = treatments.filter((row) => row.id !== "etched");
  const drafts: Draft[] = [];
  if (finishes.has("nonfoil")) drafts.push({ baseFinish: "nonfoil", treatments: [], labels: [] });
  if (finishes.has("foil")) {
    if (foilTreatments.length === 0) {
      drafts.push({ baseFinish: "foil", treatments: [], labels: ["Traditional Foil"] });
    } else {
      for (const treatment of foilTreatments) {
        drafts.push({
          baseFinish: "foil",
          treatments: [treatment.id],
          labels: [treatment.label],
        });
      }
    }
  }
  if (finishes.has("etched") || treatments.some((row) => row.id === "etched")) {
    drafts.push({ baseFinish: "etched", treatments: [], labels: ["Etched Foil"] });
  }
  return drafts;
}

function marketplaceForDraft(
  input: MagicPrintingInput,
  draft: Draft,
): { printing?: string; amount?: number; confidence: "high" | "low" | "none"; source?: string } {
  const rows = (input.marketplacePrintings ?? []).filter((row) => {
    const language = (row.language ?? "English").toLowerCase();
    return language === "english" || language === "en";
  });
  const wanted = draft.baseFinish === "nonfoil" ? "normal" : draft.baseFinish === "etched" ? "etched" : "foil";
  const exactName = draft.labels[0]?.toLowerCase();
  const named = exactName
    ? rows.find((row) => row.printing.trim().toLowerCase() === exactName && row.price != null)
    : undefined;
  if (named?.price != null) {
    return { printing: named.printing, amount: named.price, confidence: "high", source: "justtcg" };
  }
  const foilDrafts = supportedMagicDrafts(input).filter((row) => row.baseFinish === "foil");
  const generic = rows.find((row) => row.printing.trim().toLowerCase() === wanted && row.price != null);
  if (!generic) {
    if (draft.baseFinish === "foil" && foilDrafts.length === 1 && draft.treatments.length > 0) {
      return { confidence: "none" };
    }
    return { confidence: "none" };
  }
  if (draft.baseFinish === "foil" && foilDrafts.length !== 1) return { confidence: "none" };
  if (draft.baseFinish === "foil" && draft.treatments.length > 0) {
    return { printing: generic.printing, amount: generic.price ?? undefined, confidence: "high", source: "justtcg" };
  }
  if (draft.baseFinish === "foil" && draft.treatments.length === 0) {
    return { printing: generic.printing, amount: generic.price ?? undefined, confidence: "high", source: "justtcg" };
  }
  if (wanted === "normal" && draft.baseFinish === "nonfoil") {
    return { printing: generic.printing, amount: generic.price ?? undefined, confidence: "high", source: "justtcg" };
  }
  return { confidence: "none" };
}

function marketForDraft(input: MagicPrintingInput, draft: Draft): CanonicalVariant["market"] {
  const reference: CanonicalVariant["market"]["reference"] = [];
  const usd = positive(input.prices?.usd);
  const usdFoil = positive(input.prices?.usd_foil);
  const usdEtched = positive(input.prices?.usd_etched);
  if (usd != null) reference.push({ label: "nonfoil", amount: usd, source: "scryfall" });
  if (usdFoil != null) reference.push({ label: "foil", amount: usdFoil, source: "scryfall" });
  if (usdEtched != null) reference.push({ label: "etched", amount: usdEtched, source: "scryfall" });

  const mapped = marketplaceForDraft(input, draft);
  if (mapped.amount != null && mapped.confidence === "high") {
    return { kind: "exact", amount: mapped.amount, source: mapped.source, reference };
  }
  if (draft.baseFinish === "nonfoil" && usd != null && draft.treatments.length === 0) {
    return { kind: "exact", amount: usd, source: "scryfall", reference };
  }
  if (draft.baseFinish === "etched" && usdEtched != null) {
    return { kind: "exact", amount: usdEtched, source: "scryfall", reference };
  }
  if (draft.baseFinish === "foil" && draft.treatments.length === 0 && usdFoil != null) {
    return { kind: "exact", amount: usdFoil, source: "scryfall", reference };
  }
  if (draft.baseFinish === "foil" && draft.treatments.length > 0 && usdFoil != null && supportedMagicDrafts(input).filter((row) => row.baseFinish === "foil").length === 1) {
    return { kind: "exact", amount: usdFoil, source: "scryfall", reference };
  }
  const other = reference.filter((row) => row.label !== draft.baseFinish);
  return {
    kind: other.length ? "reference" : "unavailable",
    source: other.length ? "reference_only" : undefined,
    reference,
  };
}

function buildVariant(input: MagicPrintingInput, draft: Draft, physical: PhysicalEvidence | undefined, selected: boolean): CanonicalVariant {
  const promo = classifyPromos(input.promoTypes ?? []);
  const confirmedLanguage = input.languageConfirmed || physical?.languageConfirmed ? (physical?.language ?? input.language) : undefined;
  const fingerprint = variantFingerprint({
    game: "magic",
    setCode: input.setCode,
    collectorNumber: input.collectorNumber,
    printingId: input.scryfallId,
    baseFinish: draft.baseFinish,
    treatments: draft.treatments,
    language: confirmedLanguage && confirmedLanguage.toLowerCase() !== "en" && confirmedLanguage.toLowerCase() !== "english" ? confirmedLanguage : undefined,
  });
  const state: ResolutionState = physical?.staffConfirmed && selected ? "confirmed_by_staff" : "resolved";
  const market = marketForDraft(input, draft);
  const evidence: EvidenceNote[] = [
    { source: "scryfall", field: "collector_number", detail: input.collectorNumber },
    { source: "scryfall", field: "finishes", detail: input.finishes.join(", ") || "none" },
    { source: "scryfall", field: "promo_types", detail: (input.promoTypes ?? []).join(", ") || "none" },
  ];
  if (market.kind !== "exact") {
    evidence.push({
      source: market.source ?? "none",
      field: "price",
      detail: "Exact price for this finish is not available. Other prices stay reference only.",
    });
  }
  const automaticOfferEligible = selected && market.kind === "exact" && (market.amount ?? 0) > 0;
  return {
    id: variantIdForFingerprint(fingerprint),
    schemaVersion: COLLECTIBLE_VARIANT_SCHEMA_VERSION,
    revision: 1,
    game: "magic",
    fingerprint,
    aliases: [],
    name: input.name,
    setCode: input.setCode.trim().toLowerCase(),
    collectorNumber: input.collectorNumber.trim(),
    printingId: input.scryfallId,
    language: {
      state: confirmedLanguage ? "confirmed_by_staff" : "unresolved",
      code: confirmedLanguage,
      assumedForSearch: !confirmedLanguage,
    },
    baseFinish: { state, value: draft.baseFinish },
    treatment: { state: draft.treatments.length ? state : "not_applicable", values: draft.treatments, labels: draft.labels },
    promotional: promo.promotional,
    unknownTerms: promo.unknownTerms,
    serialized: promo.serialized,
    providers: {
      state: input.tcgplayerId || input.scryfallId ? "resolved" : "unresolved",
      scryfallId: input.scryfallId,
      tcgplayerId: input.tcgplayerId ? String(input.tcgplayerId) : undefined,
      tcgplayerEtchedId: input.tcgplayerEtchedId ? String(input.tcgplayerEtchedId) : undefined,
      marketplacePrinting: marketplaceForDraft(input, draft).printing,
      confidence: marketplaceForDraft(input, draft).confidence,
    },
    market,
    automaticOfferEligible,
    manualInventoryEligible: true,
    evidence,
    history: [{ revision: 1, at: "1970-01-01T00:00:00.000Z", reason: "created from provider evidence", change: "create" }],
  };
}

function draftMatchesPhysical(draft: Draft, physical: PhysicalEvidence | undefined): boolean {
  if (!physical?.finish || physical.finish === "unknown") {
    if (physical?.treatment) return draft.treatments.includes(physical.treatment);
    return false;
  }
  if (draft.baseFinish !== physical.finish) return false;
  if (physical.treatment) return draft.treatments.includes(physical.treatment);
  if (physical.finish === "foil" && draft.treatments.length > 0) return true;
  return draft.treatments.length === 0 || physical.finish !== "foil";
}

/**
 * Magic printing to the variants that evidence actually supports.
 * Shop and customer entry both call this. It does not write inventory.
 */
export function resolveMagicPrinting(input: MagicPrintingInput, physical?: PhysicalEvidence): MagicResolution {
  const drafts = supportedMagicDrafts(input);
  const warnings: string[] = [];
  const promo = classifyPromos(input.promoTypes ?? []);
  if (promo.unknownTerms.length) {
    warnings.push(`Unrecognized provider terms kept for review: ${promo.unknownTerms.join(", ")}.`);
  }
  const matched = drafts.filter((draft) => draftMatchesPhysical(draft, physical));
  const staffPicked = Boolean(physical?.staffConfirmed && matched.length === 1);
  const singlePhysical = matched.length === 1 && (physical?.finish && physical.finish !== "unknown" || physical?.treatment);
  const selectedDraft = staffPicked || singlePhysical ? matched[0] : drafts.length === 1 ? drafts[0] : undefined;
  const candidates = drafts.map((draft) => buildVariant(input, draft, physical, draft === selectedDraft));
  const selected = selectedDraft
    ? candidates.find((row) => row.baseFinish.value === selectedDraft.baseFinish && row.treatment.values.join("+") === selectedDraft.treatments.join("+"))
    : undefined;
  if (!selected && candidates.length > 1) {
    warnings.push("More than one physical variant is possible. The finish is unresolved.");
  }
  if (selected && selected.market.kind !== "exact") {
    warnings.push(`${selected.treatment.labels[0] ?? selected.baseFinish.value} has no exact provider price.`);
  }
  const printingResolved = Boolean(input.setCode.trim() && input.collectorNumber.trim() && input.scryfallId.trim());
  return {
    game: "magic",
    printingState: printingResolved ? "resolved" : "unresolved",
    logicalCardState: input.name.trim() ? "resolved" : "unresolved",
    artworkState: input.scryfallId.trim() ? "resolved" : "unresolved",
    candidates,
    selected,
    automaticOfferEligible: Boolean(selected?.automaticOfferEligible),
    manualInventoryEligible: printingResolved,
    warnings,
  };
}

export function staffCandidateView(variant: CanonicalVariant): {
  name: string;
  setAndNumber: string;
  finish: string;
  treatment: string;
  price?: number;
  priceSource?: string;
  priceKind: MarketKind;
  status: ResolutionState;
  warning?: string;
} {
  return {
    name: variant.name,
    setAndNumber: `${variant.setCode.toUpperCase()} #${variant.collectorNumber}`,
    finish: variant.baseFinish.value ?? "unresolved",
    treatment: variant.treatment.labels[0] ?? "None",
    price: variant.market.kind === "exact" || variant.market.kind === "manual" ? variant.market.amount : undefined,
    priceSource: variant.market.source,
    priceKind: variant.market.kind,
    status: variant.baseFinish.state,
    warning: variant.market.kind === "exact" ? undefined : "Exact price is unavailable. Reference prices are not an offer.",
  };
}

export function compareWithCurrent(
  current: { collectorNumber?: string; finish?: string; price?: number; cardLinkKey?: string; tcgplayerId?: string },
  resolution: MagicResolution,
): ShadowComparison {
  const selected = resolution.selected;
  const notes = [...resolution.warnings];
  const currentFinish = (current.finish ?? "").toLowerCase();
  const finishAgrees = selected
    ? currentFinish === selected.baseFinish.value ||
      (currentFinish === "foil" && selected.baseFinish.value === "foil")
    : false;
  const priceAgrees =
    selected?.market.kind === "exact" && current.price != null
      ? Math.abs(current.price - (selected.market.amount ?? 0)) < 0.001
      : selected?.market.kind !== "exact" && !(current.price != null && current.price > 0 && currentFinish.length > 0);
  const sharedProduct = resolution.candidates.filter((row) => row.providers.tcgplayerId && row.providers.tcgplayerId === current.tcgplayerId);
  const falseMergeRisk = sharedProduct.length > 1 && Boolean(current.cardLinkKey?.endsWith("-f") || current.cardLinkKey?.endsWith("-nm"));
  if (!selected) notes.push("Staff confirmation required before an automatic offer.");
  return {
    identityAgrees: Boolean(selected),
    printingAgrees: resolution.printingState === "resolved" && (current.collectorNumber ?? "").trim().toLowerCase() === (selected?.collectorNumber ?? resolution.candidates[0]?.collectorNumber ?? "").trim().toLowerCase(),
    finishAgrees,
    priceAgrees,
    falseMergeRisk,
    falseSplitRisk: Boolean(current.cardLinkKey?.endsWith("-etched")) && selected?.baseFinish.value === "foil" && selected.treatment.values.length === 0,
    automaticOfferEligible: resolution.automaticOfferEligible,
    needsStaff: !selected,
    notes,
  };
}

/** Store, variant, condition, language, grade, and serialized copy. Never a TCGplayer id. */
export function inventoryMatchKey(input: {
  storeId: string;
  variantId: string;
  condition: string;
  language?: string;
  grade?: string;
  serial?: string;
}): string {
  return [
    input.storeId.trim(),
    input.variantId,
    input.condition.trim().toLowerCase(),
    (input.language ?? "unconfirmed").trim().toLowerCase(),
    (input.grade ?? "").trim().toLowerCase(),
    (input.serial ?? "").trim(),
  ].join("|");
}

export function auditBarcodeKey(
  key: string,
  variants: CanonicalVariant[],
): { ambiguous: boolean; reason: string } {
  if (!/-\d|^m-|[a-z]/.test(key) && !key.includes("-")) {
    return { ambiguous: false, reason: "Not a card barcode." };
  }
  const ending = key.split("-").pop() ?? "";
  if (ending === "f") {
    const foils = variants.filter((row) => row.baseFinish.value === "foil");
    const specialty = foils.filter((row) => row.treatment.values.length > 0);
    if (specialty.length && foils.length !== 1) {
      return { ambiguous: true, reason: "The -f barcode can be traditional foil or a specialty foil. Review it instead of picking one." };
    }
    if (specialty.length === 1 && foils.length === 1) {
      return {
        ambiguous: true,
        reason: "This product's only foil is a specialty treatment. An older -f label may mean that treatment, so it is flagged rather than relinked.",
      };
    }
  }
  return { ambiguous: false, reason: "The barcode ending matches one stored finish, or it is an existing nonfoil or traditional-foil label." };
}

/** A resolved physical variant may be stored. An unfinished scan may not. */
export function canPersistResolvedVariant(resolution: MagicResolution): boolean {
  return Boolean(
    resolution.selected?.baseFinish.value &&
      resolution.printingState === "resolved" &&
      resolution.selected.collectorNumber.trim(),
  );
}

export type { MarketKind };
