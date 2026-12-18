// Post-session regression on recorded, unscripted customer turns. Run:
// node scripts/test-professor-checkout.mjs --open-shopping
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const { estimateResults, exactCart, resultPicks } = require("@/lib/professor-deck-editor/result-memory");
const { artworkMatches } = require("@/lib/professor-deck-editor/artwork");
const { addCartLine, cartSubtotal } = require("@/lib/store-inventory/cart");
const { planAccountCards, quoteAccountCards } = require("@/lib/professor-deck-editor/customer-tools");

export async function replayShopping({ snapshot, loadSnapshot, verify }) {
  const alpha = loadSnapshot("open-checkout/alpha-1"),
    beta = loadSnapshot("open-checkout/beta-2");
  const shelf = Object.values(snapshot).flatMap((s) => s.shelfCopies ?? [s]);
  const offers = artworkMatches("dog", loadSnapshot("art-test-dog"), shelf, null).shop;
  let baskets = 0;
  for (const [turn, type, total, quantities, delta] of [
    [4, "resultCart", 3.47, ["49x2", "151x1"]],
    [5, "resultHold", 5.08, ["49x3", "151x1"]],
    [8, "resultEstimate", 7.06, ["49x2", "249x2"], 1.06],
    [9, "resultEstimate", 5.14, ["49x2", "249x1"], -0.86],
    [10, "resultEstimate", 5.39, ["49x2", "249x1", "151x1"], -0.61],
  ]) {
    const { memory, out, report } = alpha[turn - 1];
    assert.equal(out.mode, "model");
    assert.equal(out.tools.length, 1);
    const [action] = out.tools;
    assert.equal(action.type, type);
    const selected = resultPicks(memory, action);
    const fresh = [...offers].reverse();
    const estimate = estimateResults(selected, fresh, action);
    assert.equal(estimate.total, total);
    assert.equal(report.quote.total, total);
    assert.deepEqual(
      estimate.items.map((c) => c.collectorNumber + "x" + c.quantity).sort(),
      quantities.sort(),
    );
    for (const row of selected) {
      const modified = (fields) =>
        fresh.map((o) => (o.inventoryItemId === row.inventoryItemId ? { ...o, ...fields } : o));
      assert.throws(() => estimateResults(selected, modified({ price: row.price + 0.01 }), action));
      assert.throws(() => estimateResults(selected, modified({ available: 0 }), action));
    }
    if (type === "resultEstimate") {
      assert.equal(estimate.delta, delta);
      assert.equal(report.quote.delta, delta);
      assert.equal(estimate.limit, 6);
      assert.throws(() => exactCart(selected, fresh, [], action));
      continue;
    }
    const proposed = exactCart(selected, fresh, [], action);
    const cart = proposed.items.reduce(addCartLine, []);
    assert.equal(cartSubtotal(cart), total);
    await verify(cart);
    baskets++;
  }
  assert.deepEqual(alpha[5].out.tools, []);
  assert.deepEqual(alpha[6].out.tools, []);
  assert.match(alpha[6].out.reply, /Flow State.*49.*Chief Warg.*151/i);
  assert.equal(beta[7].out.tools.filter((t) => t.type === "inspect").length, 1);
  assert.deepEqual(beta[8].out.tools, []);
  assert.deepEqual(beta[6].out.tools, []);
  // Reconstruct only the single anonymous ownership count, no customer records.
  const owned = [{ displayName: "Sol Ring", id: "fixture", quantity: 1, status: "owned", category: "magic" }];
  for (const [turn, type, missing] of [
    [6, "cart", false],
    [10, "hold", false],
    [14, "cart", true],
    [15, "hold", false],
  ]) {
    const { out, report } = beta[turn - 1];
    assert.equal(out.mode, "model");
    const actions = out.tools.filter((t) => t.type === type);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].missing, missing);
    assert.equal(report[type].items[0][1], 1);
    const plan = planAccountCards(actions);
    const { basket, overLimit } = quoteAccountCards(plan, snapshot, owned, []);
    assert.equal(overLimit, false);
    assert.equal(basket.price, missing ? 0 : 1.58);
    assert.equal(report[type].price, basket.price);
    assert.equal(basket.count, missing ? 0 : 1);
    if (!missing) {
      assert.equal(basket.items[0].collectorNumber, "21");
      await verify(basket.items);
      baskets++;
    }
  }
  assert.equal(beta[14].out.tools.filter((t) => t.type === "credit").length, 1);
  const history = loadSnapshot("open-checkout/final-3");
  const catOffers = artworkMatches("cat", loadSnapshot("art-test-cat"), shelf, null).shop;
  for (const [turn, positions, delta] of [
    [2, ["1", "5"], 0.25],
    [3, ["1", "5"], 0.25],
    [4, ["1", "3"], -0.25],
  ]) {
    const { memory, out, report } = history[turn - 1];
    const [tool] = out.tools;
    assert.equal(tool.type, "resultEstimate");
    assert.deepEqual(tool.cards, positions);
    const read = estimateResults(resultPicks(memory, tool), catOffers, tool);
    assert.equal(read.delta, delta);
    assert.equal(read.limit, 1.25);
    assert.equal(report.quote.total, read.total);
    assert.deepEqual(
      read.items.map((i) => [i.collectorNumber, i.finish]),
      [
        ["376", undefined],
        [turn === 4 ? "148" : "376", "Foil"],
      ],
    );
  }
  const pickup = history[6],
    ownership = history[7];
  assert.equal(pickup.out.tools[0].type, "resultHold");
  assert.equal(pickup.out.tools[0].maxSubtotal, 1);
  const proposal = pickup.out.tools[0];
  const selection = resultPicks(pickup.memory, proposal);
  const mixed = exactCart(selection, [...catOffers].reverse(), [], proposal);
  assert.equal(mixed.total, 1);
  assert.deepEqual(
    mixed.items.map((i) => [i.collectorNumber, i.finish]),
    [
      ["376", undefined],
      ["148", "Foil"],
    ],
  );
  await verify(mixed.items);
  baskets++;
  const inspect = ownership.out.tools[0];
  assert.equal(inspect.type, "resultInspect");
  assert.deepEqual(inspect.cards, proposal.cards);
  assert.deepEqual(ownership.memory.last.positions, proposal.cards);
  assert.equal(ownership.memory.last.type, "resultHold");
  assert.throws(() => exactCart(selection, catOffers, [], inspect));
  const holdout = loadSnapshot("open-checkout/holdout-4");
  assert.equal(holdout.length, 7);
  const split=holdout[6].out.tools.filter(t=>t.type==="hold");
  assert.equal(split.length,2);
  assert.deepEqual(split.find(t=>!t.missing)?.cards,["Ayara, First of Locthwain"]);
  assert.equal(split.find(t=>t.missing)?.cards.length,3);
  const copy=quoteAccountCards(planAccountCards(split),snapshot,[{displayName:"Ayara, First of Locthwain",status:"owned",quantity:1}],[]);
  assert.equal(copy.basket.price,5.69);
  assert.equal(copy.basket.count,1);
  assert(holdout.every((t) => t.out.mode === "model"));
  const preview = holdout[5].out.tools.filter((t) => t.type === "hold");
  assert.equal(preview.length, 1);
  assert.equal(preview[0].maxSubtotal, 20);
  const checked = quoteAccountCards(planAccountCards(preview), snapshot, [], []);
  assert.equal(checked.basket.price, 5.69);
  assert.equal(checked.basket.unavailable, 3);
  assert.equal(checked.basket.count, 1);
  assert.equal(checked.overLimit, false);
  assert.deepEqual(
    checked.rows
      .filter((r) => !r.offers.length)
      .map((r) => r.card.name)
      .sort(),
    ["Blood Artist", "Bastion of Remembrance", "Zulaport Cutthroat"].sort(),
  );
  assert.equal(checked.basket.items[0].name, "Ayara, First of Locthwain");
  assert.equal(holdout[5].report.hold.price, checked.basket.price);
  await verify(checked.basket.items);
  baskets++;
  return baskets;
}
