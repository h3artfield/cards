import { catalogExportQuantity } from "../shopify/inventory-listing";
import { inferInventoryFinish, inventoryFinishBadgeLabel } from "./inventory-finish-v1";
import { shelfLocationV1 } from "./shelf-location";
import { inventoryEffectiveQuantity, inventoryInStoreQuantity, inventoryOnlineQuantity } from "./status";
import type { ConditionEstimate, InventoryChangeLogEntry, InventoryItem } from "../types";

const NAME_SPLIT = " — ";

export const SHELF_CONDITIONS: ReadonlyArray<{
  label: string;
  condition: ConditionEstimate;
}> = [
  { label: "Near Mint", condition: "NM" },
  { label: "Lightly Played", condition: "LP" },
  { label: "Moderately Played", condition: "MP" },
  { label: "Heavily Played", condition: "HP" },
  { label: "Damaged", condition: "DMG" },
];

export const SHELF_FINISHES = ["nonfoil", "foil", "etched"] as const;
export type ShelfFinish = (typeof SHELF_FINISHES)[number];

export const SHELF_FINISH_LABELS: Record<ShelfFinish, string> = {
  nonfoil: "Non-foil",
  foil: "Foil",
  etched: "Etched",
};

export type ShelfRowEdit = {
  displayName?: string;
  listPrice?: number;
  /** Overnight refresh will not replace the shelf price while this is true. */
  priceLocked?: boolean;
  quantity?: number;
  /** Copies that can be bought online. On a split row this can add copies; the in-store count stays. */
  onlineQuantity?: number;
  /** Copies in the shop. On a row that was never split, this moves copies off online and the total stays. */
  inStoreQuantity?: number;
  condition?: string;
  finish?: ShelfFinish;
  shelfLocation?: string;
  staffNote?: string;
};

/** The name shoppers see, without the set suffix stored on older rows. */
export function shelfCustomerName(item: Pick<InventoryItem, "displayName" | "productName">): string {
  const product = item.productName?.trim();
  if (product) return product;
  return item.displayName.split(NAME_SPLIT)[0]?.trim() || item.displayName.trim();
}

export function shelfConditionLabel(
  item: Pick<InventoryItem, "tcgplayerCondition" | "condition">,
): string {
  if (item.tcgplayerCondition?.trim()) return item.tcgplayerCondition.trim();
  const estimate = SHELF_CONDITIONS.find((row) => row.condition === item.condition);
  return estimate?.label ?? "";
}

const CHANGE_FIELD_LABEL: Record<InventoryChangeLogEntry["field"], string> = {
  location: "Location",
  condition: "Condition",
  finish: "Finish",
  online: "Online copies",
  quantity: "Qty",
  price: "Price",
  lock: "Price lock",
  name: "Name",
  note: "Note",
  moved: "Moved",
};

export function describeShelfChange(c: InventoryChangeLogEntry): string {
  if (c.field === "note") return c.to ? `Note: "${c.to}"` : "Note cleared";
  if (c.field === "moved") return c.to;
  return `${CHANGE_FIELD_LABEL[c.field]}: ${c.from || "—"} → ${c.to || "—"}`;
}

/** "Near Mint Foil" → "NM Foil"; unknown wording is left as is. */
export function shelfConditionShort(label: string): string {
  let out = label;
  for (const row of SHELF_CONDITIONS) {
    out = out.replace(new RegExp(`\\b${row.label}\\b`, "i"), row.condition);
  }
  return out;
}

const CONDITION_LANGUAGE =
  /\s+-\s+(Japanese|Chinese|Korean|German|French|Italian|Spanish|Portuguese|Russian)\s*$/i;
const FINISH_PHRASE =
  /\b(reverse\s+holo(?:foil)?|holofoil|surge\s+foil|galaxy\s+foil|textured\s+foil|rainbow\s+foil|cold\s+foil|gold\s+foil|foil[\s-]?etched|etched[\s-]?foil|etched(?:\s+foil)?|(?:traditional\s+)?foil)\b/i;

function splitShelfCondition(raw: string): { grade: string; finishWords: string; lang: string } {
  const trimmed = raw.replace(/\s+/g, " ").trim();
  const langMatch = trimmed.match(CONDITION_LANGUAGE);
  const lang = langMatch?.[0] ?? "";
  const body = lang ? trimmed.slice(0, trimmed.length - lang.length) : trimmed;
  const finishMatch = body.match(FINISH_PHRASE);
  const finishWords = finishMatch?.[1]?.replace(/\s+/g, " ").trim() ?? "";
  const gradeBody = body
    .replace(/\bnon[\s-]?foil\b/gi, " ")
    .replace(FINISH_PHRASE, " ")
    .replace(/\s+/g, " ")
    .trim();
  const known = SHELF_CONDITIONS.find(
    (row) => row.label.toLowerCase() === gradeBody.toLowerCase() || row.condition.toLowerCase() === gradeBody.toLowerCase(),
  );
  return { grade: known?.label || gradeBody, finishWords, lang };
}

