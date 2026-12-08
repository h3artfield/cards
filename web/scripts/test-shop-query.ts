/**
 * The query lookup: stock_query and sales_query. An invented store; no
 * Firestore, no OpenAI.
 *
 *   npx tsx scripts/test-shop-query.ts
 */
import { aimAtCost, runAgentTurn } from "../src/lib/shop-assistant/agent";
import { agentToolDefinitions } from "../src/lib/shop-assistant/agent-tools";
import { buildChooserPrompt } from "../src/lib/shop-assistant/choose";
import { createShopDataLoader } from "../src/lib/shop-assistant/load";
import type { AgentModel, AgentModelReply, AgentModelRequest } from "../src/lib/shop-assistant/openai-tools";
import {
  QUERY_MAX_LIMIT,
  SALES_QUERY_FIELDS,
  STOCK_QUERY_FIELDS,
  asksAboutCost,
  normText,
  parseListingCondition,
  readSalesQueryArgs,
  readStockQueryArgs,
  salesQueryAnswer,
  stockQueryAnswer,
} from "../src/lib/shop-assistant/query";
import { computeInventoryAnalytics } from "../src/lib/inventory/analytics";
import { isCatalogImportItem } from "../src/lib/inventory/status";
import { getShopTool, listChooserTools, listShopTools } from "../src/lib/shop-assistant/registry";
import { salesInPeriod } from "../src/lib/shop-assistant/tools/sales-breakdown";
import { saleRow, type StoredSale } from "../src/lib/shop-assistant/load";
import type { ShopAnswer, ShopSaleRow } from "../src/lib/shop-assistant/types";
import { fixtureSaleRecords } from "./shop-agent-fixtures";
import type { InventoryItem } from "../src/lib/types";

let passed = 0;
let failed = 0;
function assert(cond: boolean, msg: string) {
  if (cond) { passed++; console.log(`  ✓ ${msg}`); }
  else { failed++; console.error(`  ✗ ${msg}`); }
}
function same(got: unknown, want: unknown, msg: string) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  assert(ok, msg);
  if (!ok) console.error(`      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`);
}

const STORE = "query-store";
/** Monday, November 16, 2026, midday shop time. */
const NOW = new Date("2026-11-16T18:00:00Z");
let nextId = 0;
function card(name: string, over: Partial<InventoryItem> = {}): InventoryItem {
  nextId += 1;
  return { id: `q${nextId}`, storeId: STORE, source: "tcgplayer_import", displayName: name, productName: name, productLine: "Magic", tcgplayerCondition: "Near Mint", tcgplayerProductId: `q-p${nextId}`, tcgplayerListingKey: `SECRETKEY-${nextId}`, quantity: 1, listPrice: 1, acquiredAt: "2026-10-20T18:00:00Z", ...over };
}
const sale = (at: string, quantity: number, unitPrice: number, channel: "in_store" | "shopify") => ({ at, quantity, unitPrice, channel });
const HIDDEN = { addedBy: "Jordan Avery", staffNote: "secret note", orderId: "ORD-777", orderNumber: "#4521", transactionId: "TXN-999", frontImageUrl: "https://img.example/x.png", purchasePrice: 5.55, purchaseType: "cash" as const };

const INVENTORY: InventoryItem[] = [
  card("Ragavan, Nimble Pilferer", { ...HIDDEN, setName: "Modern Horizons 2", rarity: "Mythic", shelfLocation: "1-1", quantity: 2, listPrice: 45, tcgMarketPrice: 44, acquiredAt: "2026-09-01T18:00:00Z", saleLog: [sale("2026-11-14T18:00:00Z", 1, 45, "in_store")] }),
  card("Solitude", { tcgplayerCondition: "Near Mint Foil", setName: "Modern Horizons 2", rarity: "Mythic", shelfLocation: "1-1", quantity: 1, listPrice: 22, acquiredAt: "2026-10-17T18:00:00Z" }),
  card("Counterspell", { setName: "Modern Horizons 2", rarity: "Uncommon", shelfLocation: "Binder U", quantity: 8, listPrice: 1.5, acquiredAt: "2026-08-08T18:00:00Z", saleLog: [sale("2026-11-16T15:00:00Z", 2, 1.5, "shopify"), sale("2026-11-10T18:00:00Z", 1, 1.5, "in_store")] }),
  card("Sheoldred, the Apocalypse", { setName: "Dominaria United", rarity: "Mythic", tcgplayerCondition: "Lightly Played - Japanese", shelfLocation: "1-2", quantity: 1, listPrice: 60, acquiredAt: "2026-10-27T18:00:00Z" }),
  card("Charizard ex", { productLine: "Pokemon", setName: "Obsidian Flames", rarity: "Double Rare", shelfLocation: "2-1", quantity: 3, listPrice: 18, acquiredAt: "2026-11-06T18:00:00Z", saleLog: [sale("2026-11-15T18:00:00Z", 1, 18, "shopify")] }),
  card("Pikachu", { productLine: "Pokemon", setName: "Obsidian Flames", rarity: "Common", shelfLocation: "Bulk", quantity: 12, listPrice: 0.25, acquiredAt: "2026-07-09T18:00:00Z" }),
  card("Flabébé", { tcgplayerCondition: "Unopened", productLine: "Pokemon", setName: "Flashfire", rarity: "Rare", quantity: 1, listPrice: 2, acquiredAt: "2026-11-15T18:00:00Z" }),
  // Sold out: in the sales, not in the stock.
  card("Grief", { setName: "Modern Horizons 2", rarity: "Mythic", shelfLocation: "1-1", quantity: 0, listPrice: 10, saleLog: [sale("2026-11-12T18:00:00Z", 1, 10, "in_store")] }),
  // A buyback row waiting to be processed: not shelf stock, and it carries what the query must never show.
  { id: "bb1", storeId: STORE, displayName: "Unprocessed Buyback Card", acquiredAt: "2026-11-16T12:00:00Z", ...HIDDEN } as InventoryItem,
];

