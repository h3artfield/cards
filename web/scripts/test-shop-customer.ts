/**
 * Questions about one picked customer: store credit, purchases, buybacks.
 * In-memory sources, a scripted model, an invented store. No Firestore, no
 * OpenAI, no network.
 *
 *   npx tsx scripts/test-shop-customer.ts
 */
import { CUSTOMER_TOOLS, PICK_CUSTOMER_FIRST, asksAboutACustomer, buildAgentPrompt } from "../src/lib/shop-assistant/agent";
import { clearProposalMemory, createProposalStore } from "../src/lib/shop-assistant/proposals";
import { handleShopAgent, type ShopAgentDeps } from "../src/lib/shop-assistant/agent-handle";
import { confirmLabel, confirmsFor, readAgentReply, readCustomerCardReply, relockItems, type ChatItem } from "../src/lib/shop-assistant/chat-client";
import { handleCustomerLookup, type CustomerLookupAudit } from "../src/lib/shop-assistant/customer-handle";
import { CUSTOMER_FIGURES_TO_MODEL, CUSTOMER_LEDGER_ROWS, CUSTOMER_TOOL_IDS, customerSale, readCustomerLookupArgs, runCustomerLookup, type CustomerSources } from "../src/lib/shop-assistant/customer-lookups";
import type { AgentModel, AgentModelRequest } from "../src/lib/shop-assistant/openai-tools";
import { clearUsageMemory, createUsageStore } from "../src/lib/shop-assistant/usage-store";
import type { BuybackOrder, TradeCreditEntry } from "../src/lib/types";
import { FIXTURE_NOW as NOW, FIXTURE_STORE as STORE, TEST_PRICES, fixtureLoader } from "./shop-agent-fixtures";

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

// Sam Carter is c1 and Ana Diaz is c2 in the fixture store. Everything below is invented.
const OTHER = "other-store";
const entry = (id: string, customerId: string, type: TradeCreditEntry["type"], amount: number, createdAt: string, more: Partial<TradeCreditEntry> = {}): TradeCreditEntry =>
  ({ id, storeId: STORE, customerId, type, amount, createdAt, createdByName: "Jordan Avery", createdByAdminId: "admin-9", ...more }) as TradeCreditEntry;
const LEDGER: TradeCreditEntry[] = [
  entry("e1", "c1", "issued", 40, "2026-11-01T18:00:00Z", { orderNumber: "B-1001", note: "Trade-in" }),
  entry("e2", "c1", "spent", -24.25, "2026-11-05T19:00:00Z", { ticketId: "t-77", note: "Spent in store" }),
  entry("e3", "c1", "reversal", -40, "2026-11-08T19:00:00Z", { orderNumber: "B-1001", note: "Order reopened by Jordan Avery" }),
  entry("e4", "c1", "issued", 40, "2026-11-09T19:00:00Z", { orderNumber: "B-1001" }),
  entry("e5", "c2", "issued", 43.5, "2026-11-02T18:00:00Z"),
  entry("e6", "c1", "issued", 999, "2026-11-03T18:00:00Z", { storeId: OTHER }),
];
const sale = (customerId: string, shopDay: string, name: string, quantity: number, unitPrice: number, more: Record<string, unknown> = {}) =>
  ({ id: `s-${Math.random()}`, storeId: STORE, customerId, inventoryItemId: "fx1", ticketId: "t-1", at: `${shopDay}T18:00:00Z`, shopDay, name, quantity, unitPrice, channel: "in_store", staffId: "clerk1", ...more });
const SALES = [
  sale("c1", "2026-11-05", "Lightning Bolt", 2, 2.5, { setName: "Magic 2011", condition: "Near Mint" }),
  sale("c1", "2026-10-02", "Sol Ring", 1, 7, { setName: "Commander" }),
  sale("c2", "2026-11-06", "Counterspell", 1, 3.25),
  sale("c1", "2026-11-07", "Black Lotus", 1, 9000, { storeId: OTHER }),
  { ...sale("c1", "2026-11-08", "Broken", 0, 1) },
];
const order = (id: string, customerId: string, status: BuybackOrder["status"], more: Partial<BuybackOrder> = {}): BuybackOrder =>
  ({ id, orderNumber: `B-${id}`, customerId, storeId: STORE, status, createdAt: "2026-10-01T18:00:00Z", customer: { name: "Sam Carter", email: "sam.carter@example.com", phone: "555-0101" }, adminNotes: "Ask Jordan Avery", customerNotes: "my old binder", reopenHistory: [{ reopenedByName: "Jordan Avery" }], ...more }) as unknown as BuybackOrder;
const ORDERS: BuybackOrder[] = [
  order("1001", "c1", "paid", { completedAt: "2026-11-09T19:00:00Z", offerType: "trade", purchaseAmount: 40 }),
  order("1002", "c1", "paid", { completedAt: "2026-10-12T19:00:00Z", offerType: "cash", purchaseAmount: 12.5 }),
  order("1003", "c1", "under_review"),
  order("1004", "c1", "cancelled", { completedAt: "2026-10-13T19:00:00Z" }),
  order("1005", "c1", "paid", { completedAt: "2026-10-14T19:00:00Z", offerType: "cash", purchaseAmount: 500, storeId: OTHER }),
  order("1006", "c2", "paid", { completedAt: "2026-10-15T19:00:00Z", offerType: "cash", purchaseAmount: 77 }),
  order("1007", "c1", "paid", { offerType: "cash", purchaseAmount: 5 }),
];
const CUSTOMERS: Record<string, { id: string; storeId?: string }> = {
  c1: { id: "c1", storeId: STORE },
  c2: { id: "c2", storeId: STORE },
  c8: { id: "c8", storeId: OTHER },
  c9: { id: "c9" },
};

