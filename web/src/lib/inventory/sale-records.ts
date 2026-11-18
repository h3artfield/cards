import { getAdminFirestore } from "../firebase/admin";
import { storeDay } from "../reports/daily-reports";
import type { InventoryItem, InventorySaleLogEntry, InventorySalesChannel } from "../types";
import { shelfConditionLabel } from "./shelf-row-edit";
import { lineFinishOf } from "../shop-tickets/line-finish";

/**
 * Every sale as its own permanent record, alongside the inventory row's
 * `saleLog` (which keeps only the last 50 per card and goes when the row is
 * deleted). Nothing reads these yet; readers move over one at a time.
 *
 * The id is the store, the inventory row and the moment of the sale, which is
 * the same moment its `saleLog` entry carries. So a sale written live and the
 * same sale copied later from `saleLog` are one record, never two.
 */
export const SALES_COLLECTION = "sales";

export type SaleRecordOrigin = "ticket" | "shopify_order" | "shopify_quantity" | "sale_log";

export type SaleRecord = {
  id: string;
  storeId: string;
  inventoryItemId: string;
  at: string;
  /** The day in the store's time zone, YYYY-MM-DD. */
  shopDay: string;
  quantity: number;
  unitPrice: number;
  channel: InventorySalesChannel;
  origin: SaleRecordOrigin;
  /** True when the sale was worked out from a quantity drop, with no order behind it. */
  inferred: boolean;
  /** The card as it was when it sold, so history survives later edits and deletes. */
  name: string;
  /** The product name alone, as the Daily report shows it first. */
  productName?: string;
  setName?: string;
  productLine?: string;
  category?: string;
  rarity?: string;
  condition?: string;
  /** The finish as it was when it sold. Unset on records written before this field existed. */
  finish?: "nonfoil" | "foil" | "etched";
  itemType?: string;
  shelfLocation?: string;
  ticketId?: string;
  /** Who bought it, when a ticket had a customer. Never a field any assistant lookup can name. */
  customerId?: string;
  shopifyOrderId?: string;
  shopifyLineItemId?: string;
  /** Stock drops only: copies taken off the row's online count, so a point-of-sale order that claims the drop can put them back. */
  fromOnline?: number;
  recordedAt: string;
};

export type SaleLinks = {
  origin: SaleRecordOrigin;
  ticketId?: string;
  customerId?: string;
  shopifyOrderId?: string;
  shopifyLineItemId?: string;
  fromOnline?: number;
};

export function saleRecordId(storeId: string, inventoryItemId: string, at: string): string {
  return `${storeId}__${inventoryItemId}__${at}`;
}

/** `item` is the row as it was before the sale, as for `withSaleLog`. `null` when nothing sold. */
export function buildSaleRecord(
  item: InventoryItem,
  sale: Pick<InventorySaleLogEntry, "at" | "quantity" | "unitPrice" | "channel" | "location">,
  links: SaleLinks,
  recordedAt = new Date().toISOString(),
): SaleRecord | null {
  const quantity = Math.trunc(sale.quantity);
  if (!(quantity > 0) || !Number.isFinite(Date.parse(sale.at))) return null;
  const record: SaleRecord = {
    id: saleRecordId(item.storeId, item.id, sale.at),
    storeId: item.storeId,
    inventoryItemId: item.id,
    at: sale.at,
    shopDay: storeDay(sale.at),
    quantity,
    unitPrice: Number.isFinite(sale.unitPrice) ? sale.unitPrice : 0,
    channel: sale.channel,
    origin: links.origin,
    inferred: links.origin === "shopify_quantity",
    name: item.displayName,
    productName: item.productName?.trim() || undefined,
    setName: item.setName,
    productLine: item.productLine,
    category: item.category,
    rarity: item.rarity,
    condition: shelfConditionLabel(item) || undefined,
    finish: lineFinishOf(item),
    itemType: item.itemType,
    shelfLocation: (sale.location ?? item.shelfLocation)?.trim() || undefined,
    ticketId: links.ticketId,
    customerId: links.customerId,
    shopifyOrderId: links.shopifyOrderId,
    shopifyLineItemId: links.shopifyLineItemId,
    fromOnline: links.fromOnline,
    recordedAt,
  };
  // Firestore refuses undefined values.
  for (const key of Object.keys(record) as Array<keyof SaleRecord>) {
    if (record[key] === undefined) delete record[key];
  }
  return record;
}

