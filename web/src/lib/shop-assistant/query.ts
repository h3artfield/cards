import { classifyInventoryGame, unitValue } from "../inventory/analytics";
import { sellPrice } from "../inventory/sell-price";
import { SHELF_CONDITIONS, shelfConditionLabel, shelfConditionShort, shelfCustomerName } from "../inventory/shelf-row-edit";
import { inventoryChannelSplit, inventoryEffectiveQuantity, inventoryOnlineQuantity, isCatalogImportItem, isInventoryAvailable } from "../inventory/status";
import { STORE_TIME_ZONE, buildDailySales, saleEvents, stockDropKeys, storeDay, type DailySaleLine } from "../reports/daily-reports";
import type { InventoryItem } from "../types";
import { formatMoney, plural, shelfName, tidy } from "./format";
import { dayLabel, oldestReportDay, periodWords, readPeriodArgs, resolvePeriod } from "./period";
import type { ShopAnswer, ShopArgsResult, ShopPeriodArgs, ShopQueryArgs, ShopQueryCondition, ShopQueryOp, ShopSaleChannel, ShopSaleRow } from "./types";

/**
 * The query lookup: questions nobody wrote a tool for.
 *
 * The model fills in a form (which rows, grouped how, sorted how, how many).
 * It never writes an expression or a field path, and nothing it writes is
 * executed. Every field it may name is listed here; a name that is not on the
 * list is refused with a sentence saying what is allowed. A field that is not
 * on the list cannot be reached by any form, which is the whole safety story:
 * who added a row, staff notes, the change log, order and transaction ids,
 * image URLs and listing keys are simply not here.
 */

export const QUERY_MAX_CONDITIONS = 6;
export const QUERY_MAX_MEASURES = 3;
/** Cap on rows returned in one stock/sales query answer (tables stay readable). */
export const QUERY_MAX_LIMIT = 100;
export const QUERY_MAX_ONE_OF = 10;
export const QUERY_MAX_OFFSET = 5_000;
export const QUERY_TEXT_MAX = 80;
/** Rows read per query. A bigger store gets an answer that says it was cut. */
export const QUERY_MAX_ROWS_SCANNED = 50_000;
export const QUERY_HINT_VALUES = 8;

const DAY_MS = 24 * 60 * 60 * 1000;

type Kind = "text" | "money" | "count";

type FieldSpec<Row> = {
  kind: Kind;
  /** Column heading, and the word used in the title. */
  label: string;
  get: (row: Row) => string | number | null;
  /** Other spellings a text condition may match (a shelf's full name). */
  also?: (row: Row) => string[];
  /** How a text value is shown. Defaults to the value itself. */
  show?: (row: Row) => string;
  /** How it is shown in a list of rows, when that differs from the group name. */
  cell?: (row: Row) => string;
  /** The value in the SQL copy, when plain SQL needs it said differently (a blank where the form fills one in). */
  sqlGet?: (row: Row) => string | number | null;
};

type MeasureSpec<Row> = {
  kind: "money" | "count";
  label: string;
  of: (rows: Row[]) => number;
};

type Source<Row> = {
  fields: Record<string, FieldSpec<Row>>;
  measures: Record<string, MeasureSpec<Row>>;
  /** Columns of an ungrouped answer. Fields a condition or the sort names are added. */
  columns: string[];
  defaultSort: string;
  defaultMeasure: string;
};

const OPS_BY_KIND: Record<Kind, ShopQueryOp[]> = {
  text: ["is", "is_not", "contains", "one_of"],
  money: ["is", "is_not", "at_least", "at_most"],
  count: ["is", "is_not", "at_least", "at_most"],
};