function fakeSources(more: Partial<CustomerSources> = {}) {
  const calls: string[] = [];
  const sources: CustomerSources = {
    getCustomer: async (id) => { calls.push(`customer:${id}`); return CUSTOMERS[id] ?? null; },
    getLedger: async (storeId, customerId) => {
      calls.push(`ledger:${storeId}:${customerId}`);
      // Deliberately leaky: returns another customer's and another store's entries too.
      const mine = LEDGER.filter((e) => e.customerId === customerId && e.storeId === storeId);
      return { balance: { balance: Math.round(mine.reduce((s, e) => s + e.amount, 0) * 100) / 100 }, entries: LEDGER };
    },
    salesForCustomer: async (storeId, customerId) => { calls.push(`sales:${storeId}:${customerId}`); return SALES; },
    ordersForCustomer: async (customerId) => { calls.push(`orders:${customerId}`); return ORDERS; },
    cardCountForOrder: async (orderId) => (orderId === "1001" ? 12 : 3),
    ...more,
  };
  return { sources, calls };
}

const PRIVATE = /Sam|Carter|Ana|Diaz|Jordan|Avery|example\.com|555-01|admin-9|clerk1|"c1"|"c2"|\bc1\b|\bc2\b|my old binder|t-77|t-1\b|fx1/;