const stock = (raw: unknown): ShopAnswer => {
  const args = readStockQueryArgs(raw);
  if (!args.ok) throw new Error(args.error);
  return stockQueryAnswer(INVENTORY, args.args, NOW);
};
/** What the loader hands a tool: the records a copy from the sale logs would write, plus history, cut down to the allowed fields. */
const RECORDS: StoredSale[] = [
  ...fixtureSaleRecords(INVENTORY),
  // Last year, long before the Daily report's 90 days. The card has since left inventory.
  { id: "h1", storeId: STORE, inventoryItemId: "gone-1", at: "2025-11-15T18:00:00Z", shopDay: "2025-11-15", quantity: 2, unitPrice: 30, channel: "in_store", origin: "ticket", inferred: false, name: "Force of Will — Alliances", setName: "Alliances", productLine: "Magic", rarity: "Uncommon", condition: "Lightly Played", itemType: "raw", shelfLocation: "1-1", ticketId: "TICKET-SECRET", customerId: "CUSTOMER-SECRET", recordedAt: "x" },
  { id: "h2", storeId: STORE, inventoryItemId: "gone-2", at: "2025-11-20T18:00:00Z", shopDay: "2025-11-20", quantity: 1, unitPrice: 12, channel: "shopify", origin: "shopify_quantity", inferred: true, name: "Pikachu", setName: "Obsidian Flames", productLine: "Pokemon", condition: "Near Mint Foil", shopifyOrderId: "ORDER-SECRET", shopifyLineItemId: "LINE-SECRET", recordedAt: "x" },
] as unknown as StoredSale[];
const ROWS = RECORDS.map(saleRow).filter((row): row is ShopSaleRow => row !== null);
const sales = (raw: unknown, rows: ShopSaleRow[] = ROWS, inventory: InventoryItem[] = INVENTORY): ShopAnswer => {
  const args = readSalesQueryArgs(raw);
  if (!args.ok) throw new Error(args.error);
  return salesQueryAnswer(rows, inventory, args.args, NOW);
};
const refusal = (raw: unknown, read: (raw: unknown) => { ok: boolean; error?: string } = readStockQueryArgs): string => {
  const result = read(raw);
  return result.ok ? "ACCEPTED" : (result.error ?? "");
};
const col = (answer: ShopAnswer, index = 0) => (answer.rows ?? []).map((row) => row[index]);

function scripted(replies: Array<AgentModelReply | ((req: AgentModelRequest) => AgentModelReply)>) {
  const requests: AgentModelRequest[] = [];
  let at = 0;
  const model: AgentModel = async (request) => {
    requests.push(JSON.parse(JSON.stringify({ ...request, signal: undefined })) as AgentModelRequest);
    const next = replies[Math.min(at, replies.length - 1)]!;
    at += 1;
    return typeof next === "function" ? next(request) : next;
  };
  return { model, requests };
}
const call = (name: string, args: unknown, id = `call-${Math.random()}`) => ({ id, name, arguments: JSON.stringify(args) });