const OP_WORDS: Record<ShopQueryOp, string> = {
  is: "is",
  is_not: "is not",
  contains: "contains",
  one_of: "is one of",
  at_least: "at least",
  at_most: "at most",
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Case, accents and punctuation are ignored when text is compared. */
export function normText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ── Condition, finish, language ─────────────────────────────────────────────

export type ListingCondition = {
  /** "Near Mint". The whole string when it was not recognised. */
  condition: string;
  finish: "Foil" | "Normal" | "";
  language: string;
  recognised: boolean;
};

/**
 * A TCGplayer condition is three things in one string: "Near Mint Foil -
 * Japanese" is a grade, a finish and a language. They are split here so each
 * can be asked about. A string that does not parse is kept whole, and counted.
 */
export function parseListingCondition(raw: string | undefined): ListingCondition {
  const text = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return { condition: "", finish: "", language: "", recognised: false };
  const dash = text.indexOf(" - ");
  const head = dash >= 0 ? text.slice(0, dash).trim() : text;
  const language = dash >= 0 ? text.slice(dash + 3).trim() : "";
  // Etched, rainbow, surge and the other foil treatments are all "Foil" here; holofoil and reverse holo are Pokémon's.
  const FOILS = /\b(?:(?:etched|surge|galaxy|textured|rainbow|cold|gold)[\s-]+foil|foil[\s-]+etched|reverse\s+holo(?:foil)?|holofoil|foil)\b/i;
  const foil = FOILS.test(head);
  const grade = head.replace(FOILS, "").replace(/\s+/g, " ").trim().toLowerCase();
  const known = SHELF_CONDITIONS.find((row) => row.label.toLowerCase() === grade || row.condition.toLowerCase() === grade);
  if (!known || (dash >= 0 && !language)) return { condition: text, finish: "", language: "", recognised: false };
  return { condition: known.label, finish: foil ? "Foil" : "Normal", language: language || "English", recognised: true };
}

function conditionOf(item: InventoryItem | undefined, fallback = ""): ListingCondition {
  if (item?.tcgplayerCondition?.trim()) return parseListingCondition(item.tcgplayerCondition);
  // A buyback or manual row has a grade and nothing else.
  const label = item ? shelfConditionLabel(item) : "";
  if (label) return { condition: label, finish: "", language: "", recognised: true };
  return parseListingCondition(fallback);
}

const FINISH_ALSO: Record<string, string[]> = { Normal: ["nonfoil", "non foil", "regular", "not foil"], Foil: ["foiled"] };

function conditionFields<Row>(read: (row: Row) => ListingCondition, cell: (row: Row) => string): Record<"condition" | "finish" | "language", FieldSpec<Row>> {
  return {
    condition: {
      kind: "text",
      label: "Condition",
      get: (r) => read(r).condition,
      also: (r) => [shelfConditionShort(read(r).condition)],
      cell,
    },
    finish: { kind: "text", label: "Finish", get: (r) => read(r).finish, also: (r) => FINISH_ALSO[read(r).finish] ?? [] },
    language: { kind: "text", label: "Language", get: (r) => read(r).language },
  };
}

// ── Stock ───────────────────────────────────────────────────────────────────

export type StockQueryRow = {
  item: InventoryItem;
  name: string;
  copies: number;
  price: number;
  /** Calendar day the listing first entered stock (store timezone), from ingestedAt ?? acquiredAt. */
  added: string;
  daysInStock: number | null;
  daysSinceSale: number | null;
  /** No sale of this listing is on record. `daysSinceSale` then counts from the day it came in. */
  neverSold: boolean;
};

/** In-stock catalog rows, the same ones the other stock lookups count. */
export function stockQueryRows(inventory: InventoryItem[], now: Date, options: { withBuybacks?: boolean } = {}): StockQueryRow[] {
  const rows: StockQueryRow[] = [];
  for (const item of inventory) {
    // Shelf stock is the catalog rows. A cost question also counts cards bought
    // over the counter that are still on hand, because that is where most costs are recorded.
    if (!isCatalogImportItem(item) && !(options.withBuybacks && isInventoryAvailable(item))) continue;
    const copies = inventoryEffectiveQuantity(item);
    if (copies <= 0) continue;
    const addedMs = Date.parse(item.ingestedAt ?? item.acquiredAt ?? "");
    const daysInStock = Number.isFinite(addedMs)
      ? Math.max(0, Math.floor((now.getTime() - addedMs) / DAY_MS))
      : null;
    const added = Number.isFinite(addedMs) ? storeDay(addedMs) : "";
    let lastSale = Number.NEGATIVE_INFINITY;
    for (const sale of saleEvents(item)) {
      const at = Date.parse(sale.at);
      if (Number.isFinite(at) && at > lastSale) lastSale = at;
    }
    rows.push({
      item,
      name: shelfCustomerName(item),
      copies,
      price: sellPrice(item),
      added,
      daysInStock,
      // Never sold: counted from the day it came in, so "no sale in 60 days" finds it.
      daysSinceSale: Number.isFinite(lastSale) ? Math.max(0, Math.floor((now.getTime() - lastSale) / DAY_MS)) : daysInStock,
      neverSold: !Number.isFinite(lastSale),
    });
  }
  return rows;
}

/** What was paid for one copy, when the row records it. A zero or missing cost is "not recorded", never free. */
function costOf(item: InventoryItem): number | null {
  return typeof item.purchasePrice === "number" && Number.isFinite(item.purchasePrice) && item.purchasePrice > 0 ? item.purchasePrice : null;
}
const costed = (rows: StockQueryRow[]) => rows.filter((row) => costOf(row.item) !== null);
const sumCost = (rows: StockQueryRow[]) => round2(costed(rows).reduce((sum, row) => sum + costOf(row.item)! * row.copies, 0));
const sumAtRegister = (rows: StockQueryRow[]) => round2(rows.reduce((sum, row) => sum + row.price * row.copies, 0));
/** The register's price less what was paid, for one copy. Null unless the card has both a recorded cost and a price. */
function marginOf(row: StockQueryRow): number | null {
  const cost = costOf(row.item);
  return cost === null || !(row.price > 0) ? null : round2(row.price - cost);
}
const priced = (rows: StockQueryRow[]) => costed(rows).filter((row) => row.price > 0);
const sumMargin = (rows: StockQueryRow[]) => round2(priced(rows).reduce((sum, row) => sum + marginOf(row)! * row.copies, 0));

export const STOCK_COST_FIELDS = ["cost", "margin", "paid_with"];
export const STOCK_COST_MEASURES = ["cost_total", "margin_total"];
export const NO_COST_REASON = "Costs are recorded when cards come in through a buyback or with a cost typed in when added.";

/** Whether a query asks about what was paid: as a condition, a sort, a grouping or a measure. */
export function asksAboutCost(args: ShopQueryArgs): boolean {
  return (
    args.where.some((condition) => STOCK_COST_FIELDS.includes(condition.field)) ||
    STOCK_COST_FIELDS.includes(args.sortBy) ||
    STOCK_COST_MEASURES.includes(args.sortBy) ||
    (args.groupBy !== undefined && STOCK_COST_FIELDS.includes(args.groupBy)) ||
    args.measures.some((measure) => STOCK_COST_MEASURES.includes(measure))
  );
}

function typeLabel(item: InventoryItem | undefined): string {
  return item?.itemType === "graded" ? "Graded" : item?.itemType === "raw" ? "Raw" : "";
}

const sumCopies = (rows: StockQueryRow[]) => rows.reduce((sum, row) => sum + row.copies, 0);
// The Inventory report's own price order, so a total here is that report's number by construction.
const sumValue = (rows: StockQueryRow[]) => round2(rows.reduce((sum, row) => sum + unitValue(row.item) * row.copies, 0));

const STOCK: Source<StockQueryRow> = {
  fields: {
    name: { kind: "text", label: "Card", get: (r) => r.name },
    set: { kind: "text", label: "Set", get: (r) => r.item.setName?.trim() ?? "" },
    game: { kind: "text", label: "Game", get: (r) => classifyInventoryGame(r.item) },
    rarity: { kind: "text", label: "Rarity", get: (r) => r.item.rarity?.trim() ?? "" },
    ...conditionFields<StockQueryRow>((r) => conditionOf(r.item), (r) => shelfConditionShort(shelfConditionLabel(r.item)) || "(none)"),
    type: { kind: "text", label: "Type", get: (r) => typeLabel(r.item) },
    shelf: {
      kind: "text",
      label: "Shelf",
      get: (r) => r.item.shelfLocation?.trim() ?? "",
      also: (r) => (r.item.shelfLocation?.trim() ? [shelfName(r.item.shelfLocation.trim())] : []),
      show: (r) => (r.item.shelfLocation?.trim() ? shelfName(r.item.shelfLocation.trim()) : "No location"),
    },
    price: { kind: "money", label: "Price", get: (r) => r.price },
    market: { kind: "money", label: "Market", get: (r) => r.item.tcgMarketPrice ?? r.item.marketPrice ?? null },
    copies: { kind: "count", label: "Qty", get: (r) => r.copies },
    in_store: {
      kind: "count",
      label: "In store",
      get: (r) => inventoryChannelSplit(r.item)?.inStore ?? Math.max(0, r.copies - inventoryOnlineQuantity(r.item)),
    },
    online: { kind: "count", label: "Online", get: (r) => inventoryOnlineQuantity(r.item) },
    // What the store paid for one copy, where that was recorded. Open to all staff (owner decision, Nov 17).
    cost: { kind: "money", label: "Cost", get: (r) => costOf(r.item) },
    margin: {
      kind: "money",
      label: "Margin",
      // No margin without both halves: a card with no shelf price yet is not "losing" its whole cost.
      get: (r) => marginOf(r),
    },
    // Only a buyback records how it was paid. A cost typed in on a manual add says "trade" whatever happened.
    paid_with: {
      kind: "text",
      label: "Paid with",
      get: (r) => (isCatalogImportItem(r.item) || costOf(r.item) === null ? "" : r.item.purchaseType === "trade" ? "Store credit" : r.item.purchaseType === "cash" ? "Cash" : ""),
      also: (r) => (r.item.purchaseType === "trade" ? ["trade", "credit", "trade credit"] : []),
    },
    days_in_stock: { kind: "count", label: "Days in stock", get: (r) => r.daysInStock },
    // Calendar day the listing entered stock (ingestedAt, else acquiredAt). Sort/filter for "when inputted".
    added: { kind: "text", label: "Added", get: (r) => r.added },
    // In the form, a card that never sold counts from the day it came in, so "no sale in 60 days" finds it.
    // In SQL that would make "IS NULL" silently find nothing, so the copy leaves it blank and has listing_has_sold.
    days_since_sale: { kind: "count", label: "Days since a sale", get: (r) => r.daysSinceSale, sqlGet: (r) => (r.neverSold ? null : r.daysSinceSale) },
  },
  measures: {
    copies: { kind: "count", label: "Copies", of: sumCopies },
    titles: { kind: "count", label: "Listings", of: (rows) => rows.length },
    value: { kind: "money", label: "Value", of: sumValue },
    avg_price: {
      kind: "money",
      label: "Avg price",
      of: (rows) => {
        const copies = sumCopies(rows);
        return copies ? round2(sumValue(rows) / copies) : 0;
      },
    },
    // All three use the Inventory report's price, like the total, so an average never falls outside its own high and low.
    cost_total: { kind: "money", label: "Cost", of: (rows) => sumCost(rows) },
    margin_total: { kind: "money", label: "Margin", of: (rows) => sumMargin(rows) },
    max_price: { kind: "money", label: "Highest price", of: (rows) => rows.reduce((max, row) => Math.max(max, unitValue(row.item)), 0) },
    min_price: {
      kind: "money",
      label: "Lowest price",
      of: (rows) => (rows.length ? rows.reduce((min, row) => Math.min(min, unitValue(row.item)), Number.POSITIVE_INFINITY) : 0),
    },
  },
  columns: ["name", "set", "condition", "copies", "price", "shelf", "added"],
  defaultSort: "price",
  defaultMeasure: "copies",
};

// ── Sales ───────────────────────────────────────────────────────────────────

/**
 * A sale, from the store's permanent sale records. `item` is the card as it
 * was when it sold (a snapshot on the record), not the inventory row as it is
 * now, so history reads the same after a card is edited or deleted.
 */
export type SalesQueryRow = { line: DailySaleLine; item: InventoryItem | undefined; shopDay: string; inferred: boolean; channel: ShopSaleChannel };

const CHANNEL_WORDS: Record<ShopSaleChannel, { label: string; also: string[] }> = {
  in_store: { label: "In store", also: ["in_store", "store", "shop", "counter", "register"] },
  // Everything that is not the counter is "online" when asked that way; each keeps its own name when grouped.
  shopify: { label: "Shopify", also: ["online", "web", "website", "online store"] },
  ebay: { label: "eBay", also: ["online"] },
  tcgplayer: { label: "TCGplayer", also: ["online", "tcg player"] },
  other: { label: "Other", also: [] },
};

/** Turns the loaded sale records into rows. Nothing about who bought a card is on a loaded record to begin with. */
export function salesQueryRows(sales: ShopSaleRow[]): SalesQueryRow[] {
  return sales.map((sale) => {
    const item = {
      id: sale.inventoryItemId,
      displayName: sale.name,
      productLine: sale.productLine,
      category: sale.category,
      rarity: sale.rarity,
      itemType: sale.itemType,
    } as InventoryItem;
    return {
      line: {
        inventoryItemId: sale.inventoryItemId,
        // The same name the Daily report shows: the product's own name when the record has it.
        name: shelfCustomerName({ displayName: sale.name, productName: sale.productName }),
        setName: sale.setName ?? "",
        condition: sale.condition ?? "",
        location: sale.shelfLocation ?? "",
        quantity: sale.quantity,
        unitPrice: sale.unitPrice,
        channel: sale.channel === "in_store" ? "in_store" : sale.channel === "ebay" || sale.channel === "tcgplayer" ? sale.channel : "shopify",
        at: sale.at,
      },
      item,
      shopDay: sale.shopDay,
      inferred: sale.inferred,
      channel: sale.channel,
    };
  });
}

const weekdayName = new Intl.DateTimeFormat("en-US", { timeZone: STORE_TIME_ZONE, weekday: "long" });

const sumUnits = (rows: SalesQueryRow[]) => rows.reduce((sum, row) => sum + row.line.quantity, 0);
const sumRevenue = (rows: SalesQueryRow[]) => round2(rows.reduce((sum, row) => sum + row.line.quantity * row.line.unitPrice, 0));

const SALES: Source<SalesQueryRow> = {
  fields: {
    day: { kind: "text", label: "Day", get: (r) => r.shopDay },
    month: { kind: "text", label: "Month", get: (r) => r.shopDay.slice(0, 7) },
    year: { kind: "text", label: "Year", get: (r) => r.shopDay.slice(0, 4) },
    weekday: { kind: "text", label: "Weekday", get: (r) => weekdayName.format(new Date(r.line.at)) },
    name: { kind: "text", label: "Card", get: (r) => r.line.name },
    set: { kind: "text", label: "Set", get: (r) => r.line.setName.trim() },
    game: { kind: "text", label: "Game", get: (r) => (r.item ? classifyInventoryGame(r.item) : "") },
    rarity: { kind: "text", label: "Rarity", get: (r) => r.item?.rarity?.trim() ?? "" },
    ...conditionFields<SalesQueryRow>((r) => parseListingCondition(r.line.condition), (r) => shelfConditionShort(r.line.condition) || "(none)"),
    type: { kind: "text", label: "Type", get: (r) => typeLabel(r.item) },
    shelf: {
      kind: "text",
      label: "Shelf",
      get: (r) => r.line.location.trim(),
      also: (r) => (r.line.location.trim() ? [shelfName(r.line.location.trim())] : []),
      show: (r) => (r.line.location.trim() ? shelfName(r.line.location.trim()) : "No location"),
    },
    channel: {
      kind: "text",
      label: "Where",
      get: (r) => CHANNEL_WORDS[r.channel].label,
      also: (r) => CHANNEL_WORDS[r.channel].also,
    },
    // An online sale with no order behind it was worked out from a drop in stock, at a guessed price.
    recorded: {
      kind: "text",
      label: "Recorded as",
      get: (r) => (r.inferred ? "Worked out from stock" : "Sale"),
      also: (r) => (r.inferred ? ["inferred", "guessed", "estimated", "stock drop"] : ["order", "ticket", "actual", "real"]),
    },
    quantity: { kind: "count", label: "Qty", get: (r) => r.line.quantity },
    unit_price: { kind: "money", label: "Each", get: (r) => r.line.unitPrice },
  },
  measures: {
    units: { kind: "count", label: "Cards", of: sumUnits },
    revenue: { kind: "money", label: "Revenue", of: sumRevenue },
    sales: { kind: "count", label: "Sales", of: (rows) => rows.length },
    avg_price: {
      kind: "money",
      label: "Avg each",
      of: (rows) => {
        const units = sumUnits(rows);
        return units ? round2(sumRevenue(rows) / units) : 0;
      },
    },
  },
  columns: ["day", "name", "set", "condition", "quantity", "unit_price", "channel"],
  defaultSort: "day",
  defaultMeasure: "revenue",
};

/** One table of the SQL snapshot: column names with their SQL types, and the rows. */
export type SnapshotTable = { name: string; columns: Array<{ name: string; type: "TEXT" | "REAL" | "INTEGER" }>; rows: Array<Array<string | number | null>> };

/** `set` is a word SQL keeps for itself, so that one column is `set_name`. Every other column is the field's own name. */
const columnName = (field: string) => (field === "set" ? "set_name" : field);

/**
 * A table for the SQL snapshot, built from the very same field list the form
 * uses. A column exists only if it is a field here, so the snapshot cannot
 * hold anything the form cannot name. `extra` adds computed columns.
 */
function snapshotOf<Row>(
  name: string,
  source: Source<Row>,
  rows: Row[],
  extra: Array<{ name: string; type: "REAL" | "INTEGER"; get: (row: Row) => number | null }>,
): SnapshotTable {
  const fields = Object.entries(source.fields);
  return {
    name,
    columns: [
      ...fields.map(([key, spec]) => ({ name: columnName(key), type: spec.kind === "text" ? ("TEXT" as const) : spec.kind === "money" ? ("REAL" as const) : ("INTEGER" as const) })),
      ...extra.map(({ name: column, type }) => ({ name: column, type })),
    ],
    rows: rows.map((row) => [
      ...fields.map(([, spec]) => {
        const value = (spec.sqlGet ?? spec.get)(row);
        return value === "" ? null : value;
      }),
      ...extra.map((column) => column.get(row)),
    ]),
  };
}

export const SNAPSHOT_MAX_STOCK_ROWS = 50_000;
export const SNAPSHOT_MAX_SALE_ROWS = 200_000;

/** The two tables a SQL question may read: what is in stock now, and every recorded sale. */
export function buildSqlSnapshot(inventory: InventoryItem[], sales: ShopSaleRow[], now: Date): { tables: SnapshotTable[]; cut: boolean } {
  const stock = stockQueryRows(inventory, now);
  const sold = salesQueryRows(sales);
  return {
    tables: [
      snapshotOf("stock", STOCK, stock.slice(0, SNAPSHOT_MAX_STOCK_ROWS), [
        { name: "value", type: "REAL", get: (row) => round2(unitValue(row.item) * row.copies) },
        { name: "listing_has_sold", type: "INTEGER", get: (row) => (row.neverSold ? 0 : 1) },
      ]),
      snapshotOf("sales", SALES, sold.slice(0, SNAPSHOT_MAX_SALE_ROWS), [{ name: "revenue", type: "REAL", get: (row) => round2(row.line.quantity * row.line.unitPrice) }]),
    ],
    cut: stock.length > SNAPSHOT_MAX_STOCK_ROWS || sold.length > SNAPSHOT_MAX_SALE_ROWS,
  };
}

export const STOCK_QUERY_FIELDS = Object.keys(STOCK.fields);
export const STOCK_QUERY_MEASURES = Object.keys(STOCK.measures);
export const SALES_QUERY_FIELDS = Object.keys(SALES.fields);
export const SALES_QUERY_MEASURES = Object.keys(SALES.measures);
export const QUERY_OPS: ShopQueryOp[] = ["is", "is_not", "contains", "one_of", "at_least", "at_most"];

// ── Reading the form ────────────────────────────────────────────────────────

function fail<T>(error: string): ShopArgsResult<T> {
  return { ok: false, error };
}

function list(names: string[]): string {
  return names.join(", ");
}

function readNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

function readText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = tidy(raw);
  return text && text.length <= QUERY_TEXT_MAX && normText(text) ? text : null;
}

