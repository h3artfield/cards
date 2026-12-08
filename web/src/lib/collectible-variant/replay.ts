import type { InventoryItem } from "../types";
import { resolveMagicPrinting } from "./resolve";
import type { MagicPrintingInput } from "./types";

const SPECIALTY = /\b(surge foil|galaxy foil|etched foil|foil etched|chocobo track|textured foil|confetti foil|ripple foil|raised foil|halo foil)\b/i;

export type ReplayClass =
  | "legacy_barcode_unique"
  | "duplicate_barcode"
  | "missing_collector_number"
  | "language_unconfirmed"
  | "order_linked"
  | "ordinary";

export function inventoryText(row: Pick<InventoryItem, "productName" | "displayName" | "tcgplayerCondition" | "condition">): string {
  return [row.productName, row.displayName, row.tcgplayerCondition, row.condition].filter(Boolean).join(" | ");
}

export function namedLanguage(text: string): string | null {
  const match = text.match(/\b(japanese|chinese|korean|german|french|italian|spanish|portuguese|russian)\b/i);
  return match?.[1]?.toLowerCase() ?? null;
}

/**
 * What the register does today when several rows share a barcode:
 * the first row with stock, otherwise the first row returned.
 */
export function registerChoice<T extends { quantity?: number }>(matches: T[]): T | null {
  if (!matches.length) return null;
  return matches.find((row) => (row.quantity ?? 0) > 0) ?? matches[0] ?? null;
}

export function classifyReplayRow(row: InventoryItem, duplicate: boolean): ReplayClass[] {
  const classes: ReplayClass[] = [];
  const text = inventoryText(row);
  if (!row.cardNumber?.trim()) classes.push("missing_collector_number");
  if (!namedLanguage(text)) classes.push("language_unconfirmed");
  if (duplicate) classes.push("duplicate_barcode");
  if (SPECIALTY.test(text) && row.cardLinkKey?.endsWith("-f") && !duplicate) classes.push("legacy_barcode_unique");
  if (row.orderId) classes.push("order_linked");
  if (!classes.length) classes.push("ordinary");
  return classes;
}

export type ReplayFinding =
  | "correctly_represented"
  | "recoverable_specialty"
  | "ambiguous_physical_finish"
  | "missing_collector_number"
  | "language_unconfirmed"
  | "provider_language"
  | "pricing_uses_other_finish"
  | "false_merge"
  | "false_split_if_relabeled"
  | "barcode_ambiguity"
  | "physical_inspection"
  | "missing_provider";

export type ReplayCatalogCard = {
  name: string;
  setCode: string;
  collectorNumber: string;
  scryfallId: string;
  lang?: string;
  finishes: string[];
  promoTypes?: string[];
  prices?: MagicPrintingInput["prices"];
  tcgplayerId?: string;
};

const LANGUAGE_SUFFIX = /-(it|ja|de|fr|es|pt|ko|ru|zhs|zht|en|ph)$/i;

function storedFinish(key: string): "nonfoil" | "foil" | "unknown" {
  const withoutLanguage = key.replace(LANGUAGE_SUFFIX, "");
  const ending = withoutLanguage.split("-").pop() ?? "";
  if (ending === "f" || ending === "surge" || ending === "etched" || ending === "galaxy") return "foil";
  if (ending === "nm" || ending === "lp" || ending === "mp" || ending === "hp" || ending === "dmg") return "nonfoil";
  return "unknown";
}

/** Classifies one stored row against catalog evidence. Does not write inventory or infer a missing finish. */
export function classifyCatalogReplay(input: {
  cardLinkKey: string;
  cardNumber: string;
  text: string;
  listPrice?: number;
  duplicate: boolean;
  differentProductOnKey: boolean;
  catalog?: ReplayCatalogCard | null;
}): ReplayFinding[] {
  const findings: ReplayFinding[] = [];
  const key = input.cardLinkKey;
  const text = input.text;
  if (!input.cardNumber.trim() && !input.catalog?.collectorNumber) findings.push("missing_collector_number");
  if (!namedLanguage(text)) findings.push("language_unconfirmed");
  if (input.catalog?.lang) findings.push("provider_language");
  if (input.duplicate) findings.push("barcode_ambiguity");
  if (input.differentProductOnKey) findings.push("false_merge");
  const specialty = SPECIALTY.test(text);
  if (specialty && key.endsWith("-f") && !input.duplicate) findings.push("recoverable_specialty");
  if (specialty && input.duplicate) findings.push("physical_inspection");
  if (!input.catalog) {
    findings.push("missing_provider");
    return findings;
  }
  const resolution = resolveMagicPrinting({
    name: input.catalog.name,
    setCode: input.catalog.setCode,
    collectorNumber: input.catalog.collectorNumber,
    scryfallId: input.catalog.scryfallId,
    finishes: input.catalog.finishes,
    promoTypes: input.catalog.promoTypes,
    prices: input.catalog.prices,
    tcgplayerId: input.catalog.tcgplayerId,
  });
  const finish = storedFinish(key);
  const foils = resolution.candidates.filter((row) => row.baseFinish.value === "foil");
  if (finish === "foil" && foils.length > 1 && !specialty) findings.push("ambiguous_physical_finish");
  if (finish === "unknown" && resolution.candidates.length > 1) findings.push("ambiguous_physical_finish");
  if (specialty && key.endsWith("-f")) findings.push("false_split_if_relabeled");
  const selected = finish === "nonfoil"
    ? resolution.candidates.find((row) => row.baseFinish.value === "nonfoil")
    : finish === "foil"
      ? foils.find((row) => specialty ? row.treatment.values.length > 0 : row.treatment.values.length === 0) ?? (foils.length === 1 ? foils[0] : undefined)
      : undefined;
  const other = selected?.market.reference.find((row) => row.label !== selected.baseFinish.value);
  if (
    selected &&
    selected.market.kind !== "exact" &&
    input.listPrice != null &&
    other &&
    Math.abs(input.listPrice - other.amount) / other.amount < 0.15
  ) {
    findings.push("pricing_uses_other_finish");
  }
  const blocked = new Set<ReplayFinding>([
    "missing_collector_number",
    "ambiguous_physical_finish",
    "barcode_ambiguity",
    "false_merge",
    "physical_inspection",
    "missing_provider",
    "pricing_uses_other_finish",
  ]);
  if (!findings.some((finding) => blocked.has(finding))) findings.push("correctly_represented");
  return findings;
}
