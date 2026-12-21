import type { InventoryItem, ScannedCard } from "../types";
import { dataStore } from "../storage/data-store";
import { parseShopifySku } from "./product-builder";
import { withSaleLog } from "../inventory/sale-log";
import {
  claimStockDropForOrder,
  createSaleRecordStore,
  findStockDropForOrder,
  recordSale,
  saleRecordId,
  type SaleRecord,
} from "../inventory/sale-records";
import { isRealOrder, STOCK_DROP_RACE_MS } from "../inventory/duplicate-stock-drops";
import { inventoryChannelSplit } from "../inventory/status";
import {
  inventoryEffectiveQuantity,
  inventoryEffectiveStatus,
  isCatalogImportItem,
  isInventorySold,
} from "./inventory-status";
import type { ShopifyCardExport } from "./types";

export type ShopifyOrderLineItem = {
  id: number | string;
  sku?: string | null;
  variant_id?: number | string | null;
  price?: string | number | null;
  quantity?: number | null;
};

export type ShopifyOrderWebhookPayload = {
  id: number | string;
  name?: string;
  /** "web" for the online shop, "pos" for Shopify's point of sale. */
  source_name?: string | null;
  line_items?: ShopifyOrderLineItem[];
  financial_status?: string;
  cancelled_at?: string | null;
};

export type SoldDetectionResult = {
  inventoryItemId: string;
  cardId: string;
  soldPrice: number;
  alreadySold: boolean;
  /** Units this webhook consumed. */
  quantitySold?: number;
  /** Units still on the row — 0 means the row is now sold out. */
  remainingQuantity?: number;
  /** A sold-out row came back because Shopify's count rose above zero. */
  restocked?: boolean;
};

const MAX_TRACKED_SALE_REFS = 50;

/** Stable key for one Shopify sale against one inventory row. */
export function shopifySaleRef(
  orderId: string | undefined,
  lineItemId: string | undefined,
): string | null {
  if (!orderId) return null;
  return lineItemId ? `${orderId}:${lineItemId}` : orderId;
}

export function isSaleAlreadyApplied(
  item: InventoryItem,
  ref: string | null,
): boolean {
  if (!ref) return false;
  return Boolean(item.shopifySoldLineItemIds?.includes(ref));
}

function withSaleRef(
  item: InventoryItem,
  ref: string | null,
): string[] | undefined {
  if (!ref) return item.shopifySoldLineItemIds;
  return [...(item.shopifySoldLineItemIds ?? []), ref].slice(
    -MAX_TRACKED_SALE_REFS,
  );
}

/**
 * Imported rows hold many copies, so one sale decrements instead of closing
 * the row. Buyback singles have no quantity fields and always go to zero.
 */
export function applySaleToQuantities(
  item: InventoryItem,
  quantitySold: number,
  side: SaleSide = "online",
): { item: InventoryItem; remaining: number } {
  const sold = Math.max(1, Math.trunc(quantitySold));
  if (!isCatalogImportItem(item)) {
    return { item, remaining: 0 };
  }

  const remaining = Math.max(0, inventoryEffectiveQuantity(item) - sold);
  const decrement = (value: number | undefined): number | undefined =>
    value == null ? undefined : Math.max(0, value - sold);

  return {
    item: withSaleTakenFromSplit(item, {
      ...item,
      quantity: decrement(item.quantity),
      quantityOnHand: decrement(item.quantityOnHand),
      quantityAvailable: decrement(item.quantityAvailable),
    }, sold, side),
    remaining,
  };
}

/** Which count a sold copy comes off first: Shopify's online shop, or the counter (register, Shopify POS). */
export type SaleSide = "online" | "in_store";

export function shopifyOrderSaleSide(order: Pick<ShopifyOrderWebhookPayload, "source_name">): SaleSide {
  return order.source_name?.trim().toLowerCase() === "pos" ? "in_store" : "online";
}

/** Writes a split back to the fields the row already stores, fitted to its copies left. */
function withStoredSplit(item: InventoryItem, inStore: number, online: number): InventoryItem {
  const fitted = inventoryChannelSplit({
    ...item,
    ...(item.quantityInStore != null ? { quantityInStore: inStore } : {}),
    ...(item.quantityOnline != null ? { quantityOnline: online } : {}),
  });
  if (!fitted) return item;
  return {
    ...item,
    ...(item.quantityInStore != null ? { quantityInStore: fitted.inStore } : {}),
    ...(item.quantityOnline != null ? { quantityOnline: fitted.online } : {}),
  };
}

