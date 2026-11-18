import type { InventorySalesChannel } from "../types";
import type { SaleRecord } from "../inventory/sale-records";
import { LINE_FINISH_LABELS } from "../shop-tickets/line-finish";

/** Sold cards gathered into the order they left in: one register ticket, one Shopify order. */
export type SaleOrder = {
  key: string;
  kind: "ticket" | "shopify" | "single";
  /** "Ticket T-0012", "Shopify order 5551234", or the card name for a sale with no order behind it. */
  label: string;
  /** The latest sale in the order. */
  at: string;
  shopDay: string;
  channel: InventorySalesChannel;
  customerId?: string;
  customerName?: string;
  /** Worked out from a Shopify quantity drop, with no order to show. */
  inferred: boolean;
  lines: SaleOrderLine[];
  cardCount: number;
  total: number;
};

export type SaleOrderLine = {
  name: string;
  setName?: string;
  condition?: string;
  /** Unset on sales recorded before the finish was kept. */
  finish?: "nonfoil" | "foil" | "etched";
  quantity: number;
  unitPrice: number;
};

export type TicketLabel = { ticketNumber?: string; customerName?: string };

function money(n: number): number {
  return Math.round(n * 100) / 100;
}

export function groupSalesIntoOrders(
  records: SaleRecord[],
  tickets: Map<string, TicketLabel> = new Map(),
): SaleOrder[] {
  const groups = new Map<string, SaleOrder>();
  for (const r of records) {
    const kind: SaleOrder["kind"] = r.ticketId ? "ticket" : r.shopifyOrderId ? "shopify" : "single";
    const key = r.ticketId ? `ticket:${r.ticketId}` : r.shopifyOrderId ? `shopify:${r.shopifyOrderId}` : `sale:${r.id}`;
    let group = groups.get(key);
    if (!group) {
      const ticket = r.ticketId ? tickets.get(r.ticketId) : undefined;
      group = {
        key,
        kind,
        label:
          kind === "ticket"
            ? `Ticket ${ticket?.ticketNumber ?? r.ticketId!.slice(0, 8)}`
            : kind === "shopify"
              ? `Shopify order ${r.shopifyOrderId}`
              : r.name,
        at: r.at,
        shopDay: r.shopDay,
        channel: r.channel,
        customerId: r.customerId,
        customerName: ticket?.customerName,
        inferred: r.inferred,
        lines: [],
        cardCount: 0,
        total: 0,
      };
      groups.set(key, group);
    }
    if (r.at > group.at) {
      group.at = r.at;
      group.shopDay = r.shopDay;
    }
    group.customerId ??= r.customerId;
    group.lines.push({ name: r.name, setName: r.setName, condition: r.condition, ...(r.finish ? { finish: r.finish } : {}), quantity: r.quantity, unitPrice: r.unitPrice });
    group.cardCount += r.quantity;
    group.total = money(group.total + r.quantity * r.unitPrice);
  }
  return [...groups.values()];
}

export const SALES_SORTS = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "total_high", label: "Highest total" },
  { id: "total_low", label: "Lowest total" },
  { id: "cards_high", label: "Most cards" },
] as const;
export type SalesSort = (typeof SALES_SORTS)[number]["id"];

export const SALES_CHANNEL_FILTERS = [
  { id: "all", label: "All sales" },
  { id: "in_store", label: "In store" },
  { id: "online", label: "Online" },
] as const;
export type SalesChannelFilter = (typeof SALES_CHANNEL_FILTERS)[number]["id"];

function matchesChannel(order: SaleOrder, filter: SalesChannelFilter): boolean {
  if (filter === "all") return true;
  if (filter === "in_store") return order.channel === "in_store";
  return order.channel !== "in_store";
}

export function filterAndSortSaleOrders(
  orders: SaleOrder[],
  opts: { channel?: SalesChannelFilter; search?: string; sort?: SalesSort } = {},
): SaleOrder[] {
  const needle = opts.search?.trim().toLowerCase() ?? "";
  const filtered = orders.filter(
    (o) =>
      matchesChannel(o, opts.channel ?? "all") &&
      (!needle ||
        o.label.toLowerCase().includes(needle) ||
        (o.customerName ?? "").toLowerCase().includes(needle) ||
        o.lines.some((l) =>
          [l.name, l.setName, l.condition, l.finish && l.finish !== "nonfoil" ? LINE_FINISH_LABELS[l.finish] : undefined].some((text) => (text ?? "").toLowerCase().includes(needle)),
        )),
  );
  const newest = (a: SaleOrder, b: SaleOrder) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key);
  const byTotal = (dir: 1 | -1) => (a: SaleOrder, b: SaleOrder) => dir * (a.total - b.total) || newest(a, b);
  const sorters: Record<SalesSort, (a: SaleOrder, b: SaleOrder) => number> = {
    newest,
    oldest: (a, b) => -newest(a, b),
    total_high: byTotal(-1),
    total_low: byTotal(1),
    cards_high: (a, b) => b.cardCount - a.cardCount || newest(a, b),
  };
  return [...filtered].sort(sorters[opts.sort ?? "newest"]);
}

export function readSalesSort(value: string | null | undefined): SalesSort {
  return SALES_SORTS.some((s) => s.id === value) ? (value as SalesSort) : "newest";
}

export function readSalesChannel(value: string | null | undefined): SalesChannelFilter {
  return SALES_CHANNEL_FILTERS.some((s) => s.id === value) ? (value as SalesChannelFilter) : "all";
}
