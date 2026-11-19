import { storeDay } from "../reports/daily-reports";
import type { BuybackOrder, TradeCreditEntry } from "../types";
import { formatMoney, plural } from "./format";
import { isCalendarDay, periodWords, readPeriodArgs, resolvePeriod } from "./period";
import type { ShopAnswer, ShopPeriodArgs } from "./types";

/**
 * Questions about one customer: their store credit, what they bought, what
 * they sold the store.
 *
 * These are not like the store-wide lookups. Three rules:
 *  1. The customer is always one the person picked. The model names them only
 *     by token ("[customer 2]"); the server maps the token to an id from this
 *     conversation's refs. The model never holds an id or a name.
 *  2. Every read goes through `runCustomerLookup`, which checks the customer
 *     belongs to this store, exactly, before anything is read.
 *  3. Nothing here returns a name, an email, a phone number or an address, a
 *     staff member's name, or a customer id.
 */

/**
 * Whether a picked customer's figures (balance, dates, amounts, cards) go back
 * to the model so it can talk about them, or only to the person's screen.
 *
 * `false`: the person gets a card to open; the model is told only that a card
 * was shown. `true`: the rows go to the model, without the ledger's free-text
 * note. Names and contact details never go either way.
 *
 * This is the owner's decision about what leaves the store. He confirmed it on
 * Nov 17, 2026: a picked customer's figures may go to the model. Setting this
 * back to `false` returns to cards only, with no other change needed.
 */
export const CUSTOMER_FIGURES_TO_MODEL: boolean = true;

export const CUSTOMER_TOOL_IDS = ["customer_credit", "customer_purchases", "customer_sales_to_us"] as const;
export type CustomerToolId = (typeof CUSTOMER_TOOL_IDS)[number];
export function isCustomerToolId(value: unknown): value is CustomerToolId {
  return typeof value === "string" && (CUSTOMER_TOOL_IDS as readonly string[]).includes(value);
}

export const CUSTOMER_ID_MAX_CHARS = 128;
export const CUSTOMER_LEDGER_ROWS = 25;
export const CUSTOMER_PURCHASE_ROWS = 50;
export const CUSTOMER_BUYBACK_ROWS = 25;

/** A sale to this customer, cut down to what the table shows. No ids. */
export type CustomerSale = {
  shopDay: string;
  quantity: number;
  unitPrice: number;
  name: string;
  setName?: string;
  condition?: string;
};

/** Reads one stored sale record. Anything not named here is dropped. */
export function customerSale(record: Record<string, unknown>): CustomerSale | null {
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
  const quantity = typeof record.quantity === "number" ? Math.trunc(record.quantity) : 0;
  const shopDay = text(record.shopDay);
  if (!shopDay || !isCalendarDay(shopDay) || !(quantity > 0)) return null;
  return {
    shopDay,
    quantity,
    unitPrice: typeof record.unitPrice === "number" && Number.isFinite(record.unitPrice) ? record.unitPrice : 0,
    name: text(record.productName) ?? text(record.name) ?? "(no name)",
    setName: text(record.setName),
    condition: text(record.condition),
  };
}

export type CustomerSources = {
  /** The customer record, for the store check only. Null when there is none. */
  getCustomer: (customerId: string, storeId: string) => Promise<{ id: string; storeId?: string } | null>;
  /** The same ledger the Customer report reads, so the balance matches it to the cent. */
  getLedger: (storeId: string, customerId: string) => Promise<{ balance: { balance: number }; entries: TradeCreditEntry[] }>;
  /** Sale records for this customer. Null when the store of sale records cannot answer by customer yet. */
  salesForCustomer: (storeId: string, customerId: string, opts?: { fromDay?: string; toDay?: string; limit?: number }) => Promise<Array<Record<string, unknown>> | null>;
  ordersForCustomer: (customerId: string, storeId: string) => Promise<BuybackOrder[]>;
  /** How many cards were on a buyback order. */
  cardCountForOrder: (orderId: string) => Promise<number>;
};

/** `period` is for purchases only, and is the same form the sales lookups take. Left out, it is everything on file. */
export type CustomerLookupArgs = { period?: ShopPeriodArgs };

/**
 * Reads `{ period?, date?, from?, to? }` from untrusted input. A period that
 * does not read is an error, never quietly "everything": the person asked
 * about some days, and an answer for all of them would be a wrong answer.
 */
export function readCustomerLookupArgs(raw: unknown): { ok: true; args: CustomerLookupArgs } | { ok: false; error: string } {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  if (input.period === undefined || input.period === null || input.period === "") return { ok: true, args: {} };
  const period = readPeriodArgs(input);
  return period.ok ? { ok: true, args: { period: period.args } } : { ok: false, error: period.error };
}