const memoryHolder = globalThis as typeof globalThis & { __saleRecordsMemory?: Map<string, SaleRecord> };
const memory = (memoryHolder.__saleRecordsMemory ??= new Map<string, SaleRecord>());

export type SaleRecordStore = {
  /** Writes the record. A live sale always wins over a copy from `saleLog`. */
  put: (record: SaleRecord) => Promise<void>;
  /** Writes only when no record with this id exists. `false` when one did. */
  putIfMissing: (record: SaleRecord) => Promise<boolean>;
  list: (storeId: string) => Promise<SaleRecord[]>;
  /**
   * One customer's sales at one store, newest first. `fromDay` and `toDay` are store days,
   * YYYY-MM-DD, both included; the limit applies after them, so later sales can't crowd out a past period.
   */
  listForCustomer: (storeId: string, customerId: string, opts?: CustomerSalesOptions) => Promise<SaleRecord[]>;
  /** One store's sales from `fromDay` to `toDay` (store days, both included), newest first. */
  listBetween: (storeId: string, fromDay: string, toDay: string) => Promise<SaleRecord[]>;
  /** Every sale of one inventory row. */
  listForItem: (storeId: string, inventoryItemId: string) => Promise<SaleRecord[]>;
  /** Deletes one record: only for a sale found to be recorded twice. */
  remove: (id: string) => Promise<void>;
};

/** How far apart a Shopify stock drop and the order behind it may be and still be one sale. */
export const STOCK_DROP_MATCH_MS = 24 * 60 * 60 * 1000;

/**
 * The stock-drop sale an arriving Shopify order is really the same sale as, if any.
 * When Shopify's count drops before the order webhook lands, the quantity sync has
 * already recorded the sale with no order on it; the order must take that record
 * over rather than add a second one. Same row, same quantity, no order yet, within
 * a day of the order; the closest in time wins.
 */
export function findStockDropForOrder(
  records: SaleRecord[],
  order: { inventoryItemId: string; quantity: number; atMs: number },
): SaleRecord | null {
  let best: SaleRecord | null = null;
  let bestGap = Infinity;
  for (const r of records) {
    if (r.origin !== "shopify_quantity" || !r.inferred || r.shopifyOrderId) continue;
    if (r.inventoryItemId !== order.inventoryItemId || r.quantity !== order.quantity) continue;
    const gap = Math.abs(order.atMs - Date.parse(r.at));
    if (!(gap <= STOCK_DROP_MATCH_MS) || gap >= bestGap) continue;
    best = r;
    bestGap = gap;
  }
  return best;
}

/** The stock-drop record, now carrying its order. Same id and time, so it replaces the old one. */
export function claimStockDropForOrder(
  record: SaleRecord,
  order: { shopifyOrderId: string; shopifyLineItemId?: string; unitPrice: number },
  recordedAt = new Date().toISOString(),
): SaleRecord {
  const claimed: SaleRecord = {
    ...record,
    origin: "shopify_order",
    inferred: false,
    shopifyOrderId: order.shopifyOrderId,
    shopifyLineItemId: order.shopifyLineItemId,
    unitPrice: Number.isFinite(order.unitPrice) && order.unitPrice > 0 ? order.unitPrice : record.unitPrice,
    recordedAt,
  };
  if (claimed.shopifyLineItemId === undefined) delete claimed.shopifyLineItemId;
  return claimed;
}

function between(records: SaleRecord[], storeId: string, fromDay: string, toDay: string): SaleRecord[] {
  return records
    .filter((r) => r.storeId === storeId && r.shopDay >= fromDay && r.shopDay <= toDay)
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
}

export type CustomerSalesOptions = { fromDay?: string; toDay?: string; limit?: number };

