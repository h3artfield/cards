import type { BuybackOrder } from "../types";

/** What the Orders page needs of a buyback order to filter and sort it. */
export type BuybackListRow = {
  order: Pick<
    BuybackOrder,
    "id" | "orderNumber" | "status" | "createdAt" | "submittedAt" | "completedAt" | "purchaseAmount" | "totalCashOffer"
  >;
  customerName: string;
  cardCount: number;
};

export function isClosedBuyback(status: BuybackOrder["status"]): boolean {
  return status === "paid" || status === "cancelled";
}

// Must stay the zone of `storeDay` in reports/daily-reports.ts (server-only, so not imported
// here): Bought and Sold have to agree about which day a sale or purchase fell on.
const storeDayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The day in the store's time zone, YYYY-MM-DD, wherever the browser is. */
export function storeDayKey(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return storeDayFormatter.format(d);
}

export function openedAt(row: BuybackListRow): string {
  return row.order.submittedAt ?? row.order.createdAt;
}

export function closedAt(row: BuybackListRow): string {
  return row.order.completedAt ?? row.order.createdAt;
}

export function paidAmount(row: BuybackListRow): number {
  return row.order.status === "cancelled" ? 0 : (row.order.purchaseAmount ?? row.order.totalCashOffer ?? 0);
}

function matchesSearch(row: BuybackListRow, needle: string): boolean {
  return !needle || row.order.orderNumber.toLowerCase().includes(needle) || row.customerName.toLowerCase().includes(needle);
}

export const OPEN_SORTS = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "cards_high", label: "Most cards" },
] as const;
export type OpenSort = (typeof OPEN_SORTS)[number]["id"];

export function filterOpenBuybacks(rows: BuybackListRow[], opts: { search?: string; sort?: OpenSort } = {}): BuybackListRow[] {
  const needle = opts.search?.trim().toLowerCase() ?? "";
  const newest = (a: BuybackListRow, b: BuybackListRow) => openedAt(b).localeCompare(openedAt(a)) || a.order.id.localeCompare(b.order.id);
  const sorters: Record<OpenSort, (a: BuybackListRow, b: BuybackListRow) => number> = {
    newest,
    oldest: (a, b) => -newest(a, b),
    cards_high: (a, b) => b.cardCount - a.cardCount || newest(a, b),
  };
  return rows
    .filter((r) => !isClosedBuyback(r.order.status) && matchesSearch(r, needle))
    .sort(sorters[opts.sort ?? "newest"]);
}

export const BOUGHT_SORTS = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "paid_high", label: "Highest paid" },
  { id: "cards_high", label: "Most cards" },
] as const;
export type BoughtSort = (typeof BOUGHT_SORTS)[number]["id"];

export const BOUGHT_RESULTS = [
  { id: "all", label: "Paid and cancelled" },
  { id: "paid", label: "Paid" },
  { id: "cancelled", label: "Cancelled" },
] as const;
export type BoughtResult = (typeof BOUGHT_RESULTS)[number]["id"];

/** Finished buybacks. `fromDay` / `toDay` are store days, both included, on the day it was paid or cancelled. */
export function filterBoughtBuybacks(
  rows: BuybackListRow[],
  opts: { result?: BoughtResult; fromDay?: string; toDay?: string; search?: string; sort?: BoughtSort } = {},
): BuybackListRow[] {
  const needle = opts.search?.trim().toLowerCase() ?? "";
  const result = opts.result ?? "all";
  const newest = (a: BuybackListRow, b: BuybackListRow) => closedAt(b).localeCompare(closedAt(a)) || a.order.id.localeCompare(b.order.id);
  const sorters: Record<BoughtSort, (a: BuybackListRow, b: BuybackListRow) => number> = {
    newest,
    oldest: (a, b) => -newest(a, b),
    paid_high: (a, b) => paidAmount(b) - paidAmount(a) || newest(a, b),
    cards_high: (a, b) => b.cardCount - a.cardCount || newest(a, b),
  };
  return rows
    .filter((r) => {
      if (!isClosedBuyback(r.order.status)) return false;
      if (result !== "all" && r.order.status !== result) return false;
      const day = storeDayKey(closedAt(r));
      if (opts.fromDay && (!day || day < opts.fromDay)) return false;
      if (opts.toDay && (!day || day > opts.toDay)) return false;
      return matchesSearch(r, needle);
    })
    .sort(sorters[opts.sort ?? "newest"]);
}
