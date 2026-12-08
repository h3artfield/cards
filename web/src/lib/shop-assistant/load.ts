import type { Customer, InventoryItem, InventoryRemovalNote, OfferPriceNote, StoreRule, StoreSettings, TradeCreditEntry } from "../types";
import { SHOP_SALE_CHANNELS, type ShopCustomerName, type ShopCalendarEvent, type ShopOpenOrder, type ShopSaleRow, type ShopToolData, type ShopToolNeed } from "./types";

/** A sale record as stored. Only the fields named in `saleRow` are ever read from it. */
export type StoredSale = ShopSaleRow & Record<string, unknown>;

/**
 * The fields a lookup may read, copied one by one. Anything else on the record
 * (who bought it, the ticket, the order) is not copied, so it cannot be cached
 * or reach a tool whatever is added to the record later.
 */
export function saleRow(record: StoredSale): ShopSaleRow | null {
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined);
  const quantity = typeof record.quantity === "number" ? Math.trunc(record.quantity) : 0;
  if (!text(record.inventoryItemId) || !text(record.at) || !Number.isFinite(Date.parse(String(record.at))) || !text(record.shopDay) || !(quantity > 0)) return null;
  return {
    inventoryItemId: String(record.inventoryItemId),
    at: String(record.at),
    shopDay: String(record.shopDay),
    quantity,
    unitPrice: typeof record.unitPrice === "number" && Number.isFinite(record.unitPrice) ? record.unitPrice : 0,
    channel: SHOP_SALE_CHANNELS.find((known) => known === record.channel) ?? "other",
    inferred: record.inferred === true,
    name: text(record.name) ?? "(no name)",
    productName: text(record.productName)?.trim(),
    setName: text(record.setName),
    productLine: text(record.productLine),
    category: text(record.category),
    rarity: text(record.rarity),
    condition: text(record.condition),
    itemType: text(record.itemType),
    shelfLocation: text(record.shelfLocation),
  };
}

/** A buyback order as a route hands it over, with its card counts. Only the fields named in `openOrderRow` are read. */
export type StoredOpenOrder = Record<string, unknown>;

const ORDER_STATUSES: ReadonlyArray<ShopOpenOrder["status"]> = ["draft", "scanning", "submitted", "processing", "under_review", "offer_ready", "accepted", "declined", "paid", "cancelled"];

/**
 * The fields "what's stuck?" may read, copied one by one. The customer, the offer, the notes and the order's
 * own id are not copied, so they cannot be cached or reach a tool whatever an order holds later. Paid and
 * cancelled orders, and anything without a number or a known status, are left out.
 */
export function openOrderRow(record: StoredOpenOrder): ShopOpenOrder | null {
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 120) : undefined);
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0);
  const orderNumber = text(record.orderNumber);
  const status = ORDER_STATUSES.find((known) => known === record.status);
  if (!orderNumber || !status || status === "paid" || status === "cancelled") return null;
  return {
    orderNumber,
    status,
    createdAt: text(record.createdAt) ?? "",
    submittedAt: text(record.submittedAt),
    processingStartedAt: text(record.processingStartedAt),
    processingHeartbeatAt: text(record.processingHeartbeatAt),
    lastCompletedStep: text(record.lastCompletedStep),
    cardCount: count(record.cardCount),
    cardsProcessedCount: count(record.cardsProcessedCount),
  };
}

/** A calendar event as a route hands it over. Only the fields named in `calendarEventRow` are read. */
export type StoredCalendarEvent = Record<string, unknown>;

/**
 * What the calendar lookup may read of an event: what is already on the public calendar, and whether
 * it has flyers. The description, the price, the capacity and every signup are not copied. Unpublished
 * events and anything without a title or a start are left out.
 */
