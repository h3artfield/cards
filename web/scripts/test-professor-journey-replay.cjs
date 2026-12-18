// From web, run node scripts/test-professor-journey-replay.cjs.
// Requires the de-identified cohort, deck and eligible stock snapshots in
// .cache/coach-eval/{paired,checked-shop,journey-carts}.json,
// .cache/local-playtests/lists.json and the saved OpenAI responses in
// .cache/coach-eval/journey/{index}-{r1-*,pickup[-fixed]}.json.
// Replays verified requests offline. No model calls, storage service, or writes.
// Each mixed order is an extra synthetic test, separate from the recorded hold.
process.chdir(require("path").resolve(__dirname, ".."));
const fs = require("fs"),
  ts = require("typescript"),
  m = require("module"),
  res = m._resolveFilename,
  path = require("path");
m._resolveFilename = function (n, ...a) {
  return res.call(this, n.startsWith("@/") ? path.join(process.cwd(), "src", n.slice(2)) : n, ...a);
};
require.extensions[".ts"] = (mod, f) =>
  mod._compile(
    ts.transpileModule(fs.readFileSync(f, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText,
    f,
  );

require.extensions[".tsx"] = require.extensions[".ts"];
global.fetch = () => {
  throw Error("Offline only");
};
require("node:net").Socket.prototype.connect = global.fetch;
const assert = require("node:assert/strict");
const { groupWorkshopActions, planWorkshopEdits } = require("@/lib/professor-deck-editor/workshop-actions");
const { deckBridge, planCart, scopeBridgeTargets } = require("@/lib/professor-deck-editor/deck-bridge");
const { quoteAccountCards, planAccountCards } = require("@/lib/professor-deck-editor/customer-tools");
const root = ".cache/coach-eval/",
  dir = root + "journey/";
const loadJson = (f) => JSON.parse(fs.readFileSync(f));
const saved = loadJson(".cache/local-playtests/lists.json"),
  cohorts = loadJson(root + "paired.json"),
  shop = loadJson(root + "checked-shop.json").inventory;
const expected = loadJson(root + "journey-carts.json");
let i = 0,
  total = 0,
  external = 0,
  regular = 0;
(async () => {
  for (const pack of cohorts) {
    const binder = pack.cards.map((r, n) => ({ ...r, id: "item" + n }));
    for (const link of pack.decks) {
      if (!link.savedId) continue;
      const sample = saved.find((s) => s.id === link.savedId),
        cards = sample.cards.filter((c) => !c.bench);
      const rows = deckBridge(cards, binder, shop, {}, {}, []),
        original = planCart(rows, true);
      const extraName = Object.keys(shop).find(
        (n) =>
          !cards.some((c) => c.name === n) &&
          binder.some((c) => c.displayName === n) &&
          shop[n].cartEligible &&
          shop[n].quantity >= 1,
      );
      const key = dir + i + "-pickup-fixed.json";
      const recorded = loadJson(fs.existsSync(key) ? key : dir + i + "-pickup.json").out;
      assert.equal(recorded.mode, "model");
      const steps = recorded.tools.filter((a) => a.type !== "inspect");
      assert.equal(steps.length, 1);
      const tool = steps[0];
      assert.equal(tool.type, "hold");
      assert.equal(tool.scope, "deck");
      assert(tool.missing);
      assert.equal(tool.cards.length, 0);
      assert(tool.quantity == null);
      assert.deepEqual(JSON.parse(JSON.stringify(original.items)), expected[i].items);
      const full = groupWorkshopActions([tool], [], cards);
      assert.equal(full.actions[0].scope, "deck");
      assert(full.actions[0].missing);
      assert.deepEqual(planCart(rows, full.actions[0].missing), original);
      total += original.count;
      if (extraName) {
        const extra = { type: "cart", cards: [extraName], scope: "named", quantity: 1, maxSubtotal: 500 };
        const result = groupWorkshopActions([tool, extra], [], cards);
        assert.equal(result.rejected.length, 0);
        assert.equal(result.actions.length, 1);
        const mix = result.actions[0];
        assert.equal(mix.maxSubtotal, 500);
        assert.equal(mix.type, "hold");
        const outside = quoteAccountCards(planAccountCards([extra]), shop, binder, []);
        const combined = planCart(scopeBridgeTargets([...rows, ...outside.rows], mix), mix.missing);
        assert.equal(combined.count, original.count + outside.basket.count);
        assert.equal(
          Math.round(combined.price * 100),
          Math.round((original.price + outside.basket.price) * 100),
        );
        external++;
      }
      const answer = loadJson(dir + fs.readdirSync(dir).find((f) => f.startsWith(i + "-r1-"))).out;
      assert.equal(answer.mode, "model");
      const grouped = groupWorkshopActions(answer.tools, [], cards);
      assert.equal(grouped.rejected.length, 0);
      assert(grouped.actions.length);
      for (const a of grouped.actions) {
        if (a.type === "swap")
          await planWorkshopEdits(
            [a],
            { ...sample, revision: 0 },
            sample.target,
            [],
            async (name) => ({ revision: 0, pool: sample.pool.filter((c) => c.name === name) }),
            async () => {},
          );
        if (a.scope === "named" && a.type === "inspect")
          assert.equal(
            quoteAccountCards(planAccountCards([a]), shop, binder, []).rows.length,
            a.cards.length,
          );
        if (a.type === "cart" || a.type === "hold") {
          const quote = planCart(
            a.scope === "deck" ? rows : rows.filter((r) => a.cards.includes(r.card.name)),
            a.missing,
            a.quantity,
          );
          assert(quote.count > 0);
        }
      }
      regular++;
      i++;
    }
  }
  assert(i > 0);
  assert.equal(i, expected.length);
  assert.equal(external, i);
  console.log({ holdReplays: i, cartCopies: total, extendedCases: external, regularReplays: regular });
})().catch((e) => {
  console.error(i, e.message.slice(0, 150), e.stack.split("\n").slice(-3));
  process.exitCode = 1;
});
