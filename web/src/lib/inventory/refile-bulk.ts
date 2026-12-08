import type { ScryfallBulkIndex } from "../deck-builder/scryfall-bulk-index";
import type { InventoryChangeLogEntry, InventoryItem } from "../types";
import { catalogCardForLocationV1 } from "./combined-list";
import { shelfLocationV1 } from "./shelf-location";
import { shelfPriceFromMarketV1 } from "./shelf-price";
import { withChangeEntries } from "./shelf-row-edit";

export function isBulkShelfV1(location: string | null | undefined): boolean {
  return /^bulk$/i.test(location?.trim() ?? "");
}

/** The market price the shelf rules file by, or the selling price when no market price was stored. */
export function marketForShelfV1(item: InventoryItem): number | null {
  const market = item.tcgMarketPrice ?? item.marketPrice ?? item.listPrice ?? null;
  return market != null && Number.isFinite(market) && market > 0 ? market : null;
}

/** Where this card belongs now that nothing is filed as Bulk. */
export function ruledShelfForItemV1(item: InventoryItem, catalog: ScryfallBulkIndex | null): string | null {
  const card = catalogCardForLocationV1(
    catalog,
    item.tcgplayerProductId ?? "",
    item.productName ?? item.displayName,
    item.setName ?? "",
  );
  return shelfLocationV1({
    productLine: item.productLine ?? "",
    market: marketForShelfV1(item),
    colors: card ? card.colors : item.catalogColors,
    colorIdentity: card ? card.colorIdentity : item.catalogColorIdentity,
    typeLine: card?.typeLine ?? item.catalogTypeLine,
  });
}

export type RefileBulkPlan = {
  item: InventoryItem;
  placed: boolean;
  /** Why a card stayed in Bulk. */
  reason?: "no price" | "unplaced";
};

/**
 * A Bulk row's new binder (or cabinet, once its price is $6 or more) and the
 * snapped selling price. A card the rules cannot place keeps its Bulk location.
 */
export function planRefileBulkV1(item: InventoryItem, ruled: string | null, now: string, by?: string): RefileBulkPlan {
  const price = shelfPriceFromMarketV1(marketForShelfV1(item));
  const entries: InventoryChangeLogEntry[] = [];
  let next: InventoryItem = item;
  if (price != null && Math.abs((item.listPrice ?? -1) - price) >= 0.005) {
    entries.push({ at: now, field: "price", from: item.listPrice?.toFixed(2) ?? "", to: price.toFixed(2), ...(by ? { by } : {}) });
    next = { ...next, listPrice: price };
  }
  if (!ruled || isBulkShelfV1(ruled)) {
    return {
      item: entries.length ? withChangeEntries(next, entries) : next,
      placed: false,
      reason: marketForShelfV1(item) == null ? "no price" : "unplaced",
    };
  }
  entries.push({ at: now, field: "location", from: item.shelfLocation?.trim() ?? "", to: ruled, ...(by ? { by } : {}) });
  next = {
    ...next,
    shelfLocation: ruled,
    suggestedLocation: "",
    suggestedLocationAt: "",
    keptLocationFor: "",
  };
  return { item: withChangeEntries(next, entries), placed: true };
}