export function calendarEventRow(record: StoredCalendarEvent): ShopCalendarEvent | null {
  const text = (value: unknown, max = 120) => (typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const id = text(record.id, 200);
  const title = text(record.title);
  const startAt = text(record.startAt, 40);
  if (!id || !title || !startAt || Number.isNaN(Date.parse(startAt)) || record.published === false) return null;
  const endAt = text(record.endAt, 40);
  const flyers = record.flyers && typeof record.flyers === "object" ? (record.flyers as Record<string, unknown>) : {};
  const row: ShopCalendarEvent = {
    id,
    title,
    category: text(record.category, 40).toLowerCase() || "other",
    startAt,
    endAt: endAt && !Number.isNaN(Date.parse(endAt)) ? endAt : startAt,
    allDay: record.allDay === true,
    hasPortraitFlyer: Boolean(flyers.portrait) || Boolean(record.flyer),
    hasLandscapeFlyer: Boolean(flyers.landscape),
    onShopify: typeof record.caleeEventId === "number",
  };
  const syncedAt = text(record.caleeSyncedAt, 40);
  if (syncedAt && !Number.isNaN(Date.parse(syncedAt))) row.syncedAt = syncedAt;
  const seriesId = text(record.seriesId, 80);
  if (seriesId) row.seriesId = seriesId;
  return row;
}

/**
 * Loads what a tool needs and nothing more, and keeps each kind of data per
 * store for a minute so a burst of questions does not re-read the database.
 * Only loaded data is kept; answers are never cached.
 */

export const SHOP_DATA_TTL_MS = 60_000;

/** Where the data comes from. The route passes `dataStore`; tests pass fakes. */
export type ShopDataSources = {
  getInventory(storeId: string): Promise<InventoryItem[]>;
  getCustomers(storeId: string): Promise<Customer[]>;
  getTradeCreditEntries(storeId: string): Promise<TradeCreditEntry[]>;
  getSettings(storeId: string): Promise<StoreSettings>;
  getActiveRules(storeId: string): Promise<StoreRule[]>;
  /** The permanent sale records. Left out, there are none to read. */
  getSales?(storeId: string): Promise<StoredSale[]>;
  /** This store's buyback orders with `cardCount` and `cardsProcessedCount`. Left out, there are none to read. */
  getOpenOrders?(storeId: string): Promise<StoredOpenOrder[]>;
  /** This store's calendar events. Left out, there are none to read. */
  getStoreEvents?(storeId: string): Promise<StoredCalendarEvent[]>;
  /** Manager price notes. Left out, there are none to read. */
  getOfferPriceNotes?(storeId: string): Promise<OfferPriceNote[]>;
  /** Copies removed from inventory off a pickup. Left out, there are none to read. */
  getInventoryRemovals?(storeId: string): Promise<InventoryRemovalNote[]>;
};

type Loaded = {
  inventory: InventoryItem[];
  sales: ShopSaleRow[];
  customers: ShopCustomerName[];
  creditEntries: TradeCreditEntry[];
  settings: StoreSettings;
  rules: StoreRule[];
  openOrders: ShopOpenOrder[];
  events: ShopCalendarEvent[];
  priceNotes: OfferPriceNote[];
  inventoryRemovals: InventoryRemovalNote[];
};

export type ShopDataLoader = {
  /** `storeId` must come from the signed-in session's store scope. */
  load(storeId: string, needs: ReadonlyArray<ShopToolNeed>): Promise<ShopToolData>;
  clear(): void;
};

export function createShopDataLoader(
  sources: ShopDataSources,
  options: { ttlMs?: number; now?: () => number } = {},
): ShopDataLoader {
  const ttlMs = options.ttlMs ?? SHOP_DATA_TTL_MS;
  const now = options.now ?? Date.now;
  const cache = new Map<string, { at: number; value: Promise<unknown> }>();

  const fetchers: { [K in ShopToolNeed]: (storeId: string) => Promise<Loaded[K]> } = {
    inventory: (storeId) => sources.getInventory(storeId),
    sales: async (storeId) =>
      ((await sources.getSales?.(storeId)) ?? []).map(saleRow).filter((row): row is ShopSaleRow => row !== null),
    // Names only. Emails, phones and addresses are dropped here, before the
    // list is cached or handed to any tool.
    customers: async (storeId) =>
      (await sources.getCustomers(storeId)).map(
        (c): ShopCustomerName => ({ id: c.id, firstName: c.firstName, lastName: c.lastName }),
      ),
    creditEntries: (storeId) => sources.getTradeCreditEntries(storeId),
    settings: (storeId) => sources.getSettings(storeId),
    rules: (storeId) => sources.getActiveRules(storeId),
    openOrders: async (storeId) =>
      ((await sources.getOpenOrders?.(storeId)) ?? []).map(openOrderRow).filter((row): row is ShopOpenOrder => row !== null),
    events: async (storeId) =>
      ((await sources.getStoreEvents?.(storeId)) ?? []).map(calendarEventRow).filter((row): row is ShopCalendarEvent => row !== null),
    priceNotes: async (storeId) => (await sources.getOfferPriceNotes?.(storeId)) ?? [],
    inventoryRemovals: async (storeId) => (await sources.getInventoryRemovals?.(storeId)) ?? [],
  };

  function get<K extends ShopToolNeed>(storeId: string, kind: K): Promise<Loaded[K]> {
    // JSON keeps two different (storeId, kind) pairs from ever sharing a key.
    const key = JSON.stringify([storeId, kind]);
    const hit = cache.get(key);
    if (hit && now() - hit.at < ttlMs) return hit.value as Promise<Loaded[K]>;
    const value = fetchers[kind](storeId);
    const entry = { at: now(), value };
    cache.set(key, entry);
    // A failed read is not kept, so the next question tries again.
    value.catch(() => {
      if (cache.get(key) === entry) cache.delete(key);
    });
    return value;
  }

  return {
    async load(storeId, needs) {
      if (!storeId) throw new Error("shop assistant: a store is required");
      const want = new Set(needs);
      const pick = <K extends ShopToolNeed>(kind: K): Promise<Loaded[K] | undefined> =>
        want.has(kind) ? get(storeId, kind) : Promise.resolve(undefined);
      const [inventory, sales, customers, creditEntries, settings, rules, openOrders, events, priceNotes, inventoryRemovals] = await Promise.all([
        pick("inventory"),
        pick("sales"),
        pick("customers"),
        pick("creditEntries"),
        pick("settings"),
        pick("rules"),
        pick("openOrders"),
        pick("events"),
        pick("priceNotes"),
        pick("inventoryRemovals"),
      ]);
      return {
        storeId,
        inventory: inventory ?? [],
        sales: sales ?? [],
        customers: customers ?? [],
        creditEntries: creditEntries ?? [],
        settings: settings ?? null,
        rules: rules ?? [],
        openOrders: openOrders ?? [],
        events: events ?? [],
        priceNotes: priceNotes ?? [],
        inventoryRemovals: inventoryRemovals ?? [],
      };
    },
    clear() {
      cache.clear();
    },
  };
}