function readCondition<Row>(source: Source<Row>, raw: unknown, index: number): ShopArgsResult<ShopQueryCondition> {
  const where = `Condition ${index + 1}`;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail(`${where} must be {field, op, value}`);
  const input = raw as Record<string, unknown>;
  const field = typeof input.field === "string" ? input.field : "";
  const spec = Object.hasOwn(source.fields, field) ? source.fields[field] : undefined;
  if (!spec) return fail(`${where}: "${String(input.field).slice(0, 40)}" is not a field. Fields: ${list(Object.keys(source.fields))}`);
  const allowed = OPS_BY_KIND[spec.kind];
  const op = allowed.find((candidate) => candidate === input.op);
  if (!op) return fail(`${where}: ${field} takes ${list(allowed)}`);

  if (spec.kind !== "text") {
    const value = readNumber(input.value);
    if (value === null || value < 0) return fail(`${where}: ${field} needs a number that is not negative`);
    return { ok: true, args: { field, op, value } };
  }
  if (op === "one_of") {
    const values = Array.isArray(input.value) ? input.value.map(readText) : [];
    if (!values.length || values.length > QUERY_MAX_ONE_OF || values.some((value) => value === null)) {
      return fail(`${where}: one_of needs a list of 1 to ${QUERY_MAX_ONE_OF} words`);
    }
    return { ok: true, args: { field, op, value: values as string[] } };
  }
  const value = readText(input.value);
  if (value === null) return fail(`${where}: ${field} needs some text, at most ${QUERY_TEXT_MAX} characters`);
  return { ok: true, args: { field, op, value } };
}