async function main() {
  console.log("\nthe store check");
  {
    const { sources, calls } = fakeSources();
    for (const tool of CUSTOMER_TOOL_IDS) {
      for (const [why, storeId, customerId] of [["another store's customer", STORE, "c8"], ["a customer record with no store on it", STORE, "c9"], ["no such customer", STORE, "nobody"], ["this store's customer asked for from another store", OTHER, "c1"], ["an empty id", STORE, ""], ["an id far too long", STORE, "x".repeat(500)], ["no store", "", "c1"]] as const) {
        calls.length = 0;
        const r = await runCustomerLookup(tool, { storeId, customerId }, sources, NOW);
        assert(!r.ok && r.reason === "not_this_store" && calls.every((c) => c.startsWith("customer:")), `${tool}: ${why} is refused before any record is read`);
      }
    }
    const liar = fakeSources({ getCustomer: async () => ({ id: "c2", storeId: STORE }) });
    assert(!(await runCustomerLookup("customer_credit", { storeId: STORE, customerId: "c1" }, liar.sources, NOW)).ok, "a record that comes back with a different id is refused");
  }

  console.log("\nstore credit");
  {
    const { sources } = fakeSources();
    const r = await runCustomerLookup("customer_credit", { storeId: STORE, customerId: "c1" }, sources, NOW);
    assert(r.ok, "this store's customer is read");
    if (r.ok) {
      same([r.answer.title, r.answer.lines.slice(0, 2)], ["Store credit", ["Balance: $15.75.", "4 entries on file."]], "the balance is the ledger's own, and another customer's or store's entries are not counted");
      same(r.answer.columns, ["Date", "Entry", "Amount", "For", "Note"], "the person's table has the note");
      same(r.answer.rows, [
        ["Nov 9, 2026", "Issued", "$40.00", "Order B-1001", "—"],
        ["Nov 8, 2026", "Reversed", "-$40.00", "Order B-1001", "Order reopened by Jordan Avery"],
        ["Nov 5, 2026", "Spent", "-$24.25", "A ticket", "Spent in store"],
        ["Nov 1, 2026", "Issued", "$40.00", "Order B-1001", "Trade-in"],
      ], "latest first; the note as the Customer report shows it; a ticket is not named by its id");
      same([r.forModel.columns, r.forModel.rows!.map((row) => row.length)], [["Date", "Entry", "Amount", "For"], [4, 4, 4, 4]], "the model's copy has no note column");
      assert(!PRIVATE.test(JSON.stringify(r.forModel)), "the model's copy holds no name, id, staff member or ticket id");
      assert(!/admin-9|"c1"|example\.com|555-01|t-77/.test(JSON.stringify(r.answer)), "the person's table holds no customer id, admin id, ticket id, email or phone");
    }
    const none = await runCustomerLookup("customer_credit", { storeId: STORE, customerId: "c2" }, fakeSources({ getLedger: async () => ({ balance: { balance: 0 }, entries: [] }) }).sources, NOW);
    assert(none.ok && none.answer.lines[0] === "No store credit on file for this customer." && none.answer.rows === undefined, "no entries says so plainly");
    const many = Array.from({ length: 40 }, (_, i) => entry(`m${i}`, "c1", "issued", 1, `2026-10-${String((i % 28) + 1).padStart(2, "0")}T18:00:00Z`));
    const long = await runCustomerLookup("customer_credit", { storeId: STORE, customerId: "c1" }, fakeSources({ getLedger: async () => ({ balance: { balance: 40 }, entries: many }) }).sources, NOW);
    assert(long.ok && long.answer.rows!.length === CUSTOMER_LEDGER_ROWS && long.answer.note === `Showing the latest ${CUSTOMER_LEDGER_ROWS} of 40.`, "a long ledger shows the latest 25 and says so");
    const owes = await runCustomerLookup("customer_credit", { storeId: STORE, customerId: "c1" }, fakeSources({ getLedger: async () => ({ balance: { balance: -5 }, entries: [entry("n1", "c1", "reversal", -5, "2026-11-01T18:00:00Z")] }) }).sources, NOW);
    assert(owes.ok && owes.answer.lines[0] === "Balance: -$5.00." && owes.answer.lines.includes("A balance below zero means the customer owes the store."), "a balance below zero is shown as one and explained");
  }

  console.log("\nwhat they bought");
  {
    const { sources } = fakeSources();
    const r = await runCustomerLookup("customer_purchases", { storeId: STORE, customerId: "c1" }, sources, NOW);
    assert(r.ok, "read");
    if (r.ok) {
      same([r.answer.title, r.answer.lines], ["Bought from the store", ["3 cards on 2 days, $12.00 in total."]], "only this customer's sales at this store are counted; a broken record is skipped");
      same(r.answer.rows, [["Nov 5, 2026", "Lightning Bolt", "Magic 2011", "Near Mint", "2", "$2.50"], ["Oct 2, 2026", "Sol Ring", "Commander", "—", "1", "$7.00"]], "latest first, card, set, condition, quantity and price each");
      assert(Boolean(r.answer.note?.includes("Only sales rung up with the customer attached to the ticket are here. Online orders are not linked to a customer.")), "it says what it cannot see");
      assert(r.answer === r.forModel && !PRIVATE.test(JSON.stringify(r.answer)), "no id of any kind, no staff member, no ticket");
    }
    // A period has a first day and a last day. "Last month" on Nov 16 is October and nothing after it.
    const buy = (period: Record<string, string>) => runCustomerLookup("customer_purchases", { storeId: STORE, customerId: "c1", args: { period: period as never } }, sources, NOW);
    const october = await buy({ period: "last_month" });
    assert(october.ok && october.answer.title === "Bought from the store: last month (Oct 1, 2026 to Oct 31, 2026)", "last month: the title says the words asked for and the days they came to");
    same(october.ok && [october.answer.lines, october.answer.rows], [["1 card on 1 day, $7.00 in total."], [["Oct 2, 2026", "Sol Ring", "Commander", "—", "1", "$7.00"]]], "and it holds October only: the November purchase is not in it or in its total");
    const month = await buy({ period: "month_to_date" });
    same(month.ok && [month.answer.title, month.answer.rows?.map((row) => row[1])], ["Bought from the store: this month (Nov 1, 2026 to Nov 16, 2026)", ["Lightning Bolt"]], "this month: November only");
    const range = await buy({ period: "range", from: "2026-10-01", to: "2026-10-31" });
    same(range.ok && [range.answer.title, range.answer.rows?.length], ["Bought from the store: Oct 1, 2026 to Oct 31, 2026", 1], "a range of days: both ends included, nothing after the last day");
    const oneDay = await buy({ period: "date", date: "2026-11-05" });
    same(oneDay.ok && [oneDay.answer.title, oneDay.answer.rows?.length], ["Bought from the store: Nov 5, 2026", 1], "one day");
    const old = await buy({ period: "range", from: "2025-01-01", to: "2025-12-31" });
    assert(old.ok && old.answer.lines[0] === "No purchases on file for this customer in that time: Jan 1, 2025 to Dec 31, 2025." && old.answer.rows === undefined, "a period long ago is allowed (sale records are kept for good) and, with nothing in it, says so");
    const future = await buy({ period: "date", date: "2026-12-01" });
    assert(!future.ok && future.reason === "bad_period" && future.message.includes("hasn't happened yet"), "a day that has not happened is refused with the reason, never answered as empty");
    const backwards = await buy({ period: "range", from: "2026-11-10", to: "2026-11-01" });
    assert(!backwards.ok && backwards.reason === "bad_period", "days the wrong way round are refused");
    const everything = await runCustomerLookup("customer_purchases", { storeId: STORE, customerId: "c1" }, sources, NOW);
    assert(everything.ok && everything.answer.title === "Bought from the store" && everything.answer.rows!.length === 2, "no period is everything on file");
    const notYet = await runCustomerLookup("customer_purchases", { storeId: STORE, customerId: "c1" }, fakeSources({ salesForCustomer: async () => null }).sources, NOW);
    assert(!notYet.ok && notYet.reason === "unavailable", "a sale-record store that cannot answer by customer yet: said so, never an empty table");
    same([readCustomerLookupArgs({ period: "last_month", storeId: "x", customerId: "y" }), readCustomerLookupArgs({ period: "date", date: "2026-11-05" }), readCustomerLookupArgs({ period: "range", from: "2026-10-01", to: "2026-10-31" }), readCustomerLookupArgs(null), readCustomerLookupArgs({ fromDay: "2026-11-01" })],
      [{ ok: true, args: { period: { period: "last_month" } } }, { ok: true, args: { period: { period: "date", date: "2026-11-05" } } }, { ok: true, args: { period: { period: "range", from: "2026-10-01", to: "2026-10-31" } } }, { ok: true, args: {} }, { ok: true, args: {} }], "arguments: the sales lookups' period form, or nothing; anything else in the form is ignored");
    same([readCustomerLookupArgs({ period: "october" }).ok, readCustomerLookupArgs({ period: "date" }).ok, readCustomerLookupArgs({ period: "date", date: "2026-02-30" }).ok, readCustomerLookupArgs({ period: "range", from: "2026-10-01" }).ok, readCustomerLookupArgs({ period: 5 }).ok], [false, false, false, false, false], "a period that does not read is an error, never quietly everything");
    same(Object.keys(customerSale({ shopDay: "2026-11-05", quantity: 1, unitPrice: 2, name: "X", customerId: "c1", ticketId: "t", staffId: "s", storeId: STORE })!).sort(), ["condition", "name", "quantity", "setName", "shopDay", "unitPrice"], "a sale is copied field by field; who bought it, the ticket and the clerk are not copied");
  }

  console.log("\nwhat they sold to the store");
  {
    const { sources } = fakeSources();
    const r = await runCustomerLookup("customer_sales_to_us", { storeId: STORE, customerId: "c1" }, sources, NOW);
    assert(r.ok, "read");
    if (r.ok) {
      same(r.answer.lines, ["2 completed buybacks: $12.50 in cash and $40.00 in store credit."], "only paid orders of this customer at this store; open, cancelled, another store's and one with no completion date are left out");
      same(r.answer.rows, [["Nov 9, 2026", "B-1001", "Store credit", "$40.00", "12"], ["Oct 12, 2026", "B-1002", "Cash", "$12.50", "3"]], "date, order number, cash or credit, amount and card count");
      assert(!PRIVATE.test(JSON.stringify(r.answer)), "no name, email, phone, staff member, admin note or the customer's own note");
    }
    const none = await runCustomerLookup("customer_sales_to_us", { storeId: STORE, customerId: "c2" }, fakeSources({ ordersForCustomer: async () => [] }).sources, NOW);
    assert(none.ok && none.answer.lines[0] === "No completed buybacks on file for this customer.", "none says so");
    const flaky = await runCustomerLookup("customer_sales_to_us", { storeId: STORE, customerId: "c1" }, fakeSources({ cardCountForOrder: async () => { throw new Error("down"); } }).sources, NOW);
    assert(flaky.ok && flaky.answer.rows![0]![4] === "0", "a card count that cannot be read does not lose the whole answer");
  }

  console.log("\nthe route's handler");
  {
    const { sources, calls } = fakeSources();
    const audits: CustomerLookupAudit[] = [];
    let allow = true;
    const act = (body: unknown, more: { signedIn?: boolean; storeId?: string; staff?: { staffId: string; role?: string } | null } = {}) =>
      handleCustomerLookup({ body, storeId: more.storeId ?? STORE, session: { userId: "u1", role: "store" }, staff: more.staff === undefined ? { staffId: "clerk1", role: "clerk" } : more.staff, signedIn: more.signedIn ?? true }, { sources, now: () => NOW, allow: () => allow, audit: (line) => audits.push(line) });
    const shown = await act({ tool: "customer_credit", customerId: "c1", storeId: OTHER });
    assert(shown.status === 200 && shown.body.tool === "customer_credit" && shown.body.answer.lines[0] === "Balance: $15.75.", "a clerk opens a picked customer's store credit; a storeId in the body is ignored");
    const lastMonth = await act({ tool: "customer_purchases", customerId: "c1", period: "last_month" });
    assert(lastMonth.status === 200 && lastMonth.body.answer.rows?.length === 1 && lastMonth.body.answer.title.includes("last month"), "purchases, for a period");
    same([(await act({ tool: "customer_purchases", customerId: "c1", period: "someday" })).status, (await act({ tool: "customer_purchases", customerId: "c1", period: "date", date: "2026-12-01" })).status], [400, 400], "a period that does not read, or has not happened: 400, never everything");
    same((await act({ tool: "customer_sales_to_us", customerId: "c1" })).status, 200, "buybacks");
    calls.length = 0;
    const off = await act({ tool: "customer_credit", customerId: "c1" }, { signedIn: false, staff: null });
    assert(off.status === 403 && calls.length === 0, "a screen with nobody signed in: refused, nothing read");
    allow = false;
    assert((await act({ tool: "customer_credit", customerId: "c1" })).status === 429 && calls.length === 0, "the rate limit: refused, nothing read");
    allow = true;
    same(await Promise.all([null, [], {}, { tool: "store_credit", customerId: "c1" }, { tool: "customer_credit" }, { tool: "customer_credit", customerId: 7 }, { tool: "customer_credit", customerId: " " }, { tool: "customer_credit", customerId: "x".repeat(200) }, { tool: "run_sql", customerId: "c1" }].map(async (body) => (await act(body)).status)), [400, 400, 400, 400, 400, 400, 400, 400, 400], "no body, another tool's name, no id, an id that is not text, or one too long: 400");
    assert(calls.length === 0, "and none of those read anything");
    const [other, missing, noStore] = await Promise.all([act({ tool: "customer_credit", customerId: "c8" }), act({ tool: "customer_credit", customerId: "nobody" }), act({ tool: "customer_credit", customerId: "c9" })]);
    same([other.status, missing.status, noStore.status, other.body, missing.body], [404, 404, 404, noStore.body, noStore.body], "another store's customer, no such customer and a record with no store all get the same 404, so ids cannot be probed");
    assert((await act({ tool: "customer_credit", customerId: "c1" }, { storeId: OTHER })).status === 404, "another store's session cannot open this store's customer");
    assert(!/c1|c8|c9|nobody|Sam|Carter|15\.75/.test(JSON.stringify(audits)) && audits.some((a) => a.outcome === "shown" && a.tool === "customer_credit" && a.staffId === "clerk1" && a.rows === 4) && audits.some((a) => a.outcome === "not_this_store" && a.severity === "WARNING"), "every request is audited with who, which tool and how it ended, and never the customer id or what was shown");
    const broken = await handleCustomerLookup({ body: { tool: "customer_credit", customerId: "c1" }, storeId: STORE, session: { userId: "u1", role: "store" }, staff: null, signedIn: true }, { sources: fakeSources({ getLedger: async () => { throw new Error("SECRET sam.carter@example.com"); } }).sources, now: () => NOW, allow: () => true, audit: (line) => audits.push(line) });
    assert(broken.status === 500 && !JSON.stringify(broken.body).includes("SECRET") && !JSON.stringify(audits).includes("SECRET"), "a failure underneath is a plain 500; the error's text goes nowhere");
  }

  console.log("\nin the conversation");
  {
    clearUsageMemory();
    clearProposalMemory();
    const { loader, redaction } = fixtureLoader();
    type Call = { name: string; args: unknown };
    const script = (calls: Call[], say: string) => {
      const requests: AgentModelRequest[] = [];
      let at = 0;
      const model: AgentModel = async (request) => {
        requests.push(JSON.parse(JSON.stringify({ ...request, signal: undefined })) as AgentModelRequest);
        const next = calls[at++];
        return next ? { text: null, toolCalls: [{ id: `k${at}`, name: next.name, arguments: JSON.stringify(next.args) }], usage: { inputTokens: 100, outputTokens: 10 } } : { text: say, toolCalls: [], usage: { inputTokens: 100, outputTokens: 10 } };
      };
      return { model, requests, sent: () => JSON.stringify(requests) };
    };
    const base = (model: AgentModel, more: Partial<ShopAgentDeps> = {}): ShopAgentDeps => ({ model, modelName: "test-model", usage: createUsageStore(() => NOW), dailyLimit: 500, prices: TEST_PRICES, capMicro: 100_000_000, loader, redaction, now: () => NOW, today: () => "2026-11-16", allow: () => true, audit: () => {}, ...more });
    const clerk = { staffId: "clerk1", role: "clerk" };
    const ask = (message: string, model: AgentModel, body: Record<string, unknown>, more: Partial<ShopAgentDeps>) =>
      handleShopAgent({ body: { message, ...body }, storeId: STORE, session: { userId: "u1", role: "store" }, staff: clerk, setupNeeded: false }, base(model, more));
    const names = (requests: AgentModelRequest[]) => requests[0]!.tools.map((tool) => tool.name);

    same(CUSTOMER_FIGURES_TO_MODEL, true, "as shipped, a picked customer's figures go to the model (the owner confirmed it on Nov 17, 2026)");
    const shipped = fakeSources();
    const s = script([{ name: "customer_credit", args: { customer: "[customer 1]" } }], "[customer 1] has $43.50 in store credit.");
    const sr = await ask("how much credit does she have?", s.model, { customers: [{ id: "c2" }] }, { customers: { sources: shipped.sources } });
    assert(sr.status === 200 && JSON.stringify(shipped.calls) === JSON.stringify(["customer:c2", `ledger:${STORE}:c2`]) && sr.body.panels.length === 1 && sr.body.customerCards.length === 0 && sr.body.caution === undefined, "with the shipped setting the picked customer's credit is looked up in the turn, and only theirs");
    assert(!/Ana|Diaz|Jordan|Avery|example\.com|555-01|"c2"/.test(s.sent()), "and still no name, id, staff member, email or phone goes with it");

    console.log("  cards only (figures stay on the person's screen)");
    {
      const src = fakeSources();
      const m = script([{ name: "customer_credit", args: { customer: "[customer 1]" } }, { name: "customer_purchases", args: { customer: "[customer 1]" } }, { name: "customer_credit", args: { customer: "[customer 1]" } }], "They're ready for you to open.");
      const r = await ask("what's her credit and what has she bought?", m.model, { customers: [{ id: "c1" }] }, { customers: { sources: src.sources, figuresToModel: false } });
      assert(CUSTOMER_TOOLS.every((tool) => names(m.requests).includes(tool.name)), "the three tools are offered to a clerk");
      assert(r.status === 200 && JSON.stringify(r.body.customerCards) === JSON.stringify([{ tool: "customer_credit", customer: 1 }, { tool: "customer_purchases", customer: 1 }]) && r.body.panels.length === 0, "each lookup becomes one card for the person; asking twice does not make two");
      assert(src.calls.length === 0 && !/15\.75|40\.00|Lightning Bolt|B-1001/.test(m.sent()) && !PRIVATE.test(m.sent().replace(/\[customer 1\]/g, "")), "nothing is read and the model sees no figure, card or name; only that a card was shown");
      assert(m.sent().includes("You have not seen its contents"), "the model is told it has not seen the card");
      same(r.status === 200 && r.body.refs, [{ n: 1, id: "c1" }], "the browser is told which customer the token is, so it can open the card");
    }

    console.log("  figures to the model (only if the owner says so)");
    {
      const src = fakeSources();
      const on = { customers: { sources: src.sources, figuresToModel: true } };
      const m = script([{ name: "customer_credit", args: { customer: "[customer 1]" } }], "[customer 1] has $15.75 in store credit.");
      const r = await ask("how much credit does she have?", m.model, { customers: [{ id: "c1" }] }, on);
      assert(r.status === 200 && r.body.caution === undefined && r.body.panels.length === 1 && r.body.panels[0]!.tool === "customer_credit" && r.body.panels[0]!.customer === 1 && r.body.customerCards.length === 0, "the figure is looked up, the reply's balance passes the figure check, and the table is shown with which customer it is about");
      const toModel = JSON.stringify(m.requests[1]!.messages.slice(-1));
      assert(toModel.includes("15.75") && toModel.includes("[customer 1]") && toModel.includes("Order B-1001"), "the model gets the balance, the entries and order numbers, under the token");
      assert(!/Order reopened|Jordan|Avery|Trade-in|Spent in store|Sam|Carter|example\.com|555-01|admin-9|t-77/.test(m.sent()) && !/"c1"/.test(m.sent()), "and never the ledger's notes, a name, an id, an email or a phone");
      assert(r.status === 200 && JSON.stringify(r.body.panels[0]!.answer.rows).includes("Order reopened by Jordan Avery"), "the person's own table still has the notes");
      const lie = script([{ name: "customer_credit", args: { customer: "[customer 1]" } }], "[customer 1] has $43.50 in store credit.");
      const lr = await ask("how much credit does she have?", lie.model, { customers: [{ id: "c1" }] }, on);
      assert(lr.status === 200 && Boolean(lr.body.caution?.includes("43.50")), "a balance the lookup did not return (here, another customer's) is flagged");
      const noteFigure = script([{ name: "customer_credit", args: { customer: "[customer 1]" } }], "Done.");
      await ask("credit?", noteFigure.model, { customers: [{ id: "c1" }] }, { customers: { sources: fakeSources({ getLedger: async () => ({ balance: { balance: 1 }, entries: [entry("z", "c1", "issued", 1, "2026-11-01T18:00:00Z", { note: "owes $777 to Ana Diaz" })] }) }).sources, figuresToModel: true } });
      assert(!noteFigure.sent().includes("777") && !noteFigure.sent().includes("Ana"), "a figure or a name inside a ledger note does not reach the model");

      src.calls.length = 0;
      const sneak = script([{ name: "customer_credit", args: { customer: "[customer 2]" } }, { name: "customer_credit", args: { customer: "c2" } }, { name: "customer_credit", args: { customer: "Ana Diaz" } }, { name: "customer_purchases", args: { customer: "[customer 1] [customer 2]", customerId: "c2", storeId: OTHER } }], "I can only look up a customer you've picked.");
      const sn = await ask("and what about the other one?", sneak.model, { customers: [{ id: "c1" }] }, on);
      assert(sn.status === 200 && sn.body.panels.length === 0 && src.calls.length === 0, "a token that was not picked, a raw id, a name, or two tokens at once: refused in code, and nothing is read");
      assert(JSON.stringify(sneak.requests[1]!.messages.slice(-1)).includes("has not been picked"), "the model is told to ask the person to pick the customer");
      const foreign = await ask("credit?", script([], "x").model, { refs: [{ n: 1, id: "c8" }] }, on);
      assert(foreign.status === 400, "a browser that sends another store's customer as a token: the whole request is refused");

      const two = script([{ name: "customer_credit", args: { customer: "[customer 2]" } }], "[customer 2] has $43.50.");
      const tr = await ask("and her credit?", two.model, { refs: [{ n: 1, id: "c1" }], customers: [{ id: "c2" }] }, on);
      assert(tr.status === 200 && tr.body.panels[0]?.customer === 2 && src.calls.includes(`ledger:${STORE}:c2`) && !src.calls.includes(`ledger:${STORE}:c1`), "with two customers in the conversation, the token decides whose records are read");

      const unavailable = script([{ name: "customer_purchases", args: { customer: "[customer 1]" } }], "That can't be looked up yet.");
      const ur = await ask("what did she buy?", unavailable.model, { customers: [{ id: "c1" }] }, { customers: { sources: fakeSources({ salesForCustomer: async () => null }).sources, figuresToModel: true } });
      assert(ur.status === 200 && ur.body.panels.length === 0 && JSON.stringify(unavailable.requests[1]!.messages.slice(-1)).includes("cannot be looked up yet"), "purchases before the sale-record store can answer by customer: said so, no empty table");
    }

    console.log("  periods, tokens and posts");
    {
      const src = fakeSources();
      const on = { customers: { sources: src.sources, figuresToModel: true } };
      const oct = script([{ name: "customer_purchases", args: { customer: "[customer 1]", period: "last_month" } }], "[customer 1] bought one card last month, a Sol Ring for $7.00.");
      const or = await ask("what did he buy last month?", oct.model, { customers: [{ id: "c1" }] }, on);
      assert(or.status === 200 && or.body.caution === undefined && or.body.panels[0]?.answer.title.includes("last month (Oct 1, 2026 to Oct 31, 2026)") === true && or.body.panels[0]!.answer.rows!.length === 1 && !JSON.stringify(oct.requests[1]!.messages.slice(-1)).includes("Lightning Bolt"), "\"last month\" in the conversation: the model is given October only");
      assert(JSON.stringify(oct.requests[0]!.tools.find((tool) => tool.name === "customer_purchases")?.parameters).includes("last_month"), "the tool's form offers the sales lookups' periods");
      const bad = script([{ name: "customer_purchases", args: { customer: "[customer 1]", period: "october" } }, { name: "customer_purchases", args: { customer: "[customer 1]", period: "date", date: "2027-01-01" } }], "I couldn't look that up.");
      src.calls.length = 0;
      const br = await ask("what did he buy in october?", bad.model, { customers: [{ id: "c1" }] }, on);
      assert(br.status === 200 && br.body.panels.length === 0 && !src.calls.some((call) => call.startsWith("sales:")), "a period that does not read, or a day that has not happened: no table, and the model is told why");
      assert(JSON.stringify(bad.requests[1]!.messages.slice(-1)).includes("period is not one of the listed periods") && JSON.stringify(bad.requests[2]!.messages.slice(-1)).includes("hasn't happened yet"), "each refusal carries its reason back to the model");
      const cardsPeriod = script([{ name: "customer_purchases", args: { customer: "[customer 1]", period: "last_month" } }, { name: "customer_purchases", args: { customer: "[customer 1]" } }], "They're ready for you to open.");
      const cr = await ask("what did he buy last month, and ever?", cardsPeriod.model, { customers: [{ id: "c1" }] }, { customers: { sources: src.sources, figuresToModel: false } });
      same(cr.status === 200 && cr.body.customerCards, [{ tool: "customer_purchases", customer: 1, period: { period: "last_month" } }, { tool: "customer_purchases", customer: 1 }], "cards mode: the card carries the period asked for, so the table that opens is for those days");

      const stray = script([], "Pick the customer first, or give me a customer token like [customer 7]. [customer 1] is the one you picked.");
      const sr2 = await ask("who are our best customers?", stray.model, { customers: [{ id: "c1" }] }, on);
      same(sr2.status === 200 && sr2.body.text, "Pick the customer first, or give me a customer token like that customer. [customer 1] is the one you picked.", "a token for nobody in the conversation never reaches the person as bare brackets; a real one is kept for the name to be put back");
      const prompt = buildAgentPrompt(NOW, { customers: "figures" });
      assert(prompt.includes(PICK_CUSTOMER_FIRST) && prompt.includes('never say "token"') && prompt.includes("only when the person asks about that customer's store credit") && prompt.includes("Never say you opened it") && prompt.includes("do not offer the store credit list for it") && prompt.includes("IS the store credit list: call store_credit") && prompt.includes("say a public post can't name a customer"), "the model is told: one wording for picking, never mention tokens, look up only when asked, never say a card is opened, the credit list is for credit and not for spending, and a post names no customer");
      const unpicked = script([{ name: "customer_credit", args: { customer: "[customer 3]" } }], "x");
      await ask("her credit?", unpicked.model, { customers: [{ id: "c1" }] }, on);
      assert(JSON.stringify(unpicked.requests[1]!.messages.slice(-1)).includes("About a customer…") && JSON.stringify(unpicked.requests[1]!.messages.slice(-1)).includes("do not show them a token"), "the tool's own refusal gives the same wording");

      // A customer who is only mentioned is not looked up, whatever the model does.
      src.calls.length = 0;
      const mention = script([{ name: "customer_credit", args: { customer: "[customer 1]" } }, { name: "customer_purchases", args: { customer: "[customer 1]" } }], "Noted. Want me to look up their credit, purchases or buybacks?");
      const mr = await ask("he was in earlier asking about trades", mention.model, { customers: [{ id: "c1" }] }, on);
      assert(mr.status === 200 && src.calls.length === 0 && mr.body.panels.length === 0 && mr.body.customerCards.length === 0 && JSON.stringify(mention.requests[1]!.messages.slice(-1)).includes("did not ask about this customer"), "a customer who was only mentioned: a model that reaches for their records anyway reads nothing, in either mode");
      const follow = script([{ name: "customer_credit", args: { customer: "[customer 1]" } }], "[customer 1] has $15.75 in store credit.");
      const fr = await ask("and his?", follow.model, { customers: [{ id: "c1" }], history: [{ role: "user", text: "what's her store credit?" }, { role: "assistant", text: "She has $43.50." }] }, on);
      assert(fr.status === 200 && fr.body.panels.length === 1, "a follow-up (\"and his?\") rides on the question before it");
      same([asksAboutACustomer("is she owed anything?"), asksAboutACustomer("what has he bought from us, and what has he sold us?"), asksAboutACustomer("how much does Sam have?"), asksAboutACustomer("any trade-ins from her?"), asksAboutACustomer("he was in earlier asking about trades"), asksAboutACustomer("say hi to her for me"), asksAboutACustomer("and his?"), asksAboutACustomer("and his?", [{ role: "assistant", text: "store credit is $5" }]), asksAboutACustomer("and his?", [{ role: "user", text: "her balance?" }])], [true, true, true, true, false, false, false, false, true], "what counts as asking about a customer; only the person's own earlier words carry a follow-up");

      // A public post is never about a customer.
      const owner = { staffId: "owner1", role: "owner" };
      const drafts: string[] = [];
      const postDeps = (model: AgentModel): ShopAgentDeps => ({ ...base(model, on), posts: { store: createProposalStore(() => NOW), connected: () => true, allowedHosts: () => [] } });
      const post = async (calls: Call[], message: string) => {
        const m = script(calls, "I can't put a customer's details in a public post.");
        const wrapped: AgentModel = async (request) => { if (request.tools.length === 0) drafts.push(JSON.stringify(request.messages)); return m.model(request); };
        const r = await handleShopAgent({ body: { message, customers: [{ id: "c1" }], turnId: `turn-customer-post-${drafts.length}-${Math.random().toString(16).slice(2, 10)}` }, storeId: STORE, session: { userId: "u1", role: "store" }, staff: owner, setupNeeded: false }, postDeps(wrapped));
        return { r, m };
      };
      const tokenPost = await post([{ name: "draft_discord_post", args: { brief: "Congratulate [customer 1] on their trade-in." } }], "post a thank you to him on discord");
      assert(tokenPost.r.status === 200 && tokenPost.r.body.proposal === undefined && drafts.length === 0 && tokenPost.m.sent().includes("can't be about a customer"), "a brief that names a customer by token: no draft, and the Writer is never called");
      const figurePost = await post([{ name: "customer_credit", args: { customer: "[customer 1]" } }, { name: "draft_discord_post", args: { brief: "One of our regulars has $15.75 in store credit waiting." } }], "post his balance on discord");
      assert(figurePost.r.status === 200 && figurePost.r.body.proposal === undefined && drafts.length === 0 && figurePost.m.sent().includes("can't carry figures from a customer"), "a brief carrying a figure from a customer's records looked up this turn: no draft");
    }

    console.log("  switched off, and who may ask");
    {
      const src = fakeSources();
      const none = script([{ name: "customer_credit", args: { customer: "[customer 1]" } }], "I can't look up one customer here.");
      const r = await ask("her credit?", none.model, { customers: [{ id: "c1" }] }, {});
      assert(!names(none.requests).some((name) => name.startsWith("customer_")) && r.status === 200 && r.body.customerCards.length === 0 && r.body.panels.length === 0, "without the customer sources the tools are not offered, and a model that calls one anyway gets nothing");
      const nobody = await handleShopAgent({ body: { message: "her credit?", customers: [{ id: "c1" }] }, storeId: STORE, session: { userId: "u1", role: "store" }, staff: null, setupNeeded: false }, base(script([], "x").model, { customers: { sources: src.sources, figuresToModel: true } }));
      assert(nobody.status === 403 && src.calls.length === 0, "a screen with nobody signed in cannot ask at all");
    }

    console.log("  what the model is told");
    {
      const cards = buildAgentPrompt(NOW, { customers: "cards" });
      const figures = buildAgentPrompt(NOW, { customers: "figures" });
      const off = buildAgentPrompt(NOW, {});
      assert(cards.includes("You never see its contents") && !cards.includes("You may state the figures"), "cards: it never sees the contents and cannot answer follow-ups from them");
      assert(figures.includes("You may state the figures") && figures.includes("never state or guess one") && figures.includes("You cannot rank or compare customers") && figures.includes("Never bring one customer's figures into an answer about another"), "figures: it may state them, never a name or contact detail, and never compares customers");
      assert(off.includes("You cannot look up one customer's details") && !off.includes("customer_credit"), "off: it says it cannot, and the tools are not named");
    }
  }

  console.log("\nin the browser");
  {
    same(confirmsFor({ confirms: ["store_credit"], customerCards: [{ tool: "customer_credit", customer: 2 }] }), [{ tool: "store_credit", state: "locked" }, { tool: "customer_credit", customer: 2, state: "locked" }], "cards arrive locked: lists first, then one customer's");
    same([confirmLabel("customer_credit", "Ana Diaz"), confirmLabel("customer_purchases", "Ana Diaz"), confirmLabel("customer_sales_to_us"), confirmLabel("store_credit")], ["Ana Diaz: store credit", "Ana Diaz: what they bought", "This customer: what they sold to the store", "Store credit list"], "a card is headed with the customer's name, which only the browser knows");
    const reply = readAgentReply(true, { text: "Ready.", panels: [{ tool: "customer_credit", customer: 1, answer: { title: "Store credit", lines: ["Balance: $1.00."], asOf: NOW.toISOString() } }], customerCards: [{ tool: "customer_credit", customer: 2 }, { tool: 5, customer: 1 }, { tool: "customer_credit", customer: "2" }, null], refs: [{ n: 2, id: "c2" }] });
    assert(reply.kind === "reply" && reply.panels[0]!.customer === 1 && JSON.stringify(reply.customerCards) === JSON.stringify([{ tool: "customer_credit", customer: 2 }]), "the reply's customer cards and tables are read; malformed ones are dropped");
    const answer = { title: "Store credit", lines: ["Balance: $1.00."], asOf: NOW.toISOString() };
    same([readCustomerCardReply(true, { tool: "customer_credit", answer }, "customer_credit").kind, readCustomerCardReply(true, { tool: "customer_purchases", answer }, "customer_credit").kind, readCustomerCardReply(false, { error: "That customer isn't on file for this store. Pick them again." }, "customer_credit"), readCustomerCardReply(true, "junk", "customer_credit").kind], ["answer", "error", { kind: "error", message: "That customer isn't on file for this store. Pick them again." }, "error"], "the route's answer is read; an answer for a different tool, an error and junk are not shown as a table");
    const items: ChatItem[] = [{ id: 1, kind: "assistant", text: "Ready.", panels: [], confirms: [{ tool: "customer_credit", customer: 2, state: "shown", answer }] }];
    same((relockItems(items)[0] as Extract<ChatItem, { kind: "assistant" }>).confirms, [{ tool: "customer_credit", customer: 2, state: "locked" }], "closing the drawer puts an opened customer card back behind its button, still tied to its customer");
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
main();