/** `after` with `sold` copies taken off `before`'s split: `side` first, then the other. */
function withSaleTakenFromSplit(before: InventoryItem, after: InventoryItem, sold: number, side: SaleSide): InventoryItem {
  const split = inventoryChannelSplit(before);
  if (!split) return after;
  const first = side === "online" ? split.online : split.inStore;
  const fromFirst = Math.min(first, sold);
  const fromOther = sold - fromFirst;
  const online = side === "online" ? split.online - fromFirst : Math.max(0, split.online - fromOther);
  const inStore = side === "in_store" ? split.inStore - fromFirst : Math.max(0, split.inStore - fromOther);
  return withStoredSplit(after, inStore, online);
}

function normalizeShopifyId(value: number | string | null | undefined): string {
  if (value == null) return "";
  return String(value);
}

async function loadCardForItem(
  item: InventoryItem,
  cardsById: Map<string, ScannedCard>,
): Promise<ScannedCard | null> {
  if (!item.cardId) return null;
  const cached = cardsById.get(item.cardId);
  if (cached) return cached;
  return (await dataStore.getCard(item.cardId)) ?? null;
}

function parseSoldPrice(value: string | number | null | undefined): number {
  if (value == null) return 0;
  const n = typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function cardIdPrefix(cardId: string): string {
  return cardId.replace(/-/g, "").slice(0, 6).toUpperCase();
}

function variantIdMatches(
  listingVariantId: string | undefined,
  lineVariantId: string,
): boolean {
  if (!listingVariantId || !lineVariantId) return false;
  const a = listingVariantId.replace(/\D/g, "");
  const b = lineVariantId.replace(/\D/g, "");
  return a === b && a.length > 0;
}

export function normalizeShopifyResourceId(
  value: number | string | null | undefined,
): string {
  if (value == null) return "";
  const s = String(value);
  const gidMatch = s.match(/\/(\d+)\s*$/);
  if (gidMatch) return gidMatch[1]!;
  const digits = s.replace(/\D/g, "");
  return digits || s;
}

export type ShopifyInventoryLevelPayload = {
  inventory_item_id: number | string;
  location_id?: number | string;
  available?: number | null;
  updated_at?: string;
};

/** How long a clerk's own Shopify quantity write is not treated as a sale. */
export const STAFF_QUANTITY_ECHO_MS = 90_000;

/**
 * True when Shopify is reporting the quantity a clerk just saved.
 * That echo is the edit coming back, not a customer purchase.
 */
export function staffShopifyQuantityEcho(
  item: InventoryItem,
  available: number,
  nowMs: number = Date.now(),
): boolean {
  const listing = item.shopifyListing;
  if (!listing || listing.staffReportedQuantity == null || !listing.staffReportedAt) return false;
  const reported = Math.max(0, Math.trunc(available));
  if (listing.staffReportedQuantity !== reported) return false;
  const at = Date.parse(listing.staffReportedAt);
  return Number.isFinite(at) && nowMs >= at && nowMs - at <= STAFF_QUANTITY_ECHO_MS;
}

export type CatalogShopifyQuantityPlan =
  | { action: "ignore" }
  | { action: "unchanged" }
  | {
      action: "sync";
      quantity: number;
      status: NonNullable<InventoryItem["status"]>;
      sellOut: boolean;
      restore: boolean;
    };

/**
 * Shopify's available count is every copy the register can sell. A sale that
 * leaves copies and a refund that puts a copy back both land here. Withdrawn
 * rows stay withdrawn. Buyback singles are not quantity-tracked and are ignored.
 *
 * Listings used to be told only the online count, so a shelf-only card sat at
 * 0. A report of that old online count is not a sale of the copies on the shelf.
 * Once we have told Shopify the whole row, a drop from that number is a sale.
 */
export function planCatalogQuantityFromShopify(
  item: InventoryItem,
  available: number,
  nowMs: number = Date.now(),
): CatalogShopifyQuantityPlan {
  if (!isCatalogImportItem(item)) return { action: "ignore" };
  if (inventoryEffectiveStatus(item) === "withdrawn") return { action: "ignore" };

  const reported = Math.max(0, Math.trunc(available));
  if (staffShopifyQuantityEcho(item, reported, nowMs)) return { action: "ignore" };
  const sold = isInventorySold(item);
  const split = inventoryChannelSplit(item);
  const total = sold ? 0 : inventoryEffectiveQuantity(item);
  const resume = {
    status: (sold ? (item.shopifyListing ? "listed" : "on_hand") : inventoryEffectiveStatus(item)) as NonNullable<InventoryItem["status"]>,
    sellOut: false,
    restore: sold,
  };

  if (!split) {
    // Already at this count, including already empty. Repeating it is not a sale.
    if (!sold && total === reported) return { action: "unchanged" };
    if (reported === 0) {
      if (sold) return { action: "unchanged" };
      return { action: "sync", quantity: 0, status: "sold", sellOut: true, restore: false };
    }
    return { action: "sync", quantity: reported, ...resume };
  }

  const synced = item.shopifyListing?.syncedQuantity;
  const tracksWholeRow = synced != null && synced !== split.online;
  if (!sold && reported === total) return { action: "unchanged" };

  if (!tracksWholeRow) {
    const next = Math.max(0, total - Math.max(0, split.online - reported));
    if (next === total) return { action: "unchanged" };
    if (next === 0) return { action: "sync", quantity: 0, status: "sold", sellOut: true, restore: false };
    return { action: "sync", quantity: next, status: inventoryEffectiveStatus(item), sellOut: false, restore: false };
  }

  if (reported === 0) {
    if (sold) return { action: "unchanged" };
    return { action: "sync", quantity: 0, status: "sold", sellOut: true, restore: false };
  }

  return { action: "sync", quantity: reported, ...resume };
}

async function findInventoryByShopifyInventoryItemId(
  storeId: string,
  shopifyInventoryItemId: string,
  cardsById: Map<string, ScannedCard>,
): Promise<{ item: InventoryItem; card: ScannedCard | null } | null> {
  const targetId = normalizeShopifyResourceId(shopifyInventoryItemId);
  if (!targetId) return null;

  const inventory = await dataStore.getInventory(storeId);

  for (const item of inventory) {
    const listingId = normalizeShopifyResourceId(
      item.shopifyListing?.inventoryItemId,
    );
    if (listingId && listingId === targetId) {
      const card = await loadCardForItem(item, cardsById);
      return { item, card: card ?? null };
    }
  }

  for (const item of inventory) {
    const card = await loadCardForItem(item, cardsById);
    const exportId = normalizeShopifyResourceId(card?.shopifyExport?.inventoryItemId);
    if (exportId && exportId === targetId) {
      return { item, card: card ?? null };
    }
  }

  return null;
}

async function markInventorySoldFromShopify(input: {
  storeId: string;
  item: InventoryItem;
  card: ScannedCard | null;
  soldPrice: number;
  quantitySold?: number;
  soldOrderId?: string;
  soldLineItemId?: string;
  side?: SaleSide;
  detectionSource: "orders_paid" | "inventory_levels_update";
}): Promise<SoldDetectionResult> {
  const { item, card } = input;
  const alreadySold = isInventorySold(item);

  if (alreadySold) {
    return {
      inventoryItemId: item.id,
      cardId: item.cardId ?? "",
      soldPrice: item.soldPrice ?? input.soldPrice,
      alreadySold: true,
      remainingQuantity: 0,
    };
  }

  const ref = shopifySaleRef(input.soldOrderId, input.soldLineItemId);
  if (isSaleAlreadyApplied(item, ref)) {
    return {
      inventoryItemId: item.id,
      cardId: item.cardId ?? "",
      soldPrice: input.soldPrice,
      alreadySold: true,
      remainingQuantity: inventoryEffectiveQuantity(item),
    };
  }

  const now = new Date().toISOString();
  const quantitySold = Math.max(1, Math.trunc(input.quantitySold ?? 1));
  const { item: decremented, remaining } = applySaleToQuantities(
    item,
    quantitySold,
    input.side,
  );

  const sale = {
    at: now,
    quantity: inventoryEffectiveQuantity(item) - remaining,
    unitPrice: input.soldPrice,
    channel: "shopify" as const,
  };
  const saleLog = withSaleLog(item, sale);
  const saleLinks = {
    origin: "shopify_order" as const,
    shopifyOrderId: input.soldOrderId,
    shopifyLineItemId: input.soldLineItemId,
  };

  if (remaining > 0) {
    await dataStore.saveInventoryItem({
      ...decremented,
      saleLog,
      shopifySoldLineItemIds: withSaleRef(item, ref),
      shopifyListing: decremented.shopifyListing
        ? {
            ...decremented.shopifyListing,
            syncedQuantity: remaining,
            syncedAt: now,
          }
        : undefined,
    });
    await recordSale(item, sale, saleLinks);

    await dataStore.logAdminAction({
      action: "inventory_sold_shopify",
      metadata: {
        inventoryItemId: item.id,
        orderId: input.soldOrderId,
        lineItemId: input.soldLineItemId,
        soldPrice: input.soldPrice,
        quantitySold,
        remainingQuantity: remaining,
        displayName: item.displayName,
        detectionSource: input.detectionSource,
      },
    });

    return {
      inventoryItemId: item.id,
      cardId: item.cardId ?? "",
      soldPrice: input.soldPrice,
      alreadySold: false,
      quantitySold,
      remainingQuantity: remaining,
    };
  }

  const updatedItem: InventoryItem = {
    ...decremented,
    status: "sold",
    soldAt: now,
    soldChannel: "shopify",
    soldPrice: input.soldPrice,
    soldOrderId: input.soldOrderId,
    soldLineItemId: input.soldLineItemId,
    shopifySoldLineItemIds: withSaleRef(item, ref),
    saleLog,
  };
  await dataStore.saveInventoryItem(updatedItem);
  await recordSale(item, sale, saleLinks);

  if (card) {
    const shopifyExport: ShopifyCardExport = {
      ...(card.shopifyExport ?? { status: "exported" }),
      status: card.shopifyExport?.status ?? "exported",
      soldAt: now,
      soldOrderId: input.soldOrderId,
    };
    await dataStore.saveCard({ ...card, shopifyExport });
  }

  await dataStore.logAdminAction({
    action: "inventory_sold_shopify",
    metadata: {
      inventoryItemId: item.id,
      cardId: item.cardId ?? "",
      orderId: input.soldOrderId,
      lineItemId: input.soldLineItemId,
      soldPrice: input.soldPrice,
      quantitySold,
      remainingQuantity: 0,
      displayName: item.displayName,
      detectionSource: input.detectionSource,
    },
  });

  return {
    inventoryItemId: item.id,
    cardId: item.cardId ?? "",
    soldPrice: input.soldPrice,
    alreadySold: false,
    quantitySold,
    remainingQuantity: 0,
  };
}

export async function processShopifyInventoryLevelUpdate(input: {
  storeId: string;
  payload: ShopifyInventoryLevelPayload;
  /** Ignore updates from a location other than the shelf's stocking location. */
  defaultLocationId?: string;
}): Promise<SoldDetectionResult | null> {
  const available = input.payload.available;
  if (available == null || !Number.isFinite(available)) return null;

  const eventLocation = normalizeShopifyResourceId(input.payload.location_id);
  const homeLocation = normalizeShopifyResourceId(input.defaultLocationId);
  if (eventLocation && homeLocation && eventLocation !== homeLocation) return null;

  const cardsById = new Map<string, ScannedCard>();
  const match = await findInventoryByShopifyInventoryItemId(
    input.storeId,
    String(input.payload.inventory_item_id),
    cardsById,
  );
  if (!match) return null;

  const { card } = match;
  const item = (await dataStore.getInventoryItem(match.item.id)) ?? match.item;
  // A clerk's save tells Shopify the new count, and Shopify reports it back.
  // That report is not a sale. Forget the marker once the echo has arrived.
  if (staffShopifyQuantityEcho(item, available)) {
    await dataStore.clearInventoryStaffQuantity(item.id);
    return null;
  }

  // A pickup draft's reservation also lowers "available"; that card is held,
  // not sold. The sale is recorded when the draft is paid.
  const reservations = await dataStore.getPickupReservations(input.storeId);
  const held = reservations.some(
    (r) =>
      r.status === "active" &&
      r.lines.some((line) => line.inventoryItemId === item.id),
  );
  if (held) return null;

  if (isCatalogImportItem(item)) {
    return syncCatalogQuantityFromShopify({
      item,
      card,
      available,
    });
  }

  if (available > 0) return null;

  const soldPrice =
    item.shopifyListing?.exportPrice ??
    card?.shopifyExport?.exportPrice ??
    item.marketPrice ??
    0;
  const inventoryItemId = normalizeShopifyResourceId(
    input.payload.inventory_item_id,
  );

  return markInventorySoldFromShopify({
    storeId: input.storeId,
    item,
    card,
    soldPrice,
    quantitySold: Math.max(1, inventoryEffectiveQuantity(item)),
    soldOrderId: `inventory_level:${inventoryItemId}`,
    detectionSource: "inventory_levels_update",
  });
}

/**
 * The order webhook for this same sale can be handled at the same moment as the
 * stock drop, each before the other is saved, so the order's check for a drop to
 * take over finds none. Looked at once more after the drop is saved: an order
 * record for the same row and quantity a moment away means the order already
 * counts this sale, and the drop's record goes. Never throws.
 */
async function dropIfOrderAlreadyCounted(item: InventoryItem, sale: { at: string; quantity: number }): Promise<void> {
  if (!(sale.quantity > 0)) return;
  try {
    const store = createSaleRecordStore();
    const atMs = Date.parse(sale.at);
    const counted = (await store.listForItem(item.storeId, item.id)).some(
      (r) => isRealOrder(r) && r.quantity === sale.quantity && Math.abs(Date.parse(r.at) - atMs) <= STOCK_DROP_RACE_MS,
    );
    if (counted) await store.remove(saleRecordId(item.storeId, item.id, sale.at));
  } catch {
    // Left as recorded; scripts/fix-duplicate-shopify-sales.ts finds any pair that slips through.
  }
}

async function syncCatalogQuantityFromShopify(input: {
  item: InventoryItem;
  card: ScannedCard | null;
  available: number;
}): Promise<SoldDetectionResult | null> {
  const plan = planCatalogQuantityFromShopify(input.item, input.available);
  if (plan.action !== "sync") return null;

  const now = new Date().toISOString();
  const previous = inventoryEffectiveQuantity(input.item);
  const listing = input.item.shopifyListing;
  const synced: InventoryItem = {
    ...input.item,
    quantity: plan.quantity,
    quantityOnHand: plan.quantity,
    quantityAvailable: plan.quantity,
    status: plan.status,
    shopifyListing: listing
      ? { ...listing, syncedQuantity: plan.quantity, syncedAt: now }
      : undefined,
  };
  // A stock drop doesn't say where the copy went; online is the likelier side. The
  // sale record keeps how many came off online so a point-of-sale order that claims
  // the drop can move them back (claimStockDropSale).
  const base = plan.quantity < previous ? withSaleTakenFromSplit(input.item, synced, previous - plan.quantity, "online") : synced;

  const sale = {
    at: now,
    quantity: previous - plan.quantity,
    unitPrice: listing?.exportPrice ?? input.item.listPrice ?? input.item.marketPrice ?? 0,
    channel: "shopify" as const,
  };
  let updated: InventoryItem = {
    ...base,
    saleLog: withSaleLog(input.item, sale),
  };
  if (plan.sellOut) {
    updated = {
      ...updated,
      soldAt: now,
      soldChannel: "shopify",
      soldPrice: listing?.exportPrice ?? input.item.marketPrice ?? 0,
    };
  }

  await dataStore.saveInventoryItem(updated);
  const onlineBefore = inventoryChannelSplit(input.item)?.online ?? 0;
  const onlineAfter = inventoryChannelSplit(base)?.online ?? 0;
  const fromOnline = inventoryChannelSplit(input.item) ? Math.max(0, onlineBefore - onlineAfter) : undefined;
  await recordSale(input.item, sale, { origin: "shopify_quantity", fromOnline });
  await dropIfOrderAlreadyCounted(input.item, sale);
  if (plan.restore) {
    await dataStore.clearInventoryShopifySale(updated.id);
  }

  if (input.card && plan.sellOut) {
    await dataStore.saveCard({
      ...input.card,
      shopifyExport: {
        ...(input.card.shopifyExport ?? { status: "exported" }),
        status: input.card.shopifyExport?.status ?? "exported",
        soldAt: now,
      },
    });
  }

  await dataStore.logAdminAction({
    action: plan.restore
      ? "inventory_restock_shopify"
      : "inventory_sold_shopify",
    metadata: {
      inventoryItemId: updated.id,
      displayName: updated.displayName,
      previousQuantity: previous,
      quantity: plan.quantity,
      detectionSource: "inventory_levels_update",
    },
  });

  return {
    inventoryItemId: updated.id,
    cardId: updated.cardId ?? "",
    soldPrice: updated.soldPrice ?? listing?.exportPrice ?? 0,
    alreadySold: false,
    quantitySold: plan.sellOut ? previous : 0,
    remainingQuantity: plan.quantity,
    restocked: plan.restore,
  };
}

async function findInventoryForLineItem(
  storeId: string,
  lineItem: ShopifyOrderLineItem,
  cardsById: Map<string, ScannedCard>,
): Promise<{ item: InventoryItem; card: ScannedCard | null } | null> {
  const variantId = normalizeShopifyId(lineItem.variant_id);
  const sku = lineItem.sku?.trim() ?? "";

  const inventory = await dataStore.getInventory(storeId);

  if (variantId) {
    for (const item of inventory) {
      if (variantIdMatches(item.shopifyListing?.variantId, variantId)) {
        const card = await loadCardForItem(item, cardsById);
        return { item, card: card ?? null };
      }
    }

    for (const item of inventory) {
      const card = await loadCardForItem(item, cardsById);
      if (card && variantIdMatches(card.shopifyExport?.variantId, variantId)) {
        return { item, card };
      }
    }
  }

  if (sku) {
    const parsed = parseShopifySku(sku);
    if (parsed?.kind === "inventory") {
      const item = inventory.find((i) => i.id === parsed.inventoryItemId);
      if (item) {
        const card = await loadCardForItem(item, cardsById);
        return { item, card: card ?? null };
      }
      const direct = await dataStore.getInventoryItem(parsed.inventoryItemId);
      if (direct && direct.storeId === storeId) {
        const card = await loadCardForItem(direct, cardsById);
        return { item: direct, card: card ?? null };
      }
    }

    if (parsed?.kind === "legacy") {
      for (const item of inventory) {
        if (!item.cardId) continue;
        if (cardIdPrefix(item.cardId) === parsed.cardIdPrefix) {
          const card = await loadCardForItem(item, cardsById);
          return { item, card: card ?? null };
        }
      }
    }
  }

  return null;
}

/**
 * The order behind a sale the quantity sync already took off the shelf. Shopify's
 * count often drops before the order webhook lands; the sync then records the sale
 * with no order. Without this the order took another copy off and recorded the
 * sale a second time. Here it takes over the stock-drop record instead (order ids,
 * real price) and leaves the stock alone, which already matches Shopify.
 * `null` when there is no such record: the order is then a sale of its own.
 */
export async function claimStockDropSale(input: {
  storeId: string;
  item: InventoryItem;
  quantity: number;
  soldPrice: number;
  orderId: string;
  lineItemId: string;
  side: SaleSide;
}): Promise<SoldDetectionResult | null> {
  const { item } = input;
  if (!isCatalogImportItem(item)) return null;
  const ref = shopifySaleRef(input.orderId, input.lineItemId);
  if (!ref || isSaleAlreadyApplied(item, ref)) return null;

  const store = createSaleRecordStore();
  let drop: SaleRecord | null;
  try {
    drop = findStockDropForOrder(await store.listForItem(input.storeId, item.id), {
      inventoryItemId: item.id,
      quantity: Math.trunc(input.quantity),
      atMs: Date.now(),
    });
  } catch {
    // Can't tell: count it as its own sale, as before, rather than risk losing one.
    return null;
  }
  if (!drop) return null;

  await store.put(
    claimStockDropForOrder(drop, {
      shopifyOrderId: input.orderId,
      shopifyLineItemId: input.lineItemId || undefined,
      unitPrice: input.soldPrice,
    }),
  );
  // The quantity webhook may have saved the sale while this order handler still
  // held the pre-sale row. Writing that copy back would put the sold cards on
  // the shelf again. Read the row now, and only then move the split or attach
  // the order.
  const current = (await dataStore.getInventoryItem(item.id)) ?? item;
  const soldOut = isInventorySold(current);
  await dataStore.saveInventoryItem({
    ...withDropMovedToCounter(current, drop.fromOnline ?? 0, input.side),
    shopifySoldLineItemIds: withSaleRef(current, ref),
    ...(soldOut
      ? { soldOrderId: input.orderId, soldLineItemId: input.lineItemId, soldPrice: input.soldPrice }
      : {}),
  });
  await dataStore.logAdminAction({
    action: "inventory_sold_shopify",
    metadata: {
      inventoryItemId: item.id,
      orderId: input.orderId,
      lineItemId: input.lineItemId,
      soldPrice: input.soldPrice,
      quantitySold: 0,
      matchedStockDropSale: drop.id,
      remainingQuantity: inventoryEffectiveQuantity(current),
      displayName: item.displayName,
      detectionSource: "orders_paid",
    },
  });
  return {
    inventoryItemId: item.id,
    cardId: item.cardId ?? "",
    soldPrice: input.soldPrice,
    alreadySold: true,
    quantitySold: 0,
    remainingQuantity: inventoryEffectiveQuantity(current),
  };
}

/** The stock drop took `quantity` copies off online; a point-of-sale order says they left the counter instead. */
function withDropMovedToCounter(item: InventoryItem, quantity: number, side: SaleSide): InventoryItem {
  const split = inventoryChannelSplit(item);
  if (side !== "in_store" || !split) return item;
  const moved = Math.min(Math.max(0, Math.trunc(quantity)), split.inStore);
  return moved ? withStoredSplit(item, split.inStore - moved, split.online + moved) : item;
}

export async function processShopifyOrderPaid(input: {
  storeId: string;
  order: ShopifyOrderWebhookPayload;
}): Promise<SoldDetectionResult[]> {
  const lineItems = input.order.line_items ?? [];
  if (!lineItems.length) return [];

  const cardsById = new Map<string, ScannedCard>();
  const results: SoldDetectionResult[] = [];
  const orderId = normalizeShopifyId(input.order.id);
  const side = shopifyOrderSaleSide(input.order);

  for (const lineItem of lineItems) {
    const qty = lineItem.quantity ?? 1;
    if (qty <= 0) continue;

    const match = await findInventoryForLineItem(
      input.storeId,
      lineItem,
      cardsById,
    );
    if (!match) continue;

    const { item, card } = match;
    if (item.cardId && cardsById.has(item.cardId) === false && card) {
      cardsById.set(item.cardId, card);
    }

    const lineItemId = normalizeShopifyId(lineItem.id);
    const soldPrice = parseSoldPrice(lineItem.price);
    const alreadySold = isInventorySold(item);

    if (
      alreadySold &&
      item.soldOrderId === orderId &&
      item.soldLineItemId === lineItemId
    ) {
      results.push({
        inventoryItemId: item.id,
        cardId: item.cardId ?? "",
        soldPrice: item.soldPrice ?? soldPrice,
        alreadySold: true,
      });
      continue;
    }

    const claimed = await claimStockDropSale({
      storeId: input.storeId,
      item,
      quantity: qty,
      soldPrice,
      orderId,
      lineItemId,
      side,
    });
    if (claimed) {
      results.push(claimed);
      continue;
    }

    if (alreadySold) {
      results.push({
        inventoryItemId: item.id,
        cardId: item.cardId ?? "",
        soldPrice: item.soldPrice ?? soldPrice,
        alreadySold: true,
      });
      continue;
    }

    results.push(
      await markInventorySoldFromShopify({
        storeId: input.storeId,
        item,
        card,
        soldPrice,
        quantitySold: qty,
        soldOrderId: orderId,
        soldLineItemId: lineItemId,
        side,
        detectionSource: "orders_paid",
      }),
    );
  }

  return results;
}