function readQuery<Row>(source: Source<Row>, input: Record<string, unknown>): ShopArgsResult<ShopQueryArgs> {
  const rawWhere = input.where === undefined || input.where === null ? [] : input.where;
  if (!Array.isArray(rawWhere)) return fail("where must be a list of conditions");
  if (rawWhere.length > QUERY_MAX_CONDITIONS) return fail(`at most ${QUERY_MAX_CONDITIONS} conditions`);
  const where: ShopQueryCondition[] = [];
  for (const [index, raw] of rawWhere.entries()) {
    const condition = readCondition(source, raw, index);
    if (!condition.ok) return condition;
    where.push(condition.args);
  }

  let groupBy: string | undefined;
  if (input.groupBy !== undefined && input.groupBy !== null && input.groupBy !== "") {
    const groupable = Object.keys(source.fields).filter((key) => source.fields[key]!.kind === "text");
    if (typeof input.groupBy !== "string" || !groupable.includes(input.groupBy)) {
      return fail(`groupBy must be one of: ${list(groupable)}`);
    }
    groupBy = input.groupBy;
  }

  const measureNames = Object.keys(source.measures);
  let measures: string[] = [];
  if (groupBy) {
    const rawMeasures = input.measures === undefined || input.measures === null ? [] : input.measures;
    if (!Array.isArray(rawMeasures)) return fail(`measures must be a list from: ${list(measureNames)}`);
    for (const raw of rawMeasures) {
      if (typeof raw !== "string" || !measureNames.includes(raw)) {
        return fail(`"${String(raw).slice(0, 40)}" is not a measure. Measures: ${list(measureNames)}`);
      }
      if (!measures.includes(raw)) measures.push(raw);
    }
    if (measures.length > QUERY_MAX_MEASURES) return fail(`at most ${QUERY_MAX_MEASURES} measures`);
    if (!measures.length) measures = [source.defaultMeasure];
  }

  let sortBy: string;
  if (input.sortBy === undefined || input.sortBy === null || input.sortBy === "") {
    sortBy = groupBy ? measures[0]! : source.defaultSort;
  } else if (typeof input.sortBy !== "string") {
    return fail("sortBy must be a field or a measure");
  } else if (groupBy) {
    if (input.sortBy === groupBy || measures.includes(input.sortBy)) sortBy = input.sortBy;
    else if (measureNames.includes(input.sortBy) && measures.length < QUERY_MAX_MEASURES) {
      measures.push(input.sortBy);
      sortBy = input.sortBy;
    } else return fail(`when grouped, sortBy must be ${groupBy} or one of the measures: ${list(measureNames)}`);
  } else if (Object.hasOwn(source.fields, input.sortBy)) {
    sortBy = input.sortBy;
  } else return fail(`sortBy must be one of: ${list(Object.keys(source.fields))}`);

  const sortsText = !groupBy ? source.fields[sortBy]!.kind === "text" : sortBy === groupBy;
  const direction =
    input.direction === "asc" || input.direction === "desc"
      ? input.direction
      : sortsText && sortBy !== "day"
        ? "asc"
        : "desc";
  const rawLimit = typeof input.limit === "number" && Number.isFinite(input.limit) ? Math.trunc(input.limit) : 10;
  const limit = Math.min(QUERY_MAX_LIMIT, Math.max(1, rawLimit));
  const rawOffset =
    typeof input.offset === "number" && Number.isFinite(input.offset) ? Math.trunc(input.offset) : 0;
  const offset = Math.min(QUERY_MAX_OFFSET, Math.max(0, rawOffset));
  return { ok: true, args: { where, groupBy, measures, sortBy, direction, limit, offset } };
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

export function readStockQueryArgs(raw: unknown): ShopArgsResult<ShopQueryArgs> {
  return readQuery(STOCK, asRecord(raw));
}

export function readSalesQueryArgs(raw: unknown): ShopArgsResult<ShopPeriodArgs & ShopQueryArgs> {
  const input = asRecord(raw);
  const period = readPeriodArgs(input);
  if (!period.ok) return period;
  const query = readQuery(SALES, input);
  if (!query.ok) return query;
  return { ok: true, args: { ...period.args, ...query.args } };
}

// ── Running it ──────────────────────────────────────────────────────────────

function candidates<Row>(spec: FieldSpec<Row>, row: Row): string[] {
  const value = spec.get(row);
  return [String(value ?? ""), ...(spec.also?.(row) ?? [])].map(normText);
}

function holds<Row>(source: Source<Row>, condition: ShopQueryCondition, row: Row): boolean {
  const spec = source.fields[condition.field]!;
  if (spec.kind === "text") {
    const have = candidates(spec, row);
    const wants = (Array.isArray(condition.value) ? condition.value : [String(condition.value)]).map(normText);
    switch (condition.op) {
      case "is":
      case "one_of":
        return wants.some((want) => have.includes(want));
      case "is_not":
        return !wants.some((want) => have.includes(want));
      case "contains":
        return wants.some((want) => have.some((value) => value.includes(want)));
      default:
        return false;
    }
  }
  const value = spec.get(row);
  const want = condition.value as number;
  if (typeof value !== "number") return condition.op === "is_not";
  switch (condition.op) {
    case "is":
      return Math.abs(value - want) < 0.005;
    case "is_not":
      return Math.abs(value - want) >= 0.005;
    case "at_least":
      return value >= want - 0.005;
    case "at_most":
      return value <= want + 0.005;
    default:
      return false;
  }
}

function showValue<Row>(spec: FieldSpec<Row>, row: Row): string {
  if (spec.show) return spec.show(row);
  const value = spec.get(row);
  if (value === null || value === "") return spec.kind === "text" ? "(none)" : "—";
  if (spec.kind === "money") return formatMoney(value as number);
  return String(value);
}

function showMeasure(kind: "money" | "count", value: number): string {
  return kind === "money" ? formatMoney(value) : String(value);
}

function conditionWords<Row>(source: Source<Row>, condition: ShopQueryCondition): string {
  const spec = source.fields[condition.field]!;
  const value = Array.isArray(condition.value)
    ? condition.value.join(" / ")
    : spec.kind === "money"
      ? formatMoney(condition.value as number)
      : String(condition.value);
  return `${spec.label.toLowerCase()} ${OP_WORDS[condition.op]} ${value}`;
}

/** How alike two tidied strings are, cheaply: shared words, then shared prefix. */
function likeness(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a.includes(b) || b.includes(a)) return 100;
  const wordsA = new Set(a.split(" "));
  let shared = 0;
  for (const word of b.split(" ")) if (wordsA.has(word)) shared += 1;
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  return shared * 10 + Math.min(prefix, 9);
}