/** The wear grade on its own, so "Near Mint Foil" reads as Near Mint. */
export function shelfConditionGrade(item: Pick<InventoryItem, "tcgplayerCondition" | "condition">): string {
  return splitShelfCondition(shelfConditionLabel(item)).grade;
}

export function shelfFinishLabel(item: Pick<InventoryItem, "productName" | "displayName" | "rarity" | "tcgplayerCondition" | "condition">): string {
  return inventoryFinishBadgeLabel(inferInventoryFinish(item)) ?? "Non-foil";
}

function finishWordsFor(finish: ShelfFinish): string {
  if (finish === "foil") return "Foil";
  if (finish === "etched") return "Etched Foil";
  return "";
}

function conditionText(grade: string, finishWords: string, lang: string): string {
  return [grade, finishWords].filter(Boolean).join(" ") + lang;
}

function conditionFields(text: string): Pick<InventoryItem, "tcgplayerCondition" | "condition"> {
  const trimmed = text.replace(/\s+/g, " ").trim();
  const known = SHELF_CONDITIONS.find((row) => row.label === splitShelfCondition(trimmed).grade);
  if (!known) return { tcgplayerCondition: trimmed };
  return { tcgplayerCondition: trimmed, condition: known.condition };
}

function withCustomerName(item: InventoryItem, name: string): InventoryItem {
  const next = name.replace(/\s+/g, " ").trim();
  const suffix = item.displayName.split(NAME_SPLIT).slice(1).join(NAME_SPLIT).trim();
  return {
    ...item,
    displayName: suffix ? `${next}${NAME_SPLIT}${suffix}` : next,
    productName: next,
  };
}

function withSellableQuantity(item: InventoryItem, quantity: number): InventoryItem {
  const reserved = Math.max(0, item.quantityReserved ?? 0);
  const committed = Math.max(0, item.quantityCommitted ?? 0);
  const damaged = Math.max(0, item.quantityDamaged ?? 0);
  const holds =
    item.quantityReserved != null ||
    item.quantityCommitted != null ||
    item.quantityDamaged != null;
  const onHand = holds ? quantity + reserved + committed + damaged : quantity;
  return {
    ...item,
    quantity: onHand,
    quantityOnHand: onHand,
    quantityAvailable: quantity,
  };
}

function withOnlineSplit(item: InventoryItem, online: number, total: number): InventoryItem {
  return { ...item, quantityOnline: online, quantityInStore: Math.max(0, total - online) };
}

/** Remember the quantity we are about to tell Shopify, so its echo is not recorded as a sale. */
export function noteStaffShopifyQuantity(item: InventoryItem, now: string): InventoryItem {
  if (!item.shopifyListing?.productId) return item;
  return {
    ...item,
    shopifyListing: {
      ...item.shopifyListing,
      staffReportedQuantity: catalogExportQuantity(item),
      staffReportedAt: now,
    },
  };
}

