import type { InventoryItem } from "../types";

export function isTcgplayerImportItem(item: InventoryItem): boolean {
  return item.source === "tcgplayer_import" || Boolean(item.tcgplayerListingKey);
}

export function isShopifyImportItem(item: InventoryItem): boolean {
  return item.source === "shopify_import" || Boolean(item.shopifyVariantKey);
}

export function isManualInventoryItem(item: InventoryItem): boolean {
  return item.source === "manual";
}

/**
 * Quantity-tracked catalog stock, as opposed to a legacy one-off buyback
 * single. This gates the deck builder, storefront browsing, image and price
 * backfills, and Shopify export, so clerk-entered rows belong here too.
 */
export function isCatalogImportItem(item: InventoryItem): boolean {
  return (
    isTcgplayerImportItem(item) ||
    isShopifyImportItem(item) ||
    isManualInventoryItem(item)
  );
}

export function isBuybackInventoryItem(item: InventoryItem): boolean {
  return !isCatalogImportItem(item);
}

/**
 * Compute sellable units from component fields.
 * Application holds (quantityReserved, quantityCommitted, quantityDamaged) reduce availability.
 * tcgplayerReportedReserve is NOT subtracted — it is a TCGplayer CSV reporting field only.
 */
export function computeQuantityAvailable(item: InventoryItem): number {
  const onHand = Math.max(0, item.quantityOnHand ?? item.quantity ?? 0);
  const reserved = Math.max(0, item.quantityReserved ?? 0);
  const committed = Math.max(0, item.quantityCommitted ?? 0);
  const damaged = Math.max(0, item.quantityDamaged ?? 0);
  return Math.max(0, onHand - reserved - committed - damaged);
}

/** Sellable units — derives from components when holds exist, else explicit quantityAvailable. */
export function inventoryQuantityAvailable(item: InventoryItem): number {
  if (
    item.quantityReserved != null ||
    item.quantityCommitted != null ||
    item.quantityDamaged != null
  ) {
    return computeQuantityAvailable(item);
  }
  if (item.quantityAvailable != null) {
    return Math.max(0, item.quantityAvailable);
  }
  return Math.max(0, item.quantityOnHand ?? item.quantity ?? 0);
}

/** Effective units available (buyback singles = 1). */
export function inventoryEffectiveQuantity(item: InventoryItem): number {
  if (inventoryEffectiveStatus(item) === "sold") return 0;
  if (isCatalogImportItem(item)) {
    return inventoryQuantityAvailable(item);
  }
  return 1;
}

/**
 * Both columns set higher than the copies on hand means the same copies are
 * on the shelf and for sale online. A real split always adds up to the total.
 */
function sharedShelfAndOnline(
  item: InventoryItem,
  total: number,
): { inStore: number; online: number } | null {
  if (item.quantityInStore == null || item.quantityOnline == null) return null;
  const inStore = Math.max(0, Math.trunc(item.quantityInStore));
  const online = Math.max(0, Math.trunc(item.quantityOnline));
  if (inStore + online <= total) return null;
  return { inStore: Math.min(total, inStore), online: Math.min(total, online) };
}

/**
 * Units customers can buy online. Every unit can be bought in the shop; rows
 * without an in-store/online split are treated as fully online.
 */
export function inventoryOnlineQuantity(item: InventoryItem): number {
  const total = inventoryEffectiveQuantity(item);
  const shared = sharedShelfAndOnline(item, total);
  if (shared) return shared.online;
  if (item.quantityOnline != null) {
    return Math.min(total, Math.max(0, Math.trunc(item.quantityOnline)));
  }
  if (item.quantityInStore != null) {
    return Math.max(0, total - Math.trunc(item.quantityInStore));
  }
  return total;
}

/** Copies that stay in the shop. A row that was never split is all online, so this is 0. */
export function inventoryInStoreQuantity(item: InventoryItem): number {
  const total = inventoryEffectiveQuantity(item);
  const shared = sharedShelfAndOnline(item, total);
  if (shared) return shared.inStore;
  if (item.quantityInStore == null && item.quantityOnline == null) return 0;
  return Math.max(0, total - inventoryOnlineQuantity(item));
}

/**
 * The stored in-store / online split, never adding up to more than the copies
 * left: a sale lowers the total without saying which side it came from, so the
 * stored figures can run ahead of it. The online count is kept as far as the
 * total allows and in-store gets the rest. Null when the row has no split.
 */
export function inventoryChannelSplit(item: InventoryItem): { inStore: number; online: number } | null {
  if (item.quantityInStore == null && item.quantityOnline == null) return null;
  const total = inventoryEffectiveQuantity(item);
  const shared = sharedShelfAndOnline(item, total);
  if (shared) return shared;
  const online = inventoryOnlineQuantity(item);
  const inStore = Math.min(total - online, Math.max(0, Math.trunc(item.quantityInStore ?? total)));
  return { inStore, online };
}

export type InventoryChannelFilter = "all" | "online" | "instore";

export function parseInventoryChannelFilter(raw: string | null | undefined): InventoryChannelFilter {
  return raw === "online" || raw === "instore" ? raw : "all";
}

/** `online`: can be bought online too. `instore`: in-store purchase only. */
export function inventoryItemMatchesChannelFilter(
  item: InventoryItem,
  channel: InventoryChannelFilter | undefined,
): boolean {
  if (!channel || channel === "all") return true;
  const online = inventoryOnlineQuantity(item) > 0;
  return channel === "online" ? online : !online;
}

/** Effective inventory status — legacy records without status are on hand. */
export function inventoryEffectiveStatus(item: InventoryItem) {
  return item.status ?? "on_hand";
}

export function isInventorySold(item: InventoryItem): boolean {
  return inventoryEffectiveStatus(item) === "sold";
}

export function isInventoryAvailable(item: InventoryItem): boolean {
  if (isInventorySold(item)) return false;
  const status = inventoryEffectiveStatus(item);
  if (status === "withdrawn") return false;
  if (isCatalogImportItem(item)) {
    return inventoryEffectiveQuantity(item) > 0;
  }
  return status === "on_hand" || status === "listed";
}

export function isInventoryListed(item: InventoryItem): boolean {
  return inventoryEffectiveStatus(item) === "listed" || Boolean(item.shopifyListing);
}