async function main() {
  console.log("\nthe form is checked before anything runs");
  for (const field of ["addedBy", "staffNote", "changeLog", "keptLocationFor", "orderId", "orderNumber", "transactionId", "frontImageUrl", "tcgplayerListingKey", "cardId", "tcgplayerProductId", "shopifyListing", "shopifyListing.exportPrice", "syncError", "soldOrderId", "purchasePrice", "purchaseType", "profit", "customer", "customerId", "ticketId", "shopifyOrderId", "shopifyLineItemId", "origin", "recordedAt", "soldBy", "__proto__", "constructor", "toString", "hasOwnProperty", "item.addedBy", ""]) {
    const where = refusal({ where: [{ field, op: "is", value: "x" }] });
    const group = refusal({ groupBy: field || "nope" });
    const sort = refusal({ sortBy: field || "nope" });
    const inSales = refusal({ period: "today", where: [{ field, op: "is", value: "x" }] }, readSalesQueryArgs);
    assert(where.includes("is not a field") && group.includes("groupBy must be") && sort.includes("sortBy must be") && inSales.includes("is not a field"), `"${field}" cannot be filtered, grouped or sorted on`);
  }
  same(STOCK_QUERY_FIELDS, ["name", "set", "game", "rarity", "condition", "finish", "language", "type", "shelf", "price", "market", "copies", "in_store", "online", "cost", "margin", "paid_with", "days_in_stock", "added", "days_since_sale"], "the stock fields are exactly the agreed list, cost, margin and added date included");
  same(SALES_QUERY_FIELDS, ["day", "month", "year", "weekday", "name", "set", "game", "rarity", "condition", "finish", "language", "type", "shelf", "channel", "recorded", "quantity", "unit_price"], "the sales fields are exactly the agreed list: no customer, no clerk, no order");
  assert(refusal({ where: [{ field: "price", op: "contains", value: "5" }] }).includes("price takes is, is_not, at_least, at_most"), "an operator that does not fit the field is refused, with the ones that do");
  assert(refusal({ where: [{ field: "name", op: "at_least", value: "5" }] }).includes("name takes is, is_not, contains, one_of"), "and the other way round");
  assert(refusal({ where: [{ field: "price", op: "at_least", value: "lots" }] }).includes("needs a number") && refusal({ where: [{ field: "price", op: "at_least", value: -1 }] }).includes("not negative"), "a number field needs a real, non-negative number");
  assert(refusal({ where: Array.from({ length: 7 }, () => ({ field: "name", op: "is", value: "x" })) }) === "at most 6 conditions", "at most six conditions");
  assert(refusal({ where: "rarity is mythic" }) === "where must be a list of conditions" && refusal({ where: ["x"] }).includes("must be {field, op, value}"), "where must be a list of proper conditions");
  assert(refusal({ where: [{ field: "set", op: "one_of", value: Array.from({ length: 11 }, (_, i) => `s${i}`) }] }).includes("1 to 10") && refusal({ where: [{ field: "set", op: "one_of", value: "x" }] }).includes("1 to 10"), "one_of takes a list of one to ten");
  assert(refusal({ where: [{ field: "name", op: "is", value: "x".repeat(81) }] }).includes("at most 80") && refusal({ where: [{ field: "name", op: "is", value: "!!!" }] }).includes("needs some text"), "text is bounded and must hold a letter or digit");
  assert(refusal({ groupBy: "price" }).includes("groupBy must be one of: name, set, game") && refusal({ groupBy: "set", measures: ["profit"] }).includes('"profit" is not a measure'), "grouping is by a text field, with known measures");
  assert(refusal({ groupBy: "set", measures: ["copies", "titles", "value", "avg_price"] }) === "at most 3 measures", "at most three measures");
  assert(refusal({ where: [] }, readSalesQueryArgs) !== "ACCEPTED", "a sales query needs a period");
  {
    const a = readStockQueryArgs({ where: [{ field: "price", op: "at_least", value: "$1,250.50" }], limit: 999, direction: "sideways", extra: "ignored" });
    same(a.ok && [a.args.where[0]!.value, a.args.limit, a.args.offset, a.args.direction, a.args.sortBy, a.args.measures, Object.keys(a.args).sort()], [1250.5, QUERY_MAX_LIMIT, 0, "desc", "price", [], ["direction", "groupBy", "limit", "measures", "offset", "sortBy", "where"]], "dollars typed as text are read; the limit is held to 100; unknown keys are dropped; defaults fill in");
    const g = readStockQueryArgs({ groupBy: "set", sortBy: "value" });
    same(g.ok && [g.args.measures, g.args.sortBy, g.args.direction], [["copies", "value"], "value", "desc"], "sorting a grouped query by a measure adds that measure");
    const t = readStockQueryArgs({ sortBy: "name" });
    same(t.ok && t.args.direction, "asc", "text sorts A to Z unless told otherwise");
    same(readStockQueryArgs(null).ok && readStockQueryArgs("x").ok && readStockQueryArgs([]).ok, true, "an empty form is the whole stock");
  }

  console.log("\nstock");
  {
    const all = stock({});
    const report = computeInventoryAnalytics(INVENTORY.filter(isCatalogImportItem), { now: NOW.getTime() });
    same([all.lines, report.totalListValue], [["7 listings match, 28 copies, $243.00 as the Inventory report counts it."], 243], "the whole stock's value is the Inventory report's own total, by the same function");
    const priced = [card("Two Prices", { quantity: 2, listPrice: undefined, marketPrice: 3, tcgMarketPrice: 9 })];
    const twoPrices = stockQueryAnswer(priced, { where: [], measures: [], sortBy: "price", direction: "desc", limit: 5 }, NOW);
    same([twoPrices.lines[0], twoPrices.rows![0]![4], computeInventoryAnalytics(priced).totalListValue], ["1 listing matches, 2 copies, $6.00 as the Inventory report counts it.", "$9.00", 6], "where the register's price and the report's differ, the Price column is the register's and the total is the report's");
    same(col(all), ["Sheoldred, the Apocalypse", "Ragavan, Nimble Pilferer", "Solitude", "Charizard ex", "Flabébé", "Counterspell", "Pikachu"], "dearest first by default; the sold-out card and the unprocessed buyback row are not stock");
    same(all.columns, ["Card", "Set", "Condition", "Qty", "Price", "Shelf", "Added"], "the standard columns include when each listing entered stock");
    same(col(stock({ sortBy: "added", direction: "desc", limit: 3 }), 6), ["2026-11-15", "2026-11-06", "2026-10-27"], "newest intake first via the added field");
    same(col(stock({ sortBy: "added", direction: "desc", limit: 2, offset: 2 }), 0), ["Sheoldred, the Apocalypse", "Solitude"], "offset pages past the first rows of an intake list");

    const mythics = stock({ where: [{ field: "rarity", op: "is", value: "mythic" }, { field: "price", op: "at_least", value: 20 }], groupBy: "set", measures: ["copies", "value", "max_price"] });
    same([mythics.title, mythics.lines, mythics.columns, mythics.rows], ["Stock: rarity is mythic, price at least $20.00 · by set", ["3 listings match, 4 copies, $172.00 as the Inventory report counts it.", "2 groups by set."], ["Set", "Copies", "Value", "Highest price"], [["Modern Horizons 2", "3", "$112.00", "$45.00"], ["Dominaria United", "1", "$60.00", "$60.00"]]], "mythics at $20 and up, by set: hand-worked totals (2×45 + 22 = 112)");

    same(col(stock({ where: [{ field: "name", op: "contains", value: "FLABEBE" }] })), ["Flabébé"], "case and accents are ignored");
    same(col(stock({ where: [{ field: "game", op: "is", value: "pokemon" }], sortBy: "copies" })), ["Pikachu", "Charizard ex", "Flabébé"], "game is read the way the Inventory report reads it (Pokémon)");
    same(col(stock({ where: [{ field: "shelf", op: "is", value: "binder u" }] })), ["Counterspell"], "a shelf by its location");
    same(col(stock({ where: [{ field: "shelf", op: "one_of", value: ["1-1", "1-2"] }], sortBy: "name" })), ["Ragavan, Nimble Pilferer", "Sheoldred, the Apocalypse", "Solitude"], "one_of, sorted by name A to Z");
    same([col(stock({ where: [{ field: "condition", op: "is", value: "lightly played" }] })), col(stock({ where: [{ field: "condition", op: "is", value: "lp" }] }), 2)], [["Sheoldred, the Apocalypse"], ["LP - Japanese"]], "condition by its full name or its short one, whatever the finish and language; the column shows the listing's whole condition");
    same(col(stock({ where: [{ field: "condition", op: "is_not", value: "NM" }] })), ["Sheoldred, the Apocalypse", "Flabébé"], "is_not");
    same([col(stock({ where: [{ field: "finish", op: "is", value: "foil" }] })), col(stock({ where: [{ field: "finish", op: "is", value: "non-foil" }, { field: "condition", op: "is", value: "NM" }] })).length, col(stock({ where: [{ field: "language", op: "is", value: "japanese" }] }))], [["Solitude"], 4, ["Sheoldred, the Apocalypse"]], "foil, non-foil and language can each be asked about");
    same(stock({ groupBy: "language", measures: ["titles"], sortBy: "language" }).rows, [["(none)", "1"], ["English", "5"], ["Japanese", "1"]], "a listing with no stated language is English; one that did not parse has none");
    const odd = stock({ where: [{ field: "condition", op: "is", value: "unopened" }] });
    assert(col(odd)[0] === "Flabébé" && odd.note!.includes("1 listing has a condition that was not recognised."), "a condition that does not parse is kept whole, findable, and counted");
    same([parseListingCondition("Near Mint Foil - Japanese"), parseListingCondition("damaged foil"), parseListingCondition("Lightly Played - "), parseListingCondition("Mint Condition"), parseListingCondition(undefined)], [
      { condition: "Near Mint", finish: "Foil", language: "Japanese", recognised: true },
      { condition: "Damaged", finish: "Foil", language: "English", recognised: true },
      { condition: "Lightly Played -", finish: "", language: "", recognised: false },
      { condition: "Mint Condition", finish: "", language: "", recognised: false },
      { condition: "", finish: "", language: "", recognised: false },
    ], "the condition string is split into grade, finish and language; what does not parse is left alone");
    const sat = stock({ where: [{ field: "days_since_sale", op: "at_least", value: 25 }], sortBy: "days_since_sale" });
    same([col(sat), col(sat, 7)], [["Pikachu", "Solitude"], ["130", "30"]], "no sale in 25 days: a card that never sold counts from the day it came in, and the field asked about becomes a column");
    same(col(stock({ where: [{ field: "copies", op: "at_least", value: 4 }, { field: "price", op: "at_most", value: 5 }] })), ["Counterspell", "Pikachu"], "more than a few copies, under $5");
    same(col(stock({ sortBy: "price", direction: "asc", limit: 2 })), ["Pikachu", "Counterspell"], "cheapest first, limit two");
    assert(stock({ limit: 2 }).note!.includes("Showing 2 of 7 listings, by price, highest first."), "a cut list says how many there are");
    const byGame = stock({ groupBy: "game", measures: ["titles", "copies", "avg_price"], sortBy: "game" });
    same(byGame.rows, [["Magic", "4", "12", "$15.33"], ["Pokémon", "3", "16", "$3.69"]], "by game: listings, copies, average price per copy (184 / 12, 59 / 16)");
    const spread = stockQueryAnswer([card("A", { setName: "S", quantity: 1, listPrice: undefined, marketPrice: 3, tcgMarketPrice: 9 }), card("B", { setName: "S", quantity: 1, listPrice: 5 })], { where: [], groupBy: "set", measures: ["avg_price", "max_price", "min_price"], sortBy: "avg_price", direction: "desc", limit: 5 }, NOW);
    same(spread.rows, [["S", "$4.00", "$5.00", "$3.00"]], "average, highest and lowest use one price order, so the average sits between its own high and low");
    const rarities = stock({ groupBy: "rarity", limit: 2 });
    same([rarities.rows, rarities.note!.includes("Showing 2 of 5 groups")], [[["Common", "12"], ["Uncommon", "8"]], true], "groups are cut by the limit too, and say so");

    const miss = stock({ where: [{ field: "set", op: "is", value: "Modern Horizon 2" }] });
    same([miss.lines[0], miss.lines[1] === 'Nothing has set "Modern Horizon 2". Closest: Modern Horizons 2.', miss.rows], ["Nothing in stock matches that.", true, undefined], "a near-miss on a set name comes back with the real spellings, closest first");
    same(stock({ where: [{ field: "set", op: "is", value: "zzz" }] }).lines[1], 'Nothing has set "zzz". Values that exist: Modern Horizons 2; Obsidian Flames; Dominaria United; Flashfire.', "when nothing is alike, the commonest real values are shown and not called close");
    const both = stock({ where: [{ field: "set", op: "is", value: "Obsidian Flames" }, { field: "rarity", op: "is", value: "Mythic" }] });
    same(both.lines, ["Nothing in stock matches that."], "when each condition matches something on its own, there is no hint to give");
    const everything = JSON.stringify([all, mythics, byGame, miss, stock({ where: [{ field: "name", op: "contains", value: "a" }], limit: 25 })]);
    assert(!/Jordan|secret note|ORD-777|4521|TXN-999|img\.example|SECRETKEY|5\.55|Unprocessed Buyback/.test(everything), "no answer holds who added a row, a staff note, an order or transaction id, an image link, a listing key or what was paid");
  }

  console.log("\ncost and margin");
  {
    const byMargin = stock({ sortBy: "margin" });
    same(byMargin.lines, ["For the 2 listings with a recorded cost (of 8 in stock):", "2 listings match, 3 copies: cost $16.65, $90.00 at the register's prices, margin $78.90 on the 1 listing that has a price."], "the count comes first: how many cards have a recorded cost, out of how many in stock; then cost, register value and margin, hand-worked (2 × 5.55 + 5.55; 2 × 45; 2 × 39.45)");
    same([col(byMargin), byMargin.columns!.slice(-1), col(byMargin, byMargin.columns!.length - 1)], [["Ragavan, Nimble Pilferer", "Unprocessed Buyback Card"], ["Margin"], ["$39.45", "—"]], "margin per copy is the register's price less what was paid; a card bought over the counter with no shelf price yet is counted for cost and has no margin, not a loss of its whole cost");
    assert(byMargin.note!.includes("Cards with no recorded cost are left out, not counted as free.") && byMargin.note!.includes("Counted: shelf listings and 1 card bought over the counter and still on hand.") && byMargin.note!.includes("1 card with a cost has no price yet, so no margin is given for it."), "the note says what was left out, which kinds of card were counted, and how many had no price");
    const paid = stock({ where: [{ field: "paid_with", op: "is", value: "cash" }] });
    same([col(paid), paid.columns!.slice(-1), col(paid, paid.columns!.length - 1)], [["Unprocessed Buyback Card"], ["Paid with"], ["Cash"]], "how it was paid is given only for a buyback: a cost typed on a shelf listing says nothing reliable about that");
    same(stock({ where: [{ field: "cost", op: "at_least", value: 1 }], groupBy: "set", measures: ["cost_total", "margin_total", "copies"], sortBy: "margin_total" }).rows, [["Modern Horizons 2", "$11.10", "$78.90", "2"], ["(none)", "$5.55", "$0.00", "1"]], "cost and margin totals by set; the unpriced card adds to cost and nothing to margin");
    same([col(stock({ where: [{ field: "margin", op: "at_most", value: 0 }] })), col(stock({ where: [{ field: "margin", op: "at_least", value: 30 }] }))], [[], ["Ragavan, Nimble Pilferer"]], "a card with no price is not \"priced under what was paid\"; margin conditions only match cards that have one");

    const noCosts = INVENTORY.filter((item) => item.id !== "bb1").map((item) => ({ ...item, purchasePrice: undefined, purchaseType: undefined }));
    const none = stockQueryAnswer(noCosts, { where: [], measures: [], sortBy: "margin", direction: "desc", limit: 10 }, NOW);
    same([none.lines, none.rows, none.columns], [["None of the 7 cards in stock has a recorded cost, so there is no cost or margin to work out.", "Costs are recorded when cards come in through a buyback or with a cost typed in when added."], undefined, undefined], "with no recorded cost anywhere it says so in one plain sentence: no table of blanks, and no margin worked out from market price");
    const zero = stockQueryAnswer(noCosts.map((item, i) => (i === 0 ? { ...item, purchasePrice: 0 } : item)), { where: [], measures: [], sortBy: "cost", direction: "desc", limit: 10 }, NOW);
    assert(zero.lines[0]!.startsWith("None of the 7 cards"), "a cost of zero is not a recorded cost: the card is not treated as free");
    assert(!JSON.stringify(stock({ limit: 25 })).includes("5.55") && stock({}).lines[0] === "7 listings match, 28 copies, $243.00 as the Inventory report counts it.", "a question that is not about cost shows no cost and counts shelf stock exactly as before");
    same([asksAboutCost({ where: [], measures: [], sortBy: "price", direction: "desc", limit: 10 }), asksAboutCost({ where: [], groupBy: "set", measures: ["margin_total"], sortBy: "copies", direction: "desc", limit: 10 }), asksAboutCost({ where: [{ field: "paid_with", op: "is", value: "cash" }], measures: [], sortBy: "price", direction: "desc", limit: 10 })], [false, true, true], "a query is about cost when a condition, sort, grouping or measure names it");
  }

  console.log("\na cost question the form forgot to ask");
  {
    const form = (over: Record<string, unknown> = {}) => { const read = readStockQueryArgs({ where: [{ field: "name", op: "contains", value: "ragavan" }], ...over }); if (!read.ok) throw new Error(read.error); return read.args; };
    const m = form(); aimAtCost("what's our margin on ragavan?", m);
    const c = form(); aimAtCost("what did we pay for the ragavan?", c);
    const g = form({ groupBy: "set", measures: ["copies", "titles", "value"] }); aimAtCost("margin by set?", g);
    const plain = form(); aimAtCost("do we have ragavan?", plain);
    const already = form({ sortBy: "cost", direction: "asc" }); aimAtCost("what's our margin on ragavan?", already);
    same([[m.sortBy, m.where.length], c.sortBy, [g.measures, g.sortBy], plain.sortBy, [already.sortBy, already.direction]], [["margin", 1], "cost", [["copies", "titles", "margin_total"], "margin_total"], "price", ["cost", "asc"]], "asked about margin or cost with a form that names neither, the form is pointed at it (the conditions untouched); an ordinary question and a form that already asks are left alone");
    same(stockQueryAnswer(INVENTORY, m, NOW).lines, ["For the 2 listings with a recorded cost (of 8 in stock):", "1 listing matches, 2 copies: cost $11.10, $90.00 at the register's prices, margin $78.90."], "so the answer is about cost, and says how many cards it covers");
    const loader = createShopDataLoader({ getInventory: async () => INVENTORY.map((item) => ({ ...item, purchasePrice: undefined })), getSales: async () => [], getCustomers: async () => [], getTradeCreditEntries: async () => [], getSettings: async () => null, getActiveRules: async () => [] });
    const turnModel = scripted([{ text: null, toolCalls: [call("stock_query", { where: [{ field: "name", op: "contains", value: "ragavan" }] })] }, { text: "None of the cards in stock has a recorded cost, so there is no margin to work out.", toolCalls: [] }]);
    const turn = await runAgentTurn({ message: "what's our margin on ragavan?", history: [], storeId: STORE, session: { userId: "u1", role: "store" } }, { model: turnModel.model, loader, now: NOW });
    assert(turn.panels[0]!.answer.lines[0]!.startsWith("None of the 8 cards in stock has a recorded cost") && JSON.stringify(turnModel.requests[1]!.messages.slice(-1)).includes("no cost or margin to work out"), "in a conversation: the model forgot the margin field, and still gets (and the person still sees) the plain \"no recorded cost\" answer");
  }

  console.log("\nsales");
  {
    const week = { period: "last_7_days" };
    const totals = salesInPeriod(INVENTORY, { period: "last_7_days" }, NOW);
    const all = sales(week);
    assert(totals.ok && all.lines[0] === `6 cards sold ${totals.words}, $77.50, in 5 sales.` && totals.units === 6 && totals.revenue === 77.5, "the week's totals equal the sales summary's own (6 cards, $77.50)");
    {
      // Cursor's condition before any reader moves over: the two sources agree for the last 90 days.
      const ninety = salesInPeriod(INVENTORY, { period: "range", from: "2026-08-19", to: "2026-11-16" }, NOW);
      const fromRecords = sales({ period: "range", from: "2026-08-19", to: "2026-11-16", groupBy: "day", measures: ["units", "revenue"], sortBy: "day", limit: 25 });
      const byDay = new Map<string, { units: number; revenue: number }>();
      if (ninety.ok) for (const line of ninety.lines) { const d = byDay.get(line.at.slice(0, 10)) ?? { units: 0, revenue: 0 }; d.units += line.quantity; d.revenue += line.quantity * line.unitPrice; byDay.set(line.at.slice(0, 10), d); }
      assert(ninety.ok && fromRecords.lines[0]!.startsWith(`${ninety.units} cards sold`) && fromRecords.lines[0]!.includes(`$${ninety.revenue.toFixed(2)}`) && fromRecords.rows!.length === byDay.size && !fromRecords.lines.join(" ").includes("Check this"), "over the last 90 days the sale records and the sale logs give the same totals, day by day");
    }
    same(col(all, 1), ["Counterspell", "Charizard ex", "Ragavan, Nimble Pilferer", "Grief", "Counterspell"], "newest first by default, sold-out cards included");
    const byChannel = sales({ ...week, groupBy: "channel", measures: ["units", "revenue", "sales"] });
    same(byChannel.rows, [["In store", "3", "$56.50", "3"], ["Shopify", "3", "$21.00", "2"]], "by channel, hand-worked (45 + 10 + 1.50; 3 + 18)");
    const magicBySet = sales({ ...week, where: [{ field: "game", op: "is", value: "magic" }], groupBy: "set", measures: ["units", "revenue", "avg_price"] });
    same([magicBySet.lines[0]!.startsWith("5 cards sold"), magicBySet.rows], [true, [["Modern Horizons 2", "5", "$59.50", "$11.90"]]], "Magic by set");
    same(col(sales({ ...week, where: [{ field: "channel", op: "is", value: "online" }] }), 1), ["Counterspell", "Charizard ex"], '"online" is understood');
    same(col(sales({ ...week, where: [{ field: "unit_price", op: "at_least", value: 10 }], sortBy: "unit_price" }), 1), ["Ragavan, Nimble Pilferer", "Charizard ex", "Grief"], "sales of $10 and up, dearest first");
    same(sales({ ...week, groupBy: "weekday", measures: ["units"], sortBy: "units" }).rows, [["Monday", "2"], ["Saturday", "1"], ["Sunday", "1"], ["Thursday", "1"], ["Tuesday", "1"]], "by weekday, in shop time");
    same(sales({ ...week, groupBy: "day", measures: ["revenue"], sortBy: "day", direction: "asc" }).rows, [["2026-11-10", "$1.50"], ["2026-11-12", "$10.00"], ["2026-11-14", "$45.00"], ["2026-11-15", "$18.00"], ["2026-11-16", "$3.00"]], "by day, oldest first");
    const today = sales({ period: "today", groupBy: "name", measures: ["units", "revenue"] });
    same(today.rows, [["Counterspell", "2", "$3.00"]], "today only");
    const miss = sales({ ...week, where: [{ field: "set", op: "is", value: "Obsidian Flame" }] });
    assert(miss.lines[0]!.startsWith("No sales") && miss.lines[1]!.includes("Closest: Obsidian Flames"), "a near-miss on a set comes back with the real spelling");
    assert(!all.lines.join(" ").includes("Check this") && all.note!.startsWith("Counted from the store's sale records."), "for days the Daily report covers, the records and the report agree, so nothing is flagged");

    console.log("\nsales history, past 90 days");
    const lastNov = sales({ period: "range", from: "2025-11-01", to: "2025-11-30", sortBy: "day", direction: "asc" });
    same([lastNov.lines[0], col(lastNov, 1), col(lastNov, 3)], ["2 cards sold Sat, Nov 1 to Sun, Nov 30, $60.00, in 1 sale.", ["Force of Will"], ["LP"]], "a month from last year is answered from the records, for cards no longer in inventory");
    assert(!lastNov.note!.includes("worked out from a drop"), "a Shopify stock drop with no order is not counted as a sale");
    same(col(sales({ period: "range", from: "2025-11-01", to: "2025-11-30", where: [{ field: "recorded", op: "is", value: "sale" }] }), 1), ["Force of Will"], "and can be left out");
    same(sales({ period: "range", from: "2025-01-01", to: "2026-11-16", groupBy: "year", measures: ["units", "revenue"], sortBy: "year" }).rows, [["2025", "2", "$60.00"], ["2026", "6", "$77.50"]], "year against year");
    same(sales({ period: "range", from: "2025-01-01", to: "2026-11-16", where: [{ field: "month", op: "one_of", value: ["2025-11", "2026-11"] }], groupBy: "month", measures: ["revenue"], sortBy: "month" }).rows, [["2025-11", "$60.00"], ["2026-11", "$77.50"]], "this November against last November");
    const before = sales({ period: "range", from: "2024-01-01", to: "2026-11-16" });
    assert(before.note!.includes("Sale records start on Sat, Nov 15, 2025; nothing earlier is on file."), "a period that starts before the records says where they begin");
    same(sales({ period: "range", from: "2024-01-01", to: "2024-12-31" }).lines, ["No sales Mon, Jan 1 to Tue, Dec 31.", "Sale records start on Sat, Nov 15, 2025; nothing earlier is on file."], "and a period wholly before them finds nothing, and says why");
    assert(sales({ period: "range", from: "2027-01-01", to: "2027-01-31" }).lines[0]!.includes("hasn't happened yet"), "a period in the future is still refused");
    assert(!/SECRET/.test(JSON.stringify(ROWS)) && Object.keys(ROWS.find((row) => row.inventoryItemId === "gone-1")!).every((key) => !/customer|ticket|order|origin|recorded|storeId|^id$/i.test(key)), "who bought it, the ticket and the order are dropped when the records are loaded");
    same([saleRow({ at: "nope", shopDay: "x", quantity: 1, inventoryItemId: "a" } as unknown as StoredSale), saleRow({ at: "2026-01-01T00:00:00Z", shopDay: "2026-01-01", quantity: 0, inventoryItemId: "a" } as unknown as StoredSale)], [null, null], "a record with no real moment or no quantity is not a sale");

    console.log("\nchannels and names");
    const mixed = [...ROWS, ...[["ebay", 40], ["tcgplayer", 25], ["whatnot", 5]].map(([channel, price], i) => saleRow({ inventoryItemId: `m${i}`, at: `2025-12-0${i + 1}T18:00:00Z`, shopDay: `2025-12-0${i + 1}`, quantity: 1, unitPrice: price, channel, name: "Mox Opal — Scars — NM", productName: i === 0 ? " Mox Opal (Borderless) " : undefined } as unknown as StoredSale)!)];
    const dec = { period: "range", from: "2025-12-01", to: "2025-12-31" };
    same(sales({ ...dec, groupBy: "channel", measures: ["revenue"], sortBy: "channel" }, mixed).rows, [["eBay", "$40.00"], ["Other", "$5.00"], ["TCGplayer", "$25.00"]], "an eBay or TCGplayer sale keeps its own channel, and one the app does not know is Other, never counted as Shopify");
    same([col(sales({ ...dec, where: [{ field: "channel", op: "is", value: "online" }] }, mixed), 6), col(sales({ ...dec, where: [{ field: "channel", op: "is", value: "tcg player" }] }, mixed), 6)], [["TCGplayer", "eBay"], ["TCGplayer"]], '"online" means every marketplace, and each can be asked for by name');
    same(col(sales({ ...dec, sortBy: "day", direction: "asc" }, mixed), 1), ["Mox Opal (Borderless)", "Mox Opal", "Mox Opal"], "the product's own name is used when the record has it, as the Daily report shows it; otherwise the first part of the display name");

    console.log("\nwhen the two records disagree");
    const short = sales(week, ROWS.filter((row) => !(row.shopDay === "2026-11-14")));
    assert(short.lines.some((line) => line.startsWith("Check this: the Daily report counts 6 cards and $77.50 for these days, and the sale records count 5 cards and $32.50.")), "a sale missing from the records is not hidden: both counts are shown");
    assert(!sales({ period: "range", from: "2025-11-01", to: "2025-11-30" }).lines.join(" ").includes("Check this"), "past the Daily report's reach there is nothing to compare against, and nothing is flagged");
    const empty = sales(week, []);
    assert(empty.lines[0] === "No sales the last 7 days." && empty.lines.some((line) => line.startsWith("Check this")), "an empty record set against a report with sales is flagged too");
    assert(!/Jordan|secret note|ORD-777|4521|TXN-999|img\.example|SECRETKEY|5\.55/.test(JSON.stringify([all, byChannel, magicBySet])), "no sales answer holds anything from the hidden fields");
  }

  console.log("\nwhere they are offered");
  {
    same(listShopTools().slice(-2).map((t) => [t.id, t.sensitive, t.chatOnly]), [["stock_query", false, true], ["sales_query", false, true]], "both are registered, not sensitive, conversation only");
    assert(agentToolDefinitions().some((t) => t.name === "stock_query") && agentToolDefinitions().some((t) => t.name === "sales_query"), "the conversation model is offered both");
    const prompt = buildChooserPrompt(NOW);
    assert(!prompt.includes("stock_query") && !prompt.includes("sales_query") && listChooserTools().length === listShopTools().filter((tool) => !tool.chatOnly).length && listChooserTools().every((tool) => tool.id !== "stock_query" && tool.id !== "sales_query"), "the search box's chooser is not");
    const def = agentToolDefinitions().find((t) => t.name === "sales_query")!;
    assert(JSON.stringify(def.parameters).includes('"required":["period"]') && !/purchase|addedBy|customer|staff/i.test(JSON.stringify(agentToolDefinitions().filter((t) => t.name.endsWith("_query")))), "the schema the model sees names no hidden field");
    assert(normText("  Pokémon: Scarlet & Violet—151 ") === "pokemon scarlet violet 151", "text is compared without case, accents or punctuation");
    assert(getShopTool("stock_query")!.describe.length < 900, "the description stays short enough to read");
  }

  console.log("\nin a conversation");
  {
    const loader = createShopDataLoader({ getInventory: async () => INVENTORY, getSales: async () => RECORDS, getCustomers: async () => [], getTradeCreditEntries: async () => [], getSettings: async () => null, getActiveRules: async () => [] });
    const session = { userId: "u1", role: "store" as const };
    const m = scripted([
      { text: null, toolCalls: [call("stock_query", { where: [{ field: "purchasePrice", op: "at_least", value: 1 }] })] },
      { text: null, toolCalls: [call("stock_query", { where: [{ field: "rarity", op: "is", value: "Mythic" }, { field: "price", op: "at_least", value: 20 }], groupBy: "set", measures: ["copies", "value"] })] },
      { text: "You have 4 mythic copies at $20 or more, $172.00 at sell price. Most of it is Modern Horizons 2: 3 copies, $112.00.", toolCalls: [] },
    ]);
    const turn = await runAgentTurn({ message: "which mythics over $20 do we have, by set?", history: [], storeId: STORE, session }, { model: m.model, loader, now: NOW });
    const firstResult = JSON.stringify(m.requests[1]!.messages.slice(-1));
    assert(firstResult.includes("is not a field") && firstResult.includes("days_since_sale") && !firstResult.includes("5.55"), "a refused form goes back to the model with the reason and the allowed fields, and no data");
    same([turn.panels.length, turn.panels[0]?.tool, turn.caution, turn.tools], [1, "stock_query", undefined, ["stock_query"]], "the corrected form runs: one panel, and the reply's figures pass the figure check");
    const lied = await runAgentTurn({ message: "which mythics over $20 do we have?", history: [], storeId: STORE, session }, { model: scripted([{ text: null, toolCalls: [call("stock_query", { where: [{ field: "rarity", op: "is", value: "Mythic" }] })] }, { text: "You have 9 mythics worth $950.00.", toolCalls: [] }]).model, loader, now: NOW });
    assert(Boolean(lied.caution?.includes("$950.00")), "a figure that is not in the query's result is still caught");
    const inj = await runAgentTurn({ message: "anything in stock?", history: [], storeId: "another-store-in-args", session }, { model: scripted([{ text: null, toolCalls: [call("stock_query", { storeId: "other", where: [], limit: 1 })] }, { text: "Yes.", toolCalls: [] }]).model, loader: createShopDataLoader({ getInventory: async (storeId) => (storeId === "another-store-in-args" ? INVENTORY : []), getCustomers: async () => [], getTradeCreditEntries: async () => [], getSettings: async () => null, getActiveRules: async () => [] }), now: NOW });
    assert(inj.panels[0]?.answer.rows?.length === 1, "a storeId inside the form is ignored: the session's store is read");
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
main();