/** Apply one spreadsheet edit. Set, collector number, and catalog links stay as they are. */
export function applyShelfRowEdit(
  item: InventoryItem,
  edit: ShelfRowEdit,
  now: string = new Date().toISOString(),
  by?: string,
): { ok: true; item: InventoryItem } | { ok: false; error: string } {
  let next = item;

  if (edit.displayName != null) {
    const name = edit.displayName.replace(/\s+/g, " ").trim();
    if (!name) return { ok: false, error: "Name is required" };
    if (name.length > 180) return { ok: false, error: "Name is too long" };
    next = withCustomerName(next, name);
  }

  if (edit.listPrice != null) {
    if (!Number.isFinite(edit.listPrice) || edit.listPrice < 0) {
      return { ok: false, error: "Price must be zero or more" };
    }
    next = { ...next, listPrice: Math.round(edit.listPrice * 100) / 100 };
  }

  if (edit.priceLocked != null) {
    next = { ...next, priceLocked: edit.priceLocked };
  }

  if (edit.quantity != null) {
    if (!Number.isInteger(edit.quantity) || edit.quantity < 0 || edit.quantity > 9999) {
      return { ok: false, error: "Quantity must be a whole number from 0 to 9999" };
    }
    const tracked = next.quantityOnline != null || next.quantityInStore != null;
    const online = inventoryOnlineQuantity(next);
    next = withSellableQuantity(next, edit.quantity);
    if (tracked) next = withOnlineSplit(next, Math.min(online, edit.quantity), edit.quantity);
  }

  if (edit.inStoreQuantity != null) {
    const inStore = edit.inStoreQuantity;
    if (!Number.isInteger(inStore) || inStore < 0 || inStore > 9999) {
      return { ok: false, error: "In-store quantity must be a whole number from 0 to 9999" };
    }
    const split = next.quantityOnline != null || next.quantityInStore != null;
    if (!split) {
      const total = inventoryEffectiveQuantity(next);
      if (inStore > total) {
        return { ok: false, error: `Only ${total} ${total === 1 ? "copy" : "copies"}. Raise Online to add more.` };
      }
      next = withOnlineSplit(next, total - inStore, total);
    } else {
      const online = inventoryOnlineQuantity(next);
      const total = inStore + online;
      next = withSellableQuantity(next, total);
      next = withOnlineSplit(next, online, total);
    }
  }

  if (edit.onlineQuantity != null) {
    const online = edit.onlineQuantity;
    if (!Number.isInteger(online) || online < 0 || online > 9999) {
      return { ok: false, error: "Online quantity must be a whole number from 0 to 9999" };
    }
    const split = next.quantityOnline != null || next.quantityInStore != null;
    if (!split) {
      next = withSellableQuantity(next, online);
    } else {
      const inStore = inventoryInStoreQuantity(next);
      const total = inStore + online;
      next = withSellableQuantity(next, total);
      next = withOnlineSplit(next, online, total);
    }
  }

  if (edit.condition != null || edit.finish != null) {
    const current = splitShelfCondition(shelfConditionLabel(next));
    let grade = current.grade;
    let finishWords = current.finishWords;
    let lang = current.lang;
    if (edit.condition != null) {
      const label = edit.condition.replace(/\s+/g, " ").trim();
      if (!label) return { ok: false, error: "Condition is required" };
      const submitted = splitShelfCondition(label);
      grade = submitted.grade || label;
      if (!edit.finish && submitted.finishWords) finishWords = submitted.finishWords;
      if (submitted.lang) lang = submitted.lang;
    }
    if (edit.finish != null) {
      if (!SHELF_FINISHES.includes(edit.finish)) return { ok: false, error: "Pick a finish" };
      finishWords = finishWordsFor(edit.finish);
    }
    if (!grade) return { ok: false, error: "Condition is required" };
    next = { ...next, ...conditionFields(conditionText(grade, finishWords, lang)) };
  }

  if (edit.shelfLocation != null) {
    const location = edit.shelfLocation.replace(/\s+/g, " ").trim();
    if (!location) return { ok: false, error: "Pick a location" };
    if (location.length > 60) return { ok: false, error: "Location is too long" };
    next = withManualLocation(next, location);
  }

  if (edit.staffNote != null) {
    const note = edit.staffNote.replace(/\s+/g, " ").trim();
    if (note.length > 500) return { ok: false, error: "Note is too long (500 characters max)" };
    next = { ...next, staffNote: note };
  }

  return { ok: true, item: withChangeLog(item, next, now, by) };
}

/**
 * A hand move wins over the price rules: the rules' current answer is marked
 * as kept so the nightly refresh doesn't suggest moving it straight back.
 */
function withManualLocation(item: InventoryItem, location: string): InventoryItem {
  const ruled = shelfLocationV1({
    productLine: item.productLine ?? "",
    market: item.tcgMarketPrice ?? item.listPrice ?? null,
    colors: item.catalogColors,
    colorIdentity: item.catalogColorIdentity,
    typeLine: item.catalogTypeLine,
  });
  return {
    ...item,
    shelfLocation: location,
    keptLocationFor: ruled && ruled !== location ? ruled : "",
    suggestedLocation: "",
    suggestedLocationAt: "",
  };
}

const MAX_CHANGE_LOG = 30;

function withChangeLog(before: InventoryItem, after: InventoryItem, now: string, by?: string): InventoryItem {
  const changes: InventoryChangeLogEntry[] = [];
  const who = by?.trim();
  const add = (field: InventoryChangeLogEntry["field"], from: string, to: string) => {
    if (from !== to) changes.push({ at: now, field, from, to, ...(who ? { by: who } : {}) });
  };
  add("location", before.shelfLocation?.trim() ?? "", after.shelfLocation?.trim() ?? "");
  add("condition", shelfConditionGrade(before), shelfConditionGrade(after));
  add("finish", shelfFinishLabel(before), shelfFinishLabel(after));
  add("online", String(inventoryOnlineQuantity(before)), String(inventoryOnlineQuantity(after)));
  add("quantity", String(inventoryEffectiveQuantity(before)), String(inventoryEffectiveQuantity(after)));
  add("price", before.listPrice?.toFixed(2) ?? "", after.listPrice?.toFixed(2) ?? "");
  add("lock", before.priceLocked ? "Locked" : "", after.priceLocked ? "Locked" : "");
  add("name", shelfCustomerName(before), shelfCustomerName(after));
  add("note", before.staffNote ?? "", after.staffNote ?? "");
  if (!changes.length) return after;
  return { ...after, changeLog: [...(before.changeLog ?? []), ...changes].slice(-MAX_CHANGE_LOG) };
}

/** Adds entries to a row's history, keeping the newest. `by` fills in any entry that doesn't name someone. */
export function withChangeEntries(
  item: InventoryItem,
  entries: InventoryChangeLogEntry[],
  by?: string,
): InventoryItem {
  if (!entries.length) return item;
  const who = by?.trim();
  const stamped = who ? entries.map((entry) => (entry.by?.trim() ? entry : { ...entry, by: who })) : entries;
  return { ...item, changeLog: [...(item.changeLog ?? []), ...stamped].slice(-MAX_CHANGE_LOG) };
}