/**
 * When a text condition matches nothing on its own, the real values closest
 * to what was asked. A wrong set name or shelf is the usual way a query comes
 * back empty, and showing the real spellings lets the model fix it.
 */
function missHints<Row>(source: Source<Row>, where: ShopQueryCondition[], all: Row[]): string[] {
  const hints: string[] = [];
  for (const condition of where) {
    const spec = source.fields[condition.field]!;
    if (spec.kind !== "text" || condition.op === "is_not") continue;
    if (all.some((row) => holds(source, condition, row))) continue;
    const wants = (Array.isArray(condition.value) ? condition.value : [String(condition.value)]).map(normText);
    const counts = new Map<string, number>();
    for (const row of all) {
      const shown = spec.show ? spec.show(row) : String(spec.get(row) ?? "");
      if (shown && shown !== "No location") counts.set(shown, (counts.get(shown) ?? 0) + 1);
    }
    const scored = [...counts.entries()]
      .map(([value, count]) => ({ value, count, score: Math.max(...wants.map((want) => likeness(normText(value), want))) }))
      .sort((a, b) => b.score - a.score || b.count - a.count || a.value.localeCompare(b.value));
    const close = scored.filter((entry) => entry.score > 0);
    // Nothing alike: show the commonest real values rather than pretend any is close.
    const ranked = (close.length ? close : [...scored].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)))
      .slice(0, QUERY_HINT_VALUES)
      .map((entry) => entry.value);
    const asked = Array.isArray(condition.value) ? condition.value.join(" / ") : String(condition.value);
    hints.push(
      ranked.length
        ? `Nothing has ${spec.label.toLowerCase()} "${asked}". ${close.length ? "Closest" : "Values that exist"}: ${ranked.join("; ")}.`
        : `Nothing has a ${spec.label.toLowerCase()} recorded.`,
    );
  }
  return hints;
}

