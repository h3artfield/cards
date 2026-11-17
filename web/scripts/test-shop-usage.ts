/**
 * Phase 1b, part 1: the daily count and the monthly spending cap. Uses the
 * in-memory store (no Firestore) and invented prices; no OpenAI.
 *
 *   npx tsx scripts/test-shop-usage.ts
 */
import { handleShopAgent, type ShopAgentAudit, type ShopAgentDeps } from "../src/lib/shop-assistant/agent-handle";
import { chooseShopTool } from "../src/lib/shop-assistant/choose";
import { handleShopAssistant, type ShopAssistantDeps } from "../src/lib/shop-assistant/handle";
import { MODEL_PRICES, costMicroDollars, monthlyCapMicro, priceFor } from "../src/lib/shop-assistant/model-prices";
import { readUsage, type AgentModel } from "../src/lib/shop-assistant/openai-tools";
import { capResetsOn, checkSpend, meter, microToDollars } from "../src/lib/shop-assistant/spend";
import { clearUsageMemory, createUsageStore } from "../src/lib/shop-assistant/usage-store";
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
const PRICE = TEST_PRICES["test-model"]; // $1 in, $4 out, per million tokens
const MONTH = "2026-11";

async function main() {
  console.log("\nprices");
  same(Object.keys(MODEL_PRICES), ["gpt-5.4-mini"], "the shipped price table holds only the owner-confirmed model");
  same(
    [MODEL_PRICES["gpt-5.4-mini"].inputPerMillion, MODEL_PRICES["gpt-5.4-mini"].outputPerMillion, MODEL_PRICES["gpt-5.4-mini"].checked],
    [0.75, 4.5, "2026-11-16"],
    "gpt-5.4-mini at the confirmed standard price, with the day it was checked",
  );
  assert(priceFor("gpt-5.4") === null && priceFor("test-model", TEST_PRICES) === PRICE && priceFor(" test-model ", TEST_PRICES) === PRICE, "a model with no entry has no price");
  assert(priceFor("x", { x: { inputPerMillion: 0, outputPerMillion: 4, checked: "2026-11-16" } }) === null && priceFor("x", { x: { inputPerMillion: Number.NaN, outputPerMillion: 4, checked: "" } }) === null, "a zero or broken price is no price");
  same([costMicroDollars(PRICE, { inputTokens: 1_000_000, outputTokens: 0 }), costMicroDollars(PRICE, { inputTokens: 1000, outputTokens: 500 }), costMicroDollars(PRICE, { inputTokens: 1, outputTokens: 0 }), costMicroDollars(PRICE, { inputTokens: -5, outputTokens: 0 })], [1_000_000, 3000, 1, 0], "cost in millionths of a dollar: $1.00, $0.003, and a single token rounds up, never down to free");
  assert(costMicroDollars({ inputPerMillion: 0.15, outputPerMillion: 0.6, checked: "" }, { inputTokens: 3, outputTokens: 1 }) === 2, "fractions round up");
  const savedCap = process.env.STAFF_AGENT_MONTHLY_CAP_USD;
  delete process.env.STAFF_AGENT_MONTHLY_CAP_USD;
  assert(monthlyCapMicro() === 100_000_000, "the cap is $100 by default");
  process.env.STAFF_AGENT_MONTHLY_CAP_USD = "25.50";
  assert(monthlyCapMicro() === 25_500_000, "and can be set");
  process.env.STAFF_AGENT_MONTHLY_CAP_USD = "none";
  assert(monthlyCapMicro() === 100_000_000, "a nonsense setting falls back to $100");
  if (savedCap === undefined) delete process.env.STAFF_AGENT_MONTHLY_CAP_USD; else process.env.STAFF_AGENT_MONTHLY_CAP_USD = savedCap;
  same([capResetsOn("2026-11"), capResetsOn("2026-12"), microToDollars(12_345_678)], ["2026-12-01", "2027-01-01", "$12.35"], "the cap starts again on the first of next month, across a new year");
  same([readUsage({ usage: { prompt_tokens: 120, completion_tokens: 40, total_tokens: 160 } }), readUsage({ usage: { prompt_tokens: "x" } }), readUsage({})], [{ inputTokens: 120, outputTokens: 40 }, null, null], "token counts are read from the provider's reply");

  console.log("\nthe daily count");
  clearUsageMemory();
  const store = createUsageStore(() => NOW);
  const take = (staffId: string, day = "2026-11-16", storeId = STORE) => store.takeDailyTurn({ storeId, staffId, day, limit: 3 });
  same([await take("a"), await take("a"), await take("a"), await take("a"), await take("a")], [true, true, true, false, false], "three turns, then refused, and a refusal is not counted");
  same([await take("b"), await take("a", "2026-11-17"), await take("a", "2026-11-16", "other-store")], [true, true, true], "it is per person, per shop day, per store");
  clearUsageMemory();
  const race = await Promise.all(Array.from({ length: 8 }, () => take("racer")));
  assert(race.filter(Boolean).length === 3, "eight requests at once still get exactly three");

  console.log("\nthe month's spend");
  clearUsageMemory();
  assert((await store.monthSpentMicro(STORE, MONTH)) === 0, "nothing spent to start");
  await store.addSpend({ storeId: STORE, month: MONTH, micro: 1500.2, calls: 2 });
  await store.addSpend({ storeId: STORE, month: MONTH, micro: 500, calls: 1 });
  await store.addSpend({ storeId: STORE, month: MONTH, micro: 0, calls: 0 });
  same([await store.monthSpentMicro(STORE, MONTH), await store.monthSpentMicro(STORE, "2026-12"), await store.monthSpentMicro("other-store", MONTH)], [2001, 0, 0], "spend adds up, rounded up, per store and per month");
  same(await checkSpend({ store, storeId: STORE, month: MONTH, model: "test-model", prices: TEST_PRICES, capMicro: 5000 }), { ok: true, price: PRICE, spentMicro: 2001, capMicro: 5000 }, "under the cap with a price: go");
  same(await checkSpend({ store, storeId: STORE, month: MONTH, model: "unpriced", prices: TEST_PRICES, capMicro: 5000 }), { ok: false, reason: "no_price", spentMicro: 2001, capMicro: 5000 }, "no price: refused");
  same((await checkSpend({ store, storeId: STORE, month: MONTH, model: "test-model", prices: TEST_PRICES, capMicro: 2001 })).ok, false, "at the cap: refused");
  assert((await checkSpend({ store, storeId: STORE, month: MONTH, model: "gpt-5.4" })).ok === false, "with the shipped table, an unlisted model is refused");

  console.log("\nthe meter");
  const replies: AgentModel = async () => ({ text: "hi", toolCalls: [], usage: { inputTokens: 1000, outputTokens: 250 } });
  const metered = meter(replies, PRICE);
  await metered.model({ system: "", messages: [], tools: [] });
  await metered.model({ system: "", messages: [], tools: [] });
  metered.add({ inputTokens: 10, outputTokens: 0 });
  same([metered.totalMicro(), metered.calls()], [4010, 3], "each call is priced as it returns: (1000 × $1 + 250 × $4) per million, twice, plus one added by hand");

  console.log("\nchat: priced, capped, counted");
  {
    const { loader, redaction } = fixtureLoader();
    const audits: ShopAgentAudit[] = [];
    let calls = 0;
    const model: AgentModel = async () => { calls += 1; return { text: "Hello.", toolCalls: [], usage: { inputTokens: 2000, outputTokens: 100 } }; };
    const base: ShopAgentDeps = { model, modelName: "test-model", usage: store, dailyLimit: 2, prices: TEST_PRICES, capMicro: 10_000, loader, redaction, now: () => NOW, today: () => "2026-11-16", allow: () => true, audit: (line) => audits.push(line) };
    const ask = (deps: ShopAgentDeps = base, staffId = "st1") => handleShopAgent({ body: { message: "hello there" }, storeId: STORE, session: { userId: "u1", role: "store" }, staff: { staffId }, setupNeeded: false }, deps);
    clearUsageMemory();

    const first = await ask();
    assert(first.status === 200 && audits[0]!.costMicro === 2400 && (await store.monthSpentMicro(STORE, MONTH)) === 2400, "a turn's cost is in its audit line (as a number) and added to the month");
    same(await ask({ ...base, modelName: "unpriced-model" }), { status: 503, body: { error: "The assistant is switched off until its prices are confirmed. Ask the owner." } }, "a model with no price is refused with a plain sentence");
    same(await ask({ ...base, prices: undefined }), { status: 503, body: { error: "The assistant is switched off until its prices are confirmed. Ask the owner." } }, "with the shipped (empty) table the assistant refuses to run");
    assert(calls === 1 && audits[audits.length - 1]!.outcome === "no_price", "and no model is called");

    await store.addSpend({ storeId: STORE, month: MONTH, micro: 7600, calls: 0 });
    const capped = await ask();
    same(capped, { status: 402, body: { error: "The assistant has reached this month's spending limit of $0.01. It starts again on 2026-12-01. The search box still works." } }, "at the cap the turn is refused before any model call, with the date it starts again");
    assert(calls === 1 && audits[audits.length - 1]!.outcome === "cap_reached" && (await store.monthSpentMicro(STORE, MONTH)) === 10_000, "nothing more is spent");

    clearUsageMemory();
    const failing: AgentModel = async () => { calls += 1; if (calls % 2 === 0) throw new Error("down"); return { text: null, toolCalls: [{ id: "a", name: "cards_to_move", arguments: "{}" }], usage: { inputTokens: 1000, outputTokens: 0 } }; };
    calls = 0;
    const broke = await ask({ ...base, model: failing });
    assert(broke.status === 500 && (await store.monthSpentMicro(STORE, MONTH)) === 1000 && audits[audits.length - 1]!.costMicro === 1000, "a turn that fails part way still counts what was spent before it failed");

    clearUsageMemory();
    const two = [await ask(base, "st9"), await ask(base, "st9"), await ask(base, "st9")];
    same(two.map((r) => r.status), [200, 200, 429], "the daily limit holds in the shared store");
    assert(audits[audits.length - 1]!.outcome === "daily_limit" && (await store.monthSpentMicro(STORE, MONTH)) === 4800, "and the refused turn costs nothing");
  }

  console.log("\nsearch box: counted, and free when it has to be");
  {
    const { loader } = fixtureLoader();
    const recorded: unknown[] = [];
    const boxAudits: number[] = [];
    const seen: Array<boolean | undefined> = [];
    let allowed = true;
    const deps: ShopAssistantDeps = {
      loader, now: () => NOW, allow: () => true, audit: (line) => boxAudits.push(line.costMicro),
      spend: { allow: async () => allowed, record: async (_storeId, usage) => { recorded.push(usage); return 390; } },
      choose: async (question, now, options) => { seen.push(options?.skipModel); options?.onUsage?.({ inputTokens: 300, outputTokens: 20 }); return { tool: "cards_to_move", args: {}, via: "model" }; },
    };
    const ask = () => handleShopAssistant({ body: { query: "what needs to move" }, storeId: STORE, session: { userId: "u1", role: "store" }, staff: { staffId: "st1" }, setupNeeded: false }, deps);
    assert((await ask()).status === 200 && seen[0] === false && recorded.length === 1, "the chooser's model call is counted");
    allowed = false;
    await ask();
    assert(seen[1] === true, "with no price or at the cap, the chooser is told not to call the model");
    same(boxAudits.slice(0, 1), [390], "the search box's audit line carries what its model call cost");
    let modelCalled = false;
    const free = await chooseShopTool("what needs to move", NOW, { skipModel: true, callModel: async () => { modelCalled = true; return { tool: "none" }; } });
    same([free, modelCalled], [{ tool: "cards_to_move", args: {}, via: "fallback" }, false], "and the keyword matcher answers at no cost");
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

void main();
