import { inventoryEffectiveQuantity } from "../inventory/status";
import type { InventoryItem } from "../types";

export type NewStockDecision =
  | { action: "increase"; inventoryId: string; reason: string }
  | { action: "create"; reason: string }
  | { action: "staff"; reason: string; candidateIds: string[] };

type StockRow = {
  id: string;
  storeId?: string;
  cardLinkKey?: string;
  canonicalVariantId?: string;
  condition?: string;
  language?: string;
  languageConfirmed?: boolean;
  serial?: string;
  status?: string;
  providerProductId?: string;
  setCode?: string;
  collectorNumber?: string;
  displayName?: string;
  finish?: "nonfoil" | "foil" | "unknown";
  treatment?: string;
  /** Sellable copies. Missing means the row can still take stock. Zero, and not sold, is an empty row. */
  quantity?: number;
};

export type NewStockEvidence = {
  storeId: string;
  cardLinkKey: string;
  canonicalVariantId?: string;
  condition?: string;
  language?: string;
  languageConfirmed?: boolean;
  serial?: string;
  providerProductId?: string;
  setCode?: string;
  collectorNumber?: string;
  displayName?: string;
  finish?: "nonfoil" | "foil" | "unknown";
  treatment?: string;
  rows: StockRow[];
};

const LANGUAGE_SUFFIX = /-(it|ja|zh|de|fr|es|pt|ko|ru|zhs|zht|en|ph)$/i;
const NAMED_TREATMENTS = ["surge", "etched", "galaxy", "textured", "confetti", "ripple", "raised", "halo", "step", "rainbow"];
const PLAIN_ENDINGS = new Set(["nm", "lp", "mp", "hp", "dmg", "sealed"]);
const WEAR_GRADES: Array<[RegExp, string]> = [
  [/\bnear mint\b|\bnm\b/, "nm"],
  [/\blightly played\b|\blp\b/, "lp"],
  [/\bmoderately played\b|\bmp\b/, "mp"],
  [/\bheavily played\b|\bhp\b/, "hp"],
  [/\bdamaged\b|\bdmg\b/, "dmg"],
  [/\bunopened\b|\bsealed\b/, "sealed"],
];

/** "NM" and "Near Mint Foil" are the same wear. Finish is compared on its own. */
export function wearGradeV1(condition: string | undefined): string {
  const text = norm(condition);
  if (!text) return "";
  return WEAR_GRADES.find(([pattern]) => pattern.test(text))?.[1] ?? text;
}