function compare(a: string | number | null, b: string | number | null): number {
  if (a === null || a === "") return b === null || b === "" ? 0 : 1; // blanks last, either direction
  if (b === null || b === "") return -1;
  return typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b));
}

type QueryResult = {
  columns: string[];
  rows: string[][];
  matched: number;
  /** Groups, when grouped. */
  groups?: number;
  hints: string[];
  cut: boolean;
};

function runQuery<Row>(source: Source<Row>, allRows: Row[], args: ShopQueryArgs, tieBreak: (row: Row) => string): { result: QueryResult; matching: Row[] } {
  const cut = allRows.length > QUERY_MAX_ROWS_SCANNED;
  const all = cut ? allRows.slice(0, QUERY_MAX_ROWS_SCANNED) : allRows;
  const matching = all.filter((row) => args.where.every((condition) => holds(source, condition, row)));
  const hints = matching.length ? [] : missHints(source, args.where, all);
  const sign = args.direction === "asc" ? 1 : -1;

  if (args.groupBy) {
    const spec = source.fields[args.groupBy]!;
    const groups = new Map<string, Row[]>();
    for (const row of matching) {
      const key = showValue(spec, row);
      const group = groups.get(key);
      if (group) group.push(row);
      else groups.set(key, [row]);
    }
    const measured = [...groups.entries()].map(([key, rows]) => ({
      key,
      values: args.measures.map((name) => source.measures[name]!.of(rows)),
    }));
    const sortIndex = args.measures.indexOf(args.sortBy);
    measured.sort((a, b) => {
      const order = sortIndex >= 0 ? a.values[sortIndex]! - b.values[sortIndex]! : a.key.localeCompare(b.key);
      return sign * order || a.key.localeCompare(b.key);
    });
    const start = args.offset ?? 0;
    return {
      matching,
      result: {
        columns: [spec.label, ...args.measures.map((name) => source.measures[name]!.label)],
        rows: measured
          .slice(start, start + args.limit)
          .map((group) => [group.key, ...group.values.map((value, i) => showMeasure(source.measures[args.measures[i]!]!.kind, value))]),
        matched: matching.length,
        groups: measured.length,
        hints,
        cut,
      },
    };
  }

  const sortSpec = source.fields[args.sortBy]!;
  const sorted = [...matching].sort((a, b) => {
    const va = sortSpec.get(a);
    const vb = sortSpec.get(b);
    const blankA = va === null || va === "";
    const blankB = vb === null || vb === "";
    if (blankA || blankB) return compare(va, vb);
    return sign * compare(va, vb) || tieBreak(a).localeCompare(tieBreak(b));
  });
  const columns = [...source.columns];
  for (const name of [...args.where.map((condition) => condition.field), args.sortBy]) {
    if (!columns.includes(name)) columns.push(name);
  }
  const start = args.offset ?? 0;
  return {
    matching,
    result: {
      columns: columns.map((name) => source.fields[name]!.label),
      rows: sorted
        .slice(start, start + args.limit)
        .map((row) => columns.map((name) => source.fields[name]!.cell?.(row) ?? showValue(source.fields[name]!, row))),
      matched: matching.length,
      hints,
      cut,
    },
  };
}