const CUSTOMER_SALES_MAX = 500;

function forCustomer(records: SaleRecord[], storeId: string, customerId: string, opts?: CustomerSalesOptions): SaleRecord[] {
  const limit = Math.min(Math.max(1, Math.trunc(opts?.limit ?? CUSTOMER_SALES_MAX)), CUSTOMER_SALES_MAX);
  return records
    .filter(
      (r) =>
        r.storeId === storeId &&
        r.customerId === customerId &&
        (!opts?.fromDay || r.shopDay >= opts.fromDay) &&
        (!opts?.toDay || r.shopDay <= opts.toDay),
    )
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
    .slice(0, limit);
}

export function createMemorySaleRecordStore(map: Map<string, SaleRecord> = new Map()): SaleRecordStore {
  return {
    put: async (record) => {
      map.set(record.id, record);
    },
    putIfMissing: async (record) => {
      if (map.has(record.id)) return false;
      map.set(record.id, record);
      return true;
    },
    list: async (storeId) => [...map.values()].filter((r) => r.storeId === storeId),
    listForCustomer: async (storeId, customerId, opts) => forCustomer([...map.values()], storeId, customerId, opts),
    listBetween: async (storeId, fromDay, toDay) => between([...map.values()], storeId, fromDay, toDay),
    listForItem: async (storeId, inventoryItemId) =>
      [...map.values()].filter((r) => r.storeId === storeId && r.inventoryItemId === inventoryItemId),
    remove: async (id) => {
      map.delete(id);
    },
  };
}

export function createSaleRecordStore(): SaleRecordStore {
  const db = getAdminFirestore();
  if (!db) return createMemorySaleRecordStore(memory);
  const col = db.collection(SALES_COLLECTION);
  return {
    put: async (record) => {
      await col.doc(record.id).set(record);
    },
    putIfMissing: async (record) => {
      try {
        await col.doc(record.id).create(record);
        return true;
      } catch (err) {
        // gRPC ALREADY_EXISTS
        if ((err as { code?: number }).code === 6) return false;
        throw err;
      }
    },
    list: async (storeId) => (await col.where("storeId", "==", storeId).get()).docs.map((d) => d.data() as SaleRecord),
    // Two equality filters only, so no composite index is needed; one customer's sales are few enough to sort here.
    listForCustomer: async (storeId, customerId, opts) => {
      const snap = await col.where("storeId", "==", storeId).where("customerId", "==", customerId).get();
      return forCustomer(snap.docs.map((d) => d.data() as SaleRecord), storeId, customerId, opts);
    },
    // A range on one field only, so the built-in index serves it; the store is checked here.
    listBetween: async (storeId, fromDay, toDay) => {
      const snap = await col.where("shopDay", ">=", fromDay).where("shopDay", "<=", toDay).get();
      return between(snap.docs.map((d) => d.data() as SaleRecord), storeId, fromDay, toDay);
    },
    // Two equality filters only, so no composite index is needed.
    listForItem: async (storeId, inventoryItemId) =>
      (await col.where("storeId", "==", storeId).where("inventoryItemId", "==", inventoryItemId).get()).docs.map(
        (d) => d.data() as SaleRecord,
      ),
    remove: async (id) => {
      await col.doc(id).delete();
    },
  };
}

/**
 * Records one sale. Never throws: the sale itself has already happened and
 * must not be undone by this. A failure is logged with the ids needed to copy
 * it again from `saleLog` (`scripts/backfill-sale-records.ts`).
 */
export async function recordSale(
  item: InventoryItem,
  sale: Pick<InventorySaleLogEntry, "at" | "quantity" | "unitPrice" | "channel" | "location">,
  links: SaleLinks,
  store: SaleRecordStore = createSaleRecordStore(),
): Promise<void> {
  const record = buildSaleRecord(item, sale, links);
  if (!record) return;
  try {
    await store.put(record);
  } catch {
    console.warn(
      JSON.stringify({ severity: "WARNING", event: "sale_record_failed", storeId: item.storeId, inventoryItemId: item.id, at: sale.at }),
    );
  }
}
