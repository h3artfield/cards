import { describeOrderPipeline, type OrderPipelineState } from "../../processing/order-pipeline-status";
import type { ShopAnswer, ShopOpenOrder } from "../types";

/** The states a person has to do something about. A busy, waiting or finished order is not listed. */
export const STUCK_ORDER_STATES: ReadonlyArray<OrderPipelineState> = ["stuck", "failed", "no_cards"];
export const STUCK_ORDERS_MAX_ROWS = 25;

const WHAT_TO_DO: Partial<Record<OrderPipelineState, string>> = {
  stuck: "Retry or cancel",
  failed: "Retry or cancel",
  no_cards: "Cancel",
};

export type StuckOrderRow = { orderNumber: string; state: OrderPipelineState; headline: string; todo: string; lastActivityAt?: string };

/**
 * The open buybacks that have stopped, worked out with the same function the Orders page uses, so the two can
 * never disagree. Oldest stop first. Only order numbers: who the customer is never comes into it.
 */
export function listStuckOrders(orders: ReadonlyArray<ShopOpenOrder>, now: Date): { rows: StuckOrderRow[]; open: number } {
  const nowMs = now.getTime();
  const rows: StuckOrderRow[] = [];
  let open = 0;
  for (const order of orders) {
    const status = describeOrderPipeline({ order, cardCount: order.cardCount, cardsProcessedCount: order.cardsProcessedCount, nowMs });
    if (status.state === "closed") continue;
    open += 1;
    if (!STUCK_ORDER_STATES.includes(status.state)) continue;
    rows.push({ orderNumber: order.orderNumber, state: status.state, headline: status.headline, todo: WHAT_TO_DO[status.state] ?? "Open it", lastActivityAt: status.lastActivityAt });
  }
  // No readable time sorts first: nothing says when it last moved.
  rows.sort((a, b) => (a.lastActivityAt ?? "").localeCompare(b.lastActivityAt ?? "") || a.orderNumber.localeCompare(b.orderNumber));
  return { rows, open };
}

export function stuckOrdersAnswer(orders: ReadonlyArray<ShopOpenOrder>, now: Date): ShopAnswer {
  const { rows, open } = listStuckOrders(orders, now);
  const base = { title: "Buyback orders that have stopped", href: "/admin", hrefLabel: "Open Orders", asOf: now.toISOString() };
  const openWords = open === 0 ? "There are no open buyback orders." : `${open} buyback order${open === 1 ? " is" : "s are"} open.`;
  if (!rows.length) {
    return { ...base, lines: [open === 0 ? openWords : `No buyback orders are stuck right now. ${openWords}`] };
  }
  const shown = rows.slice(0, STUCK_ORDERS_MAX_ROWS);
  return {
    ...base,
    lines: [`${rows.length} buyback order${rows.length === 1 ? " has" : "s have"} stopped and need${rows.length === 1 ? "s" : ""} someone to look. ${openWords}`],
    columns: ["Order", "What happened", "What to do"],
    rows: shown.map((row) => [row.orderNumber, row.headline, row.todo]),
    note:
      "Retry and Cancel are buttons on the Orders page, under Open buybacks. The assistant cannot press either." +
      (rows.length > shown.length ? ` Showing the ${shown.length} that stopped longest ago, of ${rows.length}.` : ""),
  };
}
