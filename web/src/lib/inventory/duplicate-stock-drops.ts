import type { InventorySaleLogEntry } from "../types";
import { STOCK_DROP_MATCH_MS, type SaleRecord } from "./sale-records";

/**
 * Shopify sales stored twice before the order path learned to take over a stock
 * drop (sold-detection `claimStockDropSale`): the quantity sync recorded the sale
 * with no order, then the order recorded it again. Each pair is one sale; the
 * stock-drop half is the one to remove, since the order half has the order number
 * and the price paid.
 */
export type DuplicateStockDrop = {
  /** The stock-drop record to remove. */
  drop: SaleRecord;
  /** The order record it duplicates, which stays. */
  order: SaleRecord;
};

/**
 * The order and stock-drop webhooks can be handled at the same moment, each
 * unaware of the other, so the drop may land just after its order.
 */
export const STOCK_DROP_RACE_MS = 2 * 60 * 1000;

export function isRealOrder(r: SaleRecord): boolean {
  return r.origin === "shopify_order" && !r.inferred && Boolean(r.shopifyOrderId) && !r.shopifyOrderId!.startsWith("inventory_level:");
}

function isUnclaimedDrop(r: SaleRecord): boolean {
  return r.origin === "shopify_quantity" && r.inferred && !r.shopifyOrderId;
}

/**
 * Pairs each Shopify order with its stock drop: same store, same row, same
 * quantity, the drop no more than a day before the order or a moment after it
 * (`STOCK_DROP_RACE_MS`). Each record is used at most once and the closest drop
 * wins, so two real sales of the same card stay two.
 */
export function findDuplicateStockDrops(records: SaleRecord[]): DuplicateStockDrop[] {
  const byRow = new Map<string, SaleRecord[]>();
  for (const r of records) {
    const key = `${r.storeId}\u0000${r.inventoryItemId}`;
    const list = byRow.get(key) ?? [];
    list.push(r);
    byRow.set(key, list);
  }

  const pairs: DuplicateStockDrop[] = [];
  for (const rows of byRow.values()) {
    const orders = rows.filter(isRealOrder).sort((a, b) => a.at.localeCompare(b.at));
    const drops = rows.filter(isUnclaimedDrop);
    const used = new Set<string>();
    for (const order of orders) {
      const orderMs = Date.parse(order.at);
      if (!Number.isFinite(orderMs)) continue;
      let best: SaleRecord | null = null;
      let bestGap = Infinity;
      for (const drop of drops) {
        if (used.has(drop.id) || drop.quantity !== order.quantity) continue;
        const gap = orderMs - Date.parse(drop.at);
        if (!(gap >= -STOCK_DROP_RACE_MS && gap <= STOCK_DROP_MATCH_MS) || Math.abs(gap) >= bestGap) continue;
        best = drop;
        bestGap = Math.abs(gap);
      }
      if (best) {
        used.add(best.id);
        pairs.push({ drop: best, order });
      }
    }
  }
  return pairs.sort((a, b) => a.order.at.localeCompare(b.order.at));
}

/**
 * The row's sale log without the stock drop's entry, when the log holds both the
 * drop's and the order's. `null` when it doesn't: if two webhooks raced, one save
 * overwrote the other and the log already holds the sale once, so it stays.
 */
export function saleLogWithoutDrop(
  saleLog: InventorySaleLogEntry[] | undefined,
  drop: Pick<SaleRecord, "at" | "quantity">,
  order: Pick<SaleRecord, "at" | "quantity">,
): InventorySaleLogEntry[] | null {
  const log = saleLog ?? [];
  const entry = (r: Pick<SaleRecord, "at" | "quantity">) =>
    log.findIndex((e) => e.at === r.at && e.quantity === r.quantity && e.channel === "shopify");
  const index = entry(drop);
  if (index < 0 || entry(order) < 0) return null;
  return [...log.slice(0, index), ...log.slice(index + 1)];
}