function titleFor<Row>(source: Source<Row>, lead: string, args: ShopQueryArgs): string {
  const conditions = args.where.map((condition) => conditionWords(source, condition)).join(", ");
  const grouped = args.groupBy ? ` · by ${source.fields[args.groupBy]!.label.toLowerCase()}` : "";
  return `${lead}${conditions ? `: ${conditions}` : ""}${grouped}`;
}

function shownNote(result: QueryResult, args: ShopQueryArgs, what: string): string {
  const total = result.groups ?? result.matched;
  const sortLabel = args.sortBy;
  const offset = args.offset ?? 0;
  if (total <= result.rows.length && offset === 0) return "";
  const from = offset + 1;
  const to = offset + result.rows.length;
  const window =
    result.rows.length === 0
      ? `Showing none of ${total}`
      : offset > 0
        ? `Showing ${from}–${to} of ${total}`
        : `Showing ${result.rows.length} of ${total}`;
  return `${window} ${what}, by ${sortLabel.replace(/_/g, " ")}, ${args.direction === "asc" ? "lowest first" : "highest first"}.`;
}

/** "Which mythics over $20 do we have, by set?" */
export function stockQueryAnswer(inventory: InventoryItem[], args: ShopQueryArgs, now: Date): ShopAnswer {
  const base = {
    title: titleFor(STOCK, "Stock", args),
    href: "/admin/reports?section=inventory",
    hrefLabel: "Open Inventory",
    asOf: now.toISOString(),
  };

  // A question about cost or margin can only be about cards whose cost was
  // recorded. It is answered for those and says how many that is, first. It
  // never fills the gap from market price or a buy estimate.
  const aboutCost = asksAboutCost(args);
  const inScope = stockQueryRows(inventory, now, { withBuybacks: aboutCost });
  const all = aboutCost ? costed(inScope) : inScope;
  if (aboutCost && !all.length) {
    return {
      ...base,
      lines: [
        inScope.length
          ? `None of the ${plural(inScope.length, "card", "cards")} in stock has a recorded cost, so there is no cost or margin to work out.`
          : "Nothing is in stock, so there is no cost or margin to work out.",
        NO_COST_REASON,
      ],
    };
  }
  const { result, matching } = runQuery(STOCK, all, args, (row) => `${row.name}\u0000${row.item.id}`);
  const costLead = aboutCost
    ? `For the ${plural(all.length, "listing", "listings")} with a recorded cost (of ${inScope.length.toLocaleString("en-US")} in stock):`
    : "";
  if (!matching.length) {
    return { ...base, lines: [...(costLead ? [costLead] : []), "Nothing in stock matches that.", ...result.hints] };
  }
  const copies = sumCopies(matching);
  const unpriced = aboutCost ? matching.length - priced(matching).length : 0;
  const lines = aboutCost
    ? [
        costLead,
        `${plural(matching.length, "listing matches", "listings match")}, ${plural(copies, "copy", "copies")}: cost ${formatMoney(sumCost(matching))}, ${formatMoney(sumAtRegister(matching))} at the register's prices, margin ${formatMoney(sumMargin(matching))}${unpriced ? ` on the ${plural(matching.length - unpriced, "listing", "listings")} that ${matching.length - unpriced === 1 ? "has" : "have"} a price` : ""}.`,
      ]
    : [
        `${plural(matching.length, "listing matches", "listings match")}, ${plural(copies, "copy", "copies")}, ${formatMoney(sumValue(matching))} as the Inventory report counts it.`,
      ];
  const boughtIn = matching.filter((row) => !isCatalogImportItem(row.item)).length;
  const odd = matching.filter((row) => row.item.tcgplayerCondition?.trim() && !conditionOf(row.item).recognised).length;
  if (result.groups !== undefined) lines.push(`${plural(result.groups, "group", "groups")} by ${STOCK.fields[args.groupBy!]!.label.toLowerCase()}.`);
  return {
    ...base,
    lines,
    columns: result.columns,
    rows: result.rows,
    note: [
      "Price is what the register charges for one copy. Value, totals, and average, highest and lowest price are as the Inventory report counts them. Each printing and condition is its own listing.",
      aboutCost
        ? `Cost is what the store paid for one copy; margin is the register's price less that. Cards with no recorded cost are left out, not counted as free.${unpriced ? ` ${plural(unpriced, "card with a cost has", "cards with a cost have")} no price yet, so no margin is given for ${unpriced === 1 ? "it" : "them"}.` : ""} ${NO_COST_REASON}${boughtIn ? ` Counted: shelf listings and ${plural(boughtIn, "card", "cards")} bought over the counter and still on hand.` : " Counted: shelf listings."}`
        : "",
      odd ? `${plural(odd, "listing has", "listings have")} a condition that was not recognised.` : "",
      shownNote(result, args, result.groups !== undefined ? "groups" : "listings"),
      result.cut ? `Only the first ${QUERY_MAX_ROWS_SCANNED} listings were read.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/**
 * "What did we sell online last week, by set?" and, because it reads the
 * store's permanent sale records, "how did this month compare with last year?"
 *
 * `inventory` is only for a cross-check: for days the Daily report still
 * covers, the two must give the same totals. If they ever do not, the answer
 * says so instead of quietly showing a different number.
 */
export function salesQueryAnswer(sales: ShopSaleRow[], inventory: InventoryItem[], args: ShopPeriodArgs & ShopQueryArgs, now: Date): ShopAnswer {
  const asOf = now.toISOString();
  const today = storeDay(now);
  const period = resolvePeriod(args, today, { anyAge: true });
  if (!period.ok) return { title: "Sales", lines: [period.message], asOf };
  const words = periodWords(args, period);
  const everything = salesQueryRows(sales).filter((row) => !row.inferred);
  const all = everything.filter((row) => row.shopDay >= period.from && row.shopDay <= period.to);
  const { result, matching } = runQuery(SALES, all, args, (row) => `${row.line.at}\u0000${row.line.name}\u0000${row.line.inventoryItemId}`);
  const base = {
    title: titleFor(SALES, `Sales, ${period.label}`, args),
    href: `/admin/reports?section=daily&day=${period.to}`,
    hrefLabel: "Open Daily report",
    asOf,
  };

  // The records only go back so far. A period that starts before them is answered, and says where the records begin.
  const earliest = everything.reduce((min, row) => (row.shopDay < min ? row.shopDay : min), "9999-99-99");
  const startsBefore = everything.length > 0 && period.from < earliest ? `Sale records start on ${dayLabel(earliest)}, ${earliest.slice(0, 4)}; nothing earlier is on file.` : "";

  // Where the Daily report still covers the whole period, its total is checked against these records.
  let disagreement = "";
  if (period.from >= oldestReportDay(today)) {
    const daily = buildDailySales(inventory, stockDropKeys(sales)).filter((day) => day.date >= period.from && day.date <= period.to);
    const dailyUnits = daily.reduce((sum, day) => sum + day.sales.units, 0);
    const dailyRevenue = round2(daily.reduce((sum, day) => sum + day.sales.lines.reduce((s, line) => s + line.quantity * line.unitPrice, 0), 0));
    if (dailyUnits !== sumUnits(all) || Math.abs(dailyRevenue - sumRevenue(all)) >= 0.005) {
      disagreement = `Check this: the Daily report counts ${plural(dailyUnits, "card", "cards")} and ${formatMoney(dailyRevenue)} for these days, and the sale records count ${plural(sumUnits(all), "card", "cards")} and ${formatMoney(sumRevenue(all))}. The two should match.`;
    }
  }

  if (!matching.length) {
    return {
      ...base,
      lines: [all.length ? `No sales ${words} match that.` : `No sales ${words}.`, ...(all.length ? result.hints : []), ...[startsBefore, disagreement].filter(Boolean)],
    };
  }
  const lines = [`${plural(sumUnits(matching), "card", "cards")} sold ${words}, ${formatMoney(sumRevenue(matching))}, in ${plural(matching.length, "sale", "sales")}.`];
  if (result.groups !== undefined) lines.push(`${plural(result.groups, "group", "groups")} by ${SALES.fields[args.groupBy!]!.label.toLowerCase()}.`);
  if (disagreement) lines.push(disagreement);
  return {
    ...base,
    lines,
    columns: result.columns,
    rows: result.rows,
    note: [
      "Counted from the store's sale records. A Shopify stock drop with no order is not a sale.",
      startsBefore,
      shownNote(result, args, result.groups !== undefined ? "groups" : "sales"),
      result.cut ? `Only the first ${QUERY_MAX_ROWS_SCANNED} sales were read.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}
