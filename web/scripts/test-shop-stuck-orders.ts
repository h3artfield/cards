/**
 * "What's stuck?": the read-only list of buyback orders that have stopped. What the loader keeps of an order,
 * what the answer says, and that nothing about the customer can reach it. No Firestore, no OpenAI.
 *
 *   npx tsx scripts/test-shop-stuck-orders.ts
 */
import { describeOrderPipeline } from "../src/lib/processing/order-pipeline-status";
import { agentToolDefinitions } from "../src/lib/shop-assistant/agent-tools";
import { fallbackChooseTool } from "../src/lib/shop-assistant/choose";
import { createShopDataLoader, openOrderRow } from "../src/lib/shop-assistant/load";
import { getShopTool, listChooserTools, runShopTool } from "../src/lib/shop-assistant/registry";
import { STUCK_ORDERS_MAX_ROWS, listStuckOrders, stuckOrdersAnswer } from "../src/lib/shop-assistant/tools/stuck-orders";
import type { ShopOpenOrder } from "../src/lib/shop-assistant/types";
import { FIXTURE_NOW as NOW, FIXTURE_STORE as STORE, fixtureLoader, fixtureOpenOrders } from "./shop-agent-fixtures";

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

const PRIVATE = ["Sam", "Carter", "sam.carter", "555-0100", "do not show", "412.5", "c1", "c2", '"o1"'];
const holdsPrivate = (value: unknown) => PRIVATE.filter((word) => JSON.stringify(value).includes(word));