export type CustomerLookupResult =
  | {
      ok: true;
      /** For the person's screen. */
      answer: ShopAnswer;
      /** For the model, when the owner allows figures to go to it: the same rows without free text. */
      forModel: ShopAnswer;
    }
  | { ok: false; reason: "not_this_store" | "unavailable" }
  /** The days asked for cannot be used (not yet happened, or the wrong way round). `message` says why. */
  | { ok: false; reason: "bad_period"; message: string };

const ENTRY_WORDS: Record<TradeCreditEntry["type"], string> = {
  issued: "Issued",
  spent: "Spent",
  reversal: "Reversed",
  adjustment: "Adjusted",
};

function signed(amount: number): string {
  return amount < 0 ? `-${formatMoney(-amount)}` : formatMoney(amount);
}

const shortDayFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

/** "Nov 9, 2026": with the year, since a customer's history can run over several, and short, since the table is narrow. */
function longDay(shopDay: string): string {
  return shortDayFormat.format(new Date(`${shopDay}T12:00:00Z`));
}

function day(iso: string | undefined): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "—";
  return longDay(storeDay(iso));
}

function creditAnswer(ledger: { balance: { balance: number }; entries: TradeCreditEntry[] }, now: Date): { answer: ShopAnswer; forModel: ShopAnswer } {
  const base = { title: "Store credit", asOf: now.toISOString() };
  const entries = [...ledger.entries].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (!entries.length) {
    // A balance with no listed entries still answers: Shopify can hold a figure
    // whose older lines were not read. Zero with nothing listed is "none on file".
    if (ledger.balance.balance !== 0) {
      const lines = [`Balance: ${signed(ledger.balance.balance)}.`, "No credit entries were returned to list."];
      return { answer: { ...base, lines }, forModel: { ...base, lines } };
    }
    const none = { ...base, lines: ["No store credit on file for this customer."] };
    return { answer: none, forModel: none };
  }
  const shown = entries.slice(0, CUSTOMER_LEDGER_ROWS);
  const lines = [`Balance: ${signed(ledger.balance.balance)}.`, `${plural(entries.length, "entry", "entries")} on file.`];
  if (ledger.balance.balance < 0) lines.push("A balance below zero means the customer owes the store.");
  const note = entries.length > shown.length ? `Showing the latest ${shown.length} of ${entries.length}.` : undefined;
  const row = (entry: TradeCreditEntry) => [
    day(entry.createdAt),
    ENTRY_WORDS[entry.type] ?? "Other",
    signed(entry.amount),
    entry.orderNumber ? `Order ${entry.orderNumber}` : entry.ticketId ? "A ticket" : "—",
  ];
  return {
    // The note is what a clerk typed, shown as the Customer report shows it. It can hold a name, so the model never gets it.
    answer: { ...base, lines, columns: ["Date", "Entry", "Amount", "For", "Note"], rows: shown.map((entry) => [...row(entry), entry.note?.trim() || "—"]), note },
    forModel: { ...base, lines, columns: ["Date", "Entry", "Amount", "For"], rows: shown.map(row), note },
  };
}

/** The days a purchases answer covers, both ends included, and how to say them. Null is everything on file. */
type PurchaseWindow = { from: string; to: string; words: string } | null;

function purchasesAnswer(sales: CustomerSale[], window: PurchaseWindow, now: Date): ShopAnswer {
  const days_ = window ? (window.from === window.to ? longDay(window.from) : `${longDay(window.from)} to ${longDay(window.to)}`) : "";
  // "last month (Oct 1, 2026 to Oct 31, 2026)": the words asked for, and the days they came to.
  const when = window ? (window.words.includes(",") ? days_ : `${window.words} (${days_})`) : "";
  const base = { title: window ? `Bought from the store: ${when}` : "Bought from the store", asOf: now.toISOString() };
  const scope = "Only sales rung up with the customer attached to the ticket are here. Online orders are not linked to a customer.";
  const rows = sales.filter((sale) => !window || (sale.shopDay >= window.from && sale.shopDay <= window.to)).sort((a, b) => (a.shopDay < b.shopDay ? 1 : a.shopDay > b.shopDay ? -1 : 0));
  if (!rows.length) return { ...base, lines: [window ? `No purchases on file for this customer in that time: ${when}.` : "No purchases on file for this customer."], note: scope };
  const cards = rows.reduce((sum, sale) => sum + sale.quantity, 0);
  const total = Math.round(rows.reduce((sum, sale) => sum + sale.quantity * sale.unitPrice, 0) * 100) / 100;
  const days = new Set(rows.map((sale) => sale.shopDay)).size;
  const shown = rows.slice(0, CUSTOMER_PURCHASE_ROWS);
  return {
    ...base,
    lines: [`${plural(cards, "card", "cards")} on ${plural(days, "day", "days")}, ${formatMoney(total)} in total.`],
    columns: ["Date", "Card", "Set", "Condition", "Qty", "Each"],
    rows: shown.map((sale) => [longDay(sale.shopDay), sale.name, sale.setName ?? "—", sale.condition ?? "—", String(sale.quantity), formatMoney(sale.unitPrice)]),
    note: [rows.length > shown.length ? `Showing the latest ${shown.length} of ${rows.length} lines.` : "", scope].filter(Boolean).join(" "),
  };
}

