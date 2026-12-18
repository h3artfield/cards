/** Synthetic shift fixtures. No model, Firestore, shop accounts or credentials required. */
import { runAgentTurn } from "../src/lib/shop-assistant/agent";
import type { StoredSale } from "../src/lib/shop-assistant/load";
import assert from "node:assert/strict";
import type { InventoryItem } from "../src/lib/types";
import { handleShopAssistant, type ShopAssistantAudit } from "../src/lib/shop-assistant/handle";
import { createShopDataLoader } from "../src/lib/shop-assistant/load";
import { readShopReply } from "../src/lib/shop-assistant/detect";
import {
  SHIFT_QUESTIONS,
  shiftQuestion,
  type ShiftQuestion,
} from "../src/lib/shop-assistant/shift-questions";

async function run() {
  const now = new Date("2026-12-16T12:00:00Z");
  const reads: string[] = [];
  const audit: ShopAssistantAudit[] = [];
  const denied = async (): Promise<never> => {
    throw new Error("Unexpected data source");
  };
  const loader = createShopDataLoader({
    getCustomers: denied,
    getTradeCreditEntries: denied,
    getSettings: denied,
    getActiveRules: denied,
    getInventory: async (id) => {
      reads.push(id + "/stock");
      if (id === "down") throw Error("protected diagnostics");
      if (id === "empty") return [];
      const item = {
        storeId: id,
        id: "1",
        source: "manual",
        category: "magic",
        displayName: id + " Lotus",
        productName: id + " Lotus",
        status: "on_hand",
        listPrice: 12,
        quantityOnHand: 4,
        quantityReserved: 1,
        acquiredAt: "2026-01-01T12:00:00Z",
        shelfLocation: "A1",
        suggestedLocation: "B1",
      } as InventoryItem;
      return [item, { ...item, id: "2", quantityReserved: 4, productName: "Reserved" }];
    },
    getSales: async (id) => {
      reads.push(id + "/sales");
      if (id === "ledger-down") throw Error("sales failure");
      if (id !== "selling") return [];
      const sale = (inventoryItemId: string, at: string, quantity: number, inferred = false): StoredSale => ({
        inventoryItemId,
        at,
        quantity,
        inferred,
        name: "Lotus " + inventoryItemId,
        shopDay: at.slice(0, 10),
        channel: "in_store",
        unitPrice: 1,
        customerId: "not-for-display",
        orderId: "not-for-display",
      });
      return [
        sale("1", "2026-12-09T06:00:00Z", 4),
        sale("1", "2026-12-09T05:59:59Z", 3),
        sale("1", "2026-12-12T06:00:00Z", 10, true),
        sale("1", "2026-12-16T06:00:00Z", 20),
        sale("1", "2026-12-02T05:59:59Z", 30),
        sale("2", "2026-12-16T05:59:59Z", 1),
        sale("gone", "2026-12-12T06:00:00Z", 2),
      ];
    },
    getOpenOrders: async (id) => {
      reads.push(id + "/orders");
      if (id === "partial" || id === "down") throw Error("protected diagnostics");
      return id === "empty"
        ? []
        : [
            {
              orderNumber: "DEMO1",
              status: "processing",
              createdAt: "2026-12-15T00:00:00Z",
              cardCount: 0,
              cardsProcessedCount: 0,
            },
          ];
    },
  });
  function ask(id: string, key: ShiftQuestion, staff = true, allowed = true) {
    return handleShopAssistant(
      {
        body: { query: SHIFT_QUESTIONS[key].question, storeId: "wrong" },
        storeId: id,
        session: { userId: "tester", role: "store" },
        setupNeeded: false,
        staff: staff ? { staffId: "clerk" } : null,
      },
      {
        loader,
        choose: denied,
        redact: denied,
        spend: { allow: denied, record: denied },
        allow: () => allowed,
        now: () => now,
        audit: (entry) => audit.push(entry),
      },
    );
  }
  async function answer(id: string, key: ShiftQuestion) {
    const result = await ask(id, key);
    const reply = readShopReply(result.status === 200, result.status, result.body);
    assert.equal(reply.kind, "answer");
    assert.equal(reply.tool, key);
    return reply.answer;
  }
  assert.equal(shiftQuestion("What should I do first?"), "shift_brief");
  assert.equal(shiftQuestion("What should I do first? Cancel an order."), null);
  assert.equal((await ask("a", "shift_brief", false)).status, 403);
  assert.equal((await ask("a", "shift_brief", true, false)).status, 429);
  assert.equal(reads.length, 0);
  const brief = await answer("alpha", "shift_brief");
  assert.match(brief.lines[0], /DEMO1/);
  assert.match(brief.lines[1], /alpha Lotus/);
  assert.match(brief.lines[2], /\$36.00/);
  assert.doesNotMatch(JSON.stringify(brief), /Reserved/);
  assert.equal(brief.href, "/admin");
  assert.deepEqual(reads.sort(), ["alpha/orders", "alpha/sales", "alpha/stock"]);
  assert.equal((await answer("beta", "shift_orders")).rows?.[0][0], "DEMO1");
  assert(!reads.includes("beta/stock"));
  assert.equal((await answer("beta", "shift_moves")).rows?.[0][0], "beta Lotus");
  assert.equal((await answer("alpha", "shift_slow")).rows?.[0][2], "3");
  assert.equal(reads.length, 5);
  assert.match((await answer("empty", "shift_brief")).lines[0], /no available rows/);
  const partial = await answer("partial", "shift_brief");
  assert.match(partial.title, /Partial/);
  assert.match(partial.note ?? "", /unavailable/);
  const down = await ask("down", "shift_brief");
  assert.equal(down.status, 500);
  assert.doesNotMatch(JSON.stringify(down), /diagnostics/);
  assert(audit.every((entry) => entry.costMicro === 0));
  for (const text of [
    "Could you give me a morning briefing?",
    "What should we tackle first?",
    "Shift priorities",
  ]) {
    assert.equal(shiftQuestion(text), "shift_brief");
  }
  for (const text of [
    "What should we reorder?",
    "Which cards do I need to restock first?",
    "What is running low?",
    "Compare sales for the last two weeks",
  ]) {
    assert.equal(shiftQuestion(text), "shift_restock");
  }
  assert.equal(shiftQuestion("What should we reorder for Dave?"), null);
  assert.equal((await ask("selling", "shift_restock", false)).status, 403);
  const quiet = await answer("selling", "shift_slow");
  assert.equal(quiet.rows, undefined);
  const check = await answer("selling", "shift_restock");
  assert.match(
    check.lines[0],
    /7 from 2026-12-09 through 2026-12-15, versus 3 from 2026-12-02 through 2026-12-08/,
  );
  assert.deepEqual(check.rows, [
    ["Lotus 2", "", "1", "0", "0"],
    ["Lotus 1", "", "4", "3", "3"],
  ]);
  assert.match(check.note ?? "", /Excluded 1 listing/);
  assert.doesNotMatch(JSON.stringify(check), /not-for-display/);
  assert(!reads.includes("selling/orders"));
  assert.match((await answer("selling", "shift_brief")).lines[1], /Lotus 2/);
  assert.match((await answer("ledger-down", "shift_brief")).note ?? "", /Sales unavailable/);
  assert.equal((await ask("ledger-down", "shift_restock")).status, 500);
  assert.match((await answer("empty", "shift_restock")).lines[1], /No recorded sales/);
  for (const enabled of [false, true]) {
    let turn = 0;
    const result = await runAgentTurn(
      {
        message: "Before ordering, what should I check?",
        history: [],
        storeId: "selling",
        session: { userId: "a", role: "store" },
      },
      {
        loader,
        now,
        shiftChecks: enabled,
        model: async (request) => {
          assert.equal(
            request.tools.some((t) => t.name === "shift_restock"),
            enabled,
          );
          assert.equal(
            request.tools.some((t) => t.name === "shift_brief"),
            enabled,
          );
          assert.doesNotMatch(JSON.stringify(request), /not-for-display/);
          return turn++ === 0
            ? { text: null, toolCalls: [{ id: "card", name: "shift_restock", arguments: "{}" }] }
            : { text: "Review availability.", toolCalls: [] };
        },
      },
    );
    assert.equal(result.panels.length, enabled ? 1 : 0);
    if (enabled) assert.deepEqual(result.panels[0].answer.rows, check.rows);
  }
  console.log("sales window, channel holds, separate listings, missing records and scripted chat tools: ok");
  console.log("shift briefing, follow-ups, role gate, store separation and partial reads: ok");
}

void run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