async function main() {
  console.log("what the loader keeps of an order");
  {
    const raw = fixtureOpenOrders();
    const row = openOrderRow(raw[0]!)!;
    same(Object.keys(row).sort(), ["cardCount", "cardsProcessedCount", "createdAt", "lastCompletedStep", "orderNumber", "processingHeartbeatAt", "processingStartedAt", "status", "submittedAt"], "only the number, the status, the times and the counts");
    same(holdsPrivate(row), [], "no customer, no offer, no note, no order id");
    assert(openOrderRow(raw[6]!) === null, "a paid order is left out");
    assert(openOrderRow({ ...raw[0]!, status: "cancelled" }) === null, "a cancelled order is left out");
    assert(openOrderRow({ ...raw[0]!, status: "something_new" }) === null, "an unknown status is left out, not guessed");
    assert(openOrderRow({ ...raw[0]!, orderNumber: "  " }) === null && openOrderRow({ ...raw[0]!, orderNumber: 7 }) === null, "no order number, no row");
    const odd = openOrderRow({ orderNumber: "BB-9", status: "processing", cardCount: "8", cardsProcessedCount: -2, createdAt: 5, processingHeartbeatAt: { x: 1 } })!;
    same([odd.cardCount, odd.cardsProcessedCount, odd.createdAt, odd.processingHeartbeatAt], [0, 0, "", undefined], "odd shapes become nothing, never a crash");
    assert(openOrderRow({ orderNumber: "x".repeat(500), status: "processing" })!.orderNumber.length === 120, "an overlong number is cut");
  }

  console.log("\nthe loader");
  {
    const { loader, reads } = fixtureLoader();
    const data = await loader.load(STORE, ["openOrders"]);
    same(data.openOrders.map((o) => o.orderNumber), ["BB-1001", "BB-1002", "BB-1003", "BB-1004", "BB-1005", "BB-1006"], "the six open orders, the paid one dropped");
    same(reads, [`openOrders:${STORE}`], "nothing else is read for this question");
    same(holdsPrivate(data), [], "nothing private is in what a tool is handed");
    await loader.load(STORE, ["openOrders"]);
    same(reads.length, 1, "a second question within the minute reads nothing again");
    const other = await loader.load("another-store", ["openOrders"]);
    assert(reads.includes("openOrders:another-store") && other.storeId === "another-store", "another store is read for itself, never from this store's copy");
    const noOrders = await createShopDataLoader({ getInventory: async () => [], getCustomers: async () => [], getTradeCreditEntries: async () => [], getSettings: async () => ({}) as never, getActiveRules: async () => [] }).load(STORE, ["openOrders"]);
    same(noOrders.openOrders, [], "a route with no way to read orders gives none");
    const other2 = await loader.load(STORE, ["inventory"]);
    same(other2.openOrders, [], "a tool that did not ask for orders gets none");
  }

  const orders = fixtureOpenOrders().map(openOrderRow).filter((row): row is ShopOpenOrder => row !== null);

  console.log("\nwhich orders are listed");
  {
    const { rows, open } = listStuckOrders(orders, NOW);
    same(open, 6, "six are open");
    same(rows.map((r) => [r.orderNumber, r.state, r.todo]), [["BB-1001", "stuck", "Retry or cancel"], ["BB-1003", "no_cards", "Cancel"], ["BB-1002", "failed", "Retry or cancel"]], "stuck, no cards and failed; longest stopped first; busy, waiting and drafts are not listed");
    for (const row of rows) {
      const order = orders.find((o) => o.orderNumber === row.orderNumber)!;
      const page = describeOrderPipeline({ order, cardCount: order.cardCount, cardsProcessedCount: order.cardsProcessedCount, nowMs: NOW.getTime() });
      same([row.headline, row.state], [page.headline, page.state], `${row.orderNumber}: the same words and state as the Orders page`);
      assert(row.todo.includes("Retry") === page.canRetry, `${row.orderNumber}: Retry is suggested only where the page offers it`);
    }
    same(listStuckOrders([], NOW), { rows: [], open: 0 }, "no orders, nothing listed");
    const later = new Date(NOW.getTime() + 10 * 60_000);
    assert(listStuckOrders(orders, later).rows.some((r) => r.orderNumber === "BB-1004" && r.state === "stuck"), "a busy order that then goes quiet for 5 minutes becomes stuck");
  }

  console.log("\nthe answer");
  {
    const answer = stuckOrdersAnswer(orders, NOW);
    same(answer.title, "Buyback orders that have stopped", "title");
    same(answer.lines, ["3 buyback orders have stopped and need someone to look. 6 buyback orders are open."], "the count of stopped and of open");
    same(answer.columns, ["Order", "What happened", "What to do"], "columns");
    same(answer.rows!.map((r) => r[0]), ["BB-1001", "BB-1003", "BB-1002"], "one row an order");
    assert(answer.rows![0]![1]!.startsWith("Stuck: 3 of 8 cards done, nothing for 3 hours"), `the stuck line: ${answer.rows![0]![1]}`);
    assert(/Retry and Cancel are buttons on the Orders page/.test(answer.note ?? "") && /cannot press either/.test(answer.note ?? ""), "it says where the buttons are and that the assistant cannot press them");
    same([answer.href, answer.hrefLabel], ["/admin", "Open Orders"], "a link to the Orders page");
    same(holdsPrivate(answer), [], "nothing private in the answer");
    assert(!/worker|heartbeat|job_failed|card_complete/i.test(JSON.stringify(answer)), "no machinery words");

    const one = stuckOrdersAnswer(orders.filter((o) => o.orderNumber === "BB-1003" || o.orderNumber === "BB-1004"), NOW);
    same(one.lines, ["1 buyback order has stopped and needs someone to look. 2 buyback orders are open."], "one stopped: singular");
    const fine = stuckOrdersAnswer(orders.filter((o) => ["BB-1004", "BB-1005", "BB-1006"].includes(o.orderNumber)), NOW);
    same([fine.lines, fine.rows, fine.note], [["No buyback orders are stuck right now. 3 buyback orders are open."], undefined, undefined], "nothing stuck: says so, no table");
    const single = stuckOrdersAnswer(orders.filter((o) => o.orderNumber === "BB-1005"), NOW);
    same(single.lines, ["No buyback orders are stuck right now. 1 buyback order is open."], "one open");
    same(stuckOrdersAnswer([], NOW).lines, ["There are no open buyback orders."], "none open");

    const many = Array.from({ length: 40 }, (_, i): ShopOpenOrder => ({ ...orders[0]!, orderNumber: `BB-${2000 + i}` }));
    const capped = stuckOrdersAnswer(many, NOW);
    same(capped.rows!.length, STUCK_ORDERS_MAX_ROWS, "a long list is capped");
    assert(capped.lines[0]!.startsWith("40 buyback orders have stopped") && /Showing the 25 that stopped longest ago, of 40\./.test(capped.note ?? ""), "the full count is still said, and that it was cut");
  }

  console.log("\nas a tool");
  {
    const tool = getShopTool("stuck_orders")!;
    same([tool.sensitive, tool.chatOnly ?? false, tool.needs], [false, false, ["openOrders"]], "not sensitive, offered in the box and the conversation, reads only open orders");
    assert(/only reads/.test(tool.describe) && /cannot retry or cancel/.test(tool.describe), "the description says it cannot retry or cancel");
    same(tool.validateArgs({ orderNumber: "BB-1", action: "retry", storeId: "x" }), { ok: true, args: {} }, "it takes no arguments: an order, an action or a store handed to it is ignored");
    assert(listChooserTools().some((t) => t.id === "stuck_orders"), "the search box may pick it");
    const def = agentToolDefinitions().find((d) => d.name === "stuck_orders");
    same(def?.parameters, { type: "object", properties: {} }, "the model is given no parameters to fill");
    const { loader } = fixtureLoader();
    const run = runShopTool("stuck_orders", {}, await loader.load(STORE, tool.needs), { now: NOW });
    assert(run.ok && run.answer.rows?.length === 3, "runs through the registry on loaded data");
  }

  console.log("\nthe search box without a model");
  {
    for (const q of ["what's stuck?", "what is stuck", "any orders stuck?", "are any buybacks stuck", "which buyback orders failed?", "is there a stuck order", "any buy-backs not processing?"]) {
      same(fallbackChooseTool(q, NOW)?.tool, "stuck_orders", `"${q}" asks for the stuck list`);
    }
    for (const q of ["how are sales today?", "who has store credit?", "is lightning bolt in stock?", "what sold best last week?"]) {
      assert(fallbackChooseTool(q, NOW)?.tool !== "stuck_orders", `"${q}" does not`);
    }
    for (const q of ["retry order BB-1001", "cancel the stuck order", "please cancel BB-1003"]) {
      const picked = fallbackChooseTool(q, NOW);
      assert(picked === null || picked.tool === "stuck_orders", `"${q}": at most the list is shown; nothing can retry or cancel`);
    }
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
main();