function norm(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/**
 * "210" and "210p" are one promo when the product id already matched.
 * TCGplayer stores the pack number; Scryfall adds p. A trailing s, z, or a
 * different number stays a different printing.
 */
export function collectorNumbersSameProduct(left: string, right: string): boolean {
  const a = norm(left).replace(/^#/, "");
  const b = norm(right).replace(/^#/, "");
  if (!a || !b || a === b) return true;
  const bare = (value: string) => value.replace(/^0+(?=\d)/, "");
  const aBare = bare(a);
  const bBare = bare(b);
  if (!/^\d+p?$/.test(aBare) || !/^\d+p?$/.test(bBare)) return false;
  return aBare.replace(/p$/, "") === bBare.replace(/p$/, "");
}

export function finishEvidence(key: string, label?: string): { finish: "nonfoil" | "foil" | "unknown"; treatment: string } {
  const withoutLanguage = key.replace(LANGUAGE_SUFFIX, "");
  const ending = withoutLanguage.split("-").pop() ?? "";
  const namedEnding = NAMED_TREATMENTS.find((name) => ending === name);
  if (namedEnding) return { finish: "foil", treatment: namedEnding };
  const text = norm(label);
  const namedText = NAMED_TREATMENTS.find((name) => text.includes(name));
  if (ending === "f") {
    if (namedText) return { finish: "foil", treatment: namedText };
    if (/\bfoil\b/.test(text)) return { finish: "foil", treatment: "none" };
    return { finish: "foil", treatment: "ambiguous" };
  }
  if (PLAIN_ENDINGS.has(ending)) return { finish: "nonfoil", treatment: "none" };
  return { finish: "unknown", treatment: "ambiguous" };
}

function rowEvidence(row: StockRow) {
  const parsed = finishEvidence(row.cardLinkKey ?? "", row.displayName);
  return {
    finish: row.finish ?? parsed.finish,
    treatment: row.treatment ?? parsed.treatment,
    provider: norm(row.providerProductId) || (row.cardLinkKey ?? "").split("-")[0],
    setCode: norm(row.setCode),
    collector: norm(row.collectorNumber),
  };
}

/**
 * Whether a newly ingested card can join an existing row.
 * A missing canonical id is not identity. The row must agree on provider,
 * printing, finish, and treatment. Specialty foil that is only stored as -f
 * stays with staff unless the row's own name already names that treatment.
 * This function does not write inventory.
 */
export function decideNewInventoryMatch(input: NewStockEvidence): NewStockDecision {
  const key = input.cardLinkKey.trim();
  if (!key) return { action: "create", reason: "No barcode yet, so this starts a new row." };
  // A sold row still owns this barcode. Another copy restocks it instead of
  // starting a second sticker that the claim would reject.
  const candidates = input.rows.filter(
    (row) =>
      row.storeId === input.storeId &&
      row.cardLinkKey === key &&
      row.status !== "withdrawn" &&
      // A zero row that was never sold is a leftover. A new copy starts its own row
      // instead of disappearing onto that empty line. A sold row still restocks.
      !(row.status !== "sold" && row.quantity === 0),
  );
  if (candidates.length > 1) {
    return {
      action: "staff",
      reason: "This barcode already belongs to more than one inventory row. New stock waits for staff instead of joining one of them.",
      candidateIds: candidates.map((row) => row.id),
    };
  }
  if (candidates.length === 0) {
    return { action: "create", reason: "No existing row uses this barcode." };
  }
  const existing = candidates[0]!;
  const held = rowEvidence(existing);
  const incomingParsed = finishEvidence(key, input.displayName);
  const incoming = {
    finish: input.finish ?? incomingParsed.finish,
    treatment: input.treatment ?? incomingParsed.treatment,
    provider: norm(input.providerProductId) || key.split("-")[0],
    setCode: norm(input.setCode),
    collector: norm(input.collectorNumber),
  };
  if (
    input.canonicalVariantId &&
    existing.canonicalVariantId &&
    input.canonicalVariantId !== existing.canonicalVariantId
  ) {
    return {
      action: "staff",
      reason: "The barcode already belongs to a different collectible variant.",
      candidateIds: [existing.id],
    };
  }
  if (input.condition && existing.condition && wearGradeV1(input.condition) !== wearGradeV1(existing.condition)) {
    return {
      action: "staff",
      reason: "The barcode matches a row in a different condition.",
      candidateIds: [existing.id],
    };
  }
  if (
    input.languageConfirmed &&
    existing.languageConfirmed &&
    input.language &&
    existing.language &&
    norm(input.language) !== norm(existing.language)
  ) {
    return {
      action: "staff",
      reason: "The barcode matches a row in a different confirmed language.",
      candidateIds: [existing.id],
    };
  }
  if (input.serial && existing.serial && norm(input.serial) !== norm(existing.serial)) {
    return {
      action: "staff",
      reason: "Serialized copies stay on their own records.",
      candidateIds: [existing.id],
    };
  }
  if (!incoming.provider || !held.provider || incoming.provider !== held.provider) {
    return {
      action: "staff",
      reason: "The provider product id does not confirm this is the same printing.",
      candidateIds: [existing.id],
    };
  }
  if (held.treatment === "ambiguous" || incoming.treatment === "ambiguous" || held.finish === "unknown" || incoming.finish === "unknown") {
    return {
      action: "staff",
      reason: "The finish evidence is not enough to add this copy to the existing row.",
      candidateIds: [existing.id],
    };
  }
  if (held.finish !== incoming.finish || held.treatment !== incoming.treatment) {
    return {
      action: "staff",
      reason: "The existing row is a different physical finish.",
      candidateIds: [existing.id],
    };
  }
  if (held.collector && incoming.collector && !collectorNumbersSameProduct(held.collector, incoming.collector)) {
    return {
      action: "staff",
      reason: "The collector numbers do not agree.",
      candidateIds: [existing.id],
    };
  }
  const setCode = (value: string) => /^[a-z0-9]{2,6}$/.test(value);
  if (setCode(held.setCode) && setCode(incoming.setCode) && held.setCode !== incoming.setCode) {
    return {
      action: "staff",
      reason: "The set codes do not agree.",
      candidateIds: [existing.id],
    };
  }
  if (incoming.treatment !== "none" && held.treatment !== incoming.treatment) {
    return {
      action: "staff",
      reason: "A specialty finish needs a row that already names that treatment.",
      candidateIds: [existing.id],
    };
  }
  return {
    action: "increase",
    inventoryId: existing.id,
    reason: "Provider, printing, finish, and treatment agree with the existing row.",
  };
}

export function stockRowFromInventory(row: InventoryItem): StockRow {
  const parsed = finishEvidence(row.cardLinkKey ?? "", `${row.displayName ?? ""} ${row.productName ?? ""} ${row.tcgplayerCondition ?? ""}`);
  return {
    id: row.id,
    storeId: row.storeId,
    cardLinkKey: row.cardLinkKey,
    canonicalVariantId: row.canonicalVariantId,
    condition: row.condition ?? row.tcgplayerCondition,
    status: row.status,
    providerProductId: row.tcgplayerProductId,
    setCode: row.setName,
    collectorNumber: row.cardNumber,
    displayName: `${row.displayName ?? ""} ${row.productName ?? ""} ${row.tcgplayerCondition ?? ""}`,
    finish: parsed.finish,
    treatment: parsed.treatment,
    quantity: inventoryEffectiveQuantity(row),
  };
}
