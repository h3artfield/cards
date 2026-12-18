import { inferInventoryFinish, inventoryFinishBadgeLabel } from "../inventory/inventory-finish-v1";
import { shelfConditionLabel, shelfCustomerName } from "../inventory/shelf-row-edit";
import { inventoryEffectiveQuantity, isInventoryAvailable } from "../inventory/status";
import type { WizardsSignal } from "../magic-news/types";
import type { InventoryItem } from "../types";

export const PRICE_NEWS_PATH = "/admin/pricing/news-review";

export function printingReviewHref(itemId: string) {
  return PRICE_NEWS_PATH + "?" + new URLSearchParams({ reviewItem: itemId });
}

export function validPrintingId(id: string) {
  return id.trim().length > 0 && !/[\/\u0000-\u001f]/.test(id) && id !== "." && id !== "..";
}

function nameKey(name: string) {
  return name.normalize("NFKC").replace(/[’‘]/g, "'").toLowerCase().trim()
    .replace(/\s*\/\/\s*/g, " // ").replace(/\s+/g, " ");
}

function printing(item: InventoryItem) {
  return {
    itemId: item.id,
    displayName: shelfCustomerName(item),
    set: item.setName || item.catalogSetCode || "",
    number: item.cardNumber || "",
    condition: shelfConditionLabel(item),
    finish: inventoryFinishBadgeLabel(inferInventoryFinish(item)) || "Non-foil",
    quantity: inventoryEffectiveQuantity(item),
    location: item.shelfLocation || "",
    listPrice: item.listPrice ?? null,
    locked: Boolean(item.priceLocked),
    marketPrice: item.tcgMarketPrice ?? item.marketPrice ?? null,
    marketPriceAt: item.marketPriceAt ?? null,
  };
}

export type Printing = ReturnType<typeof printing>;
export type PriceNewsEntry = { signal: WizardsSignal; rows: Printing[] };
export type PriceNewsReview = {
  storeId: string;
  entries: PriceNewsEntry[];
  matchedPrintings: number;
  availableCopies: number;
};

export function officialPriceSignals(signals: WizardsSignal[]) {
  const seen = new Set<string>();
  return signals.filter((signal) => {
    if (!signal.id || seen.has(signal.id)) return false;
    try {
      const url = new URL(signal.sourceUrl);
      if (url.origin !== "https://magic.wizards.com" || url.username || url.password ||
          !url.pathname.startsWith("/en/news/")) return false;
    } catch {
      return false;
    }
    seen.add(signal.id);
    return true;
  }).sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
}

/** Oracle identity wins. Only fall back to an exact Magic name when one side lacks an ID. */
export function matchPriceNews(storeId: string, signals: WizardsSignal[], inventory: InventoryItem[]): PriceNewsReview {
  const entries: PriceNewsEntry[] = officialPriceSignals(signals).map((signal) => ({ signal, rows: [] }));
  const byId = new Map<string, PriceNewsEntry[]>();
  const byName = new Map<string, PriceNewsEntry[]>();
  function add(index: Map<string, PriceNewsEntry[]>, key: string, entry: PriceNewsEntry) {
    if (!key) return;
    const matches = index.get(key) ?? [];
    matches.push(entry);
    index.set(key, matches);
  }
  for (const entry of entries) {
    add(byId, entry.signal.oracleId, entry);
    const name = nameKey(entry.signal.cardName);
    add(byName, name, entry);
    if (name.includes(" // ")) add(byName, name.split(" // ")[0], entry);
  }
  const matched = new Set<string>();
  let availableCopies = 0;
  for (const item of inventory) {
    if (!storeId || item.storeId !== storeId || !validPrintingId(item.id) || matched.has(item.id) ||
        (item.category && item.category !== "magic") || !isInventoryAvailable(item)) continue;
    const oracleId = item.catalogOracleId?.trim();
    const candidates = new Set(oracleId ? byId.get(oracleId) : []);
    if (item.category === "magic" || /^magic\b/i.test(item.productLine ?? "") || oracleId) {
      const name = nameKey(shelfCustomerName(item)).replace(/\s+\((?:foil|borderless|extended art|showcase|etched foil)\)$/i, "");
      for (const entry of byName.get(name) ?? []) {
        if (!oracleId || !entry.signal.oracleId) candidates.add(entry);
      }
    }
    if (!candidates.size) continue;
    const row = printing(item);
    if (!Number.isFinite(row.quantity) || row.quantity <= 0) continue;
    matched.add(item.id);
    availableCopies += row.quantity;
    for (const entry of candidates) entry.rows.push(row);
  }
  return { storeId, entries, matchedPrintings: matched.size, availableCopies };
}