type PaidBuyback = { completedAt: string; orderNumber: string; offerType: "cash" | "trade"; amount: number; cards: number };

function buybacksAnswer(orders: PaidBuyback[], more: number, now: Date): ShopAnswer {
  const base = { title: "Sold to the store", asOf: now.toISOString() };
  if (!orders.length) return { ...base, lines: ["No completed buybacks on file for this customer."] };
  const sum = (kind: "cash" | "trade") => Math.round(orders.filter((o) => o.offerType === kind).reduce((s, o) => s + o.amount, 0) * 100) / 100;
  const cash = sum("cash");
  const trade = sum("trade");
  return {
    ...base,
    lines: [`${plural(orders.length, "completed buyback", "completed buybacks")}: ${formatMoney(cash)} in cash and ${formatMoney(trade)} in store credit.`],
    columns: ["Date", "Order", "Paid with", "Amount", "Cards"],
    rows: orders.map((o) => [day(o.completedAt), o.orderNumber, o.offerType === "cash" ? "Cash" : "Store credit", formatMoney(o.amount), String(o.cards)]),
    note: [more > 0 ? `Showing the latest ${orders.length}; ${more} older ${more === 1 ? "one is" : "ones are"} not shown or counted.` : "", "Only buybacks the store completed and paid. Open, cancelled and reopened orders are left out."].filter(Boolean).join(" "),
  };
}

/**
 * The one way a customer's records are read. `storeId` must come from the
 * signed-in session. The customer must belong to that store exactly: a record
 * with no store on it belongs to nobody and is refused.
 */
export async function runCustomerLookup(
  tool: CustomerToolId,
  input: { storeId: string; customerId: string; args?: CustomerLookupArgs },
  sources: CustomerSources,
  now: Date,
): Promise<CustomerLookupResult> {
  const { storeId, customerId } = input;
  if (!storeId || typeof customerId !== "string" || !customerId || customerId.length > CUSTOMER_ID_MAX_CHARS) return { ok: false, reason: "not_this_store" };
  const customer = await sources.getCustomer(customerId, storeId);
  if (!customer || customer.id !== customerId || customer.storeId !== storeId) return { ok: false, reason: "not_this_store" };

  if (tool === "customer_credit") {
    const ledger = await sources.getLedger(storeId, customerId);
    // Belt and braces: an entry for another store or customer is never shown, whatever the ledger returned.
    const entries = ledger.entries.filter((entry) => entry.storeId === storeId && entry.customerId === customerId);
    return { ok: true, ...creditAnswer({ balance: ledger.balance, entries }, now) };
  }

  if (tool === "customer_purchases") {
    let window: PurchaseWindow = null;
    const period = input.args?.period;
    if (period) {
      // Sale records are kept for good, so a period may reach back as far as it likes.
      const resolved = resolvePeriod(period, storeDay(now), { anyAge: true });
      if (!resolved.ok) return { ok: false, reason: "bad_period", message: resolved.message };
      window = { from: resolved.from, to: resolved.to, words: periodWords(period, resolved) };
    }
    const records = await sources.salesForCustomer(storeId, customerId, { fromDay: window?.from, toDay: window?.to });
    if (!records) return { ok: false, reason: "unavailable" };
    const sales = records
      .filter((record) => record.storeId === storeId && record.customerId === customerId)
      .map(customerSale)
      .filter((sale): sale is CustomerSale => sale !== null);
    const answer = purchasesAnswer(sales, window, now);
    return { ok: true, answer, forModel: answer };
  }

  const paid = (await sources.ordersForCustomer(customerId, storeId))
    .filter((order) => order.customerId === customerId && order.storeId === storeId && order.status === "paid" && Boolean(order.completedAt) && Number.isFinite(Date.parse(order.completedAt!)) && (order.offerType === "cash" || order.offerType === "trade"))
    .sort((a, b) => Date.parse(b.completedAt!) - Date.parse(a.completedAt!));
  const shown = paid.slice(0, CUSTOMER_BUYBACK_ROWS);
  const rows: PaidBuyback[] = await Promise.all(
    shown.map(async (order) => ({
      completedAt: order.completedAt!,
      orderNumber: order.orderNumber,
      offerType: order.offerType!,
      amount: typeof order.purchaseAmount === "number" && Number.isFinite(order.purchaseAmount) ? order.purchaseAmount : 0,
      cards: await sources.cardCountForOrder(order.id).catch(() => 0),
    })),
  );
  const answer = buybacksAnswer(rows, paid.length - shown.length, now);
  return { ok: true, answer, forModel: answer };
}
