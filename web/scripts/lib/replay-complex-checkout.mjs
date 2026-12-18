// Offline only. Example: node scripts/test-professor-checkout.mjs --complex=v1
// A list such as --complex=v2,v1,v2,v1,v1,v1 selects explicit per-case recordings.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { artworkMatches } = require("@/lib/professor-deck-editor/artwork");
const {
  resultPicks,
  exactCart,
  resultContext,
  readResultContext,
} = require("@/lib/professor-deck-editor/result-memory");
const { addCartLine, cartSubtotal, parseStoredCart } = require("@/lib/store-inventory/cart");
const { readConversationMemory } = require("@/lib/professor-deck-editor/conversation-memory");

const cart = (want, limit, extra = {}) => ({ type: "resultCart", want, limit, ...extra });
const hold = (want, limit) => ({ type: "resultHold", want, limit });
const search = (tag) => ({ type: "artwork", tag });
const answer = (...text) => ({ text });
const cancel = answer(/no |won’t|won't|not |cancel|hasn’t|didn’t|discard|unsubmitted|nothing will/i);
// Keys are the positions in the displayed shop results. Values are desired quantities.
const scenarios = [
  [
    search("dog"),
    cart({ 7: 3, 1: 1 }, 7.99),
    cart({ 7: 3, 1: 1 }, 8.32),
    hold({ 7: 3 }, 8.32),
    answer(/Flow State/i),
    cancel,
  ],
  [
    search("cat"),
    answer(/which|choose|specify|what|mean/i, /Solarium Sentry|1.*3.*5/i),
    cart({ 3: 1 }),
    cart({ 1: 1, 5: 1 }, 1.5),
    hold({ 1: 1 }, 1.5),
    answer(/Solarium Sentry/i),
  ],
  [
    search("rabbit"),
    hold({ 2: 1, 3: 1, 5: 1 }, 9.41),
    hold({ 2: 1, 3: 1, 5: 1 }, 9.42),
    hold({ 2: 1, 5: 1 }, 5.2),
    cart({ 2: 1, 5: 1 }, 5.21),
    answer(/Hare Apparent/i, /Radagast the Brown/i),
  ],
  [
    search("dog"),
    cart({ 4: 1, 5: 1 }, undefined, { credit: true }),
    answer(/Rufus Shinra/i, /Collected Company/i),
    hold({ 6: 1, 5: 1 }),
    { credit: true },
  ],
  [
    search("dog"),
    cart({ 7: 13 }),
    cart({ 7: 12 }, 19.32),
    hold({ 7: 4 }, 19.32),
    answer(/stock|availab|fewer|inventory|sold|sold out|check|enough|listing|unavailable/i),
    cancel,
  ],
  [
    search("cat"),
    cart({ 3: 1 }, 1),
    search("rabbit"),
    answer(/Pawpatch Recruit/i, /Hare Apparent/i),
    hold({ 2: 1 }, 3.58),
    cart({ 2: 1 }, 3.58),
  ],
];

async function replayTurn(turn, expected, rows, verify) {
  const { memory, out } = turn;
  assert.equal(out.mode, "model");
  const tools = out.tools ?? [];
  const credit = tools.filter((t) => t.type === "credit");
  const actions = tools.filter((t) => t.type !== "credit" && t.type !== "lookup");
  assert.equal(credit.length, Number(!!expected.credit), "Unexpected credit action");
  assert.equal(actions.length, Number(!!expected.type), "Expected one combined preview or no action");
  for (const pattern of expected.text ?? []) assert.match(out.reply, pattern);
  if (!expected.type) return "answer";
  const [action] = actions;
  assert.equal(action.type, expected.type);
  if (action.type === "artwork") {
    assert.equal(action.name, expected.tag);
    assert.equal(memory.source, "shop");
    assert.equal(memory.shown, Math.min(rows.length, 8));
    return "search";
  }
  const restored = readConversationMemory({ messages: [], results: memory });
  assert(restored?.results, "Could not restore the search");
  const saved = restored.results;
  const last = readResultContext(resultContext(saved))?.last;
  assert.deepEqual(last?.positions, action.cards);
  assert.equal(last?.type, action.type);
  const quantities = action.resultQuantities ?? action.cards.map(() => action.quantity ?? 1);
  assert.deepEqual(
    Object.fromEntries(action.cards.map((n, i) => [n, quantities[i]])),
    expected.want,
    "Wrong positions or quantities",
  );
  assert.equal(new Set(action.cards).size, action.cards.length);
  assert.deepEqual(
    last.quantities ?? last.positions.map(() => last.quantity ?? 1),
    quantities,
    "Lost quantities in recall",
  );
  if (expected.limit !== undefined) {
    assert.equal(action.maxSubtotal, expected.limit, "Changed budget");
    assert.equal(last.limit, expected.limit, "Lost saved budget");
  }
  const picks = resultPicks(saved, action);
  const intended = action.cards.map((n) => rows[Number(n) - 1]);
  const total = intended.reduce((sum, p, i) => sum + Math.round(p.price * 100) * quantities[i], 0) / 100;
  assert.deepEqual(
    picks.map((p) => p.inventoryItemId),
    intended.map((p) => p.inventoryItemId),
  );
  const quote = (offers, existing = []) => exactCart(picks, offers, existing, action);
  if (intended.some((p, i) => p.available < quantities[i])) {
    assert.throws(() => quote(rows), /enough copies/);
    return "stockBlocked";
  }
  if (total > expected.limit) {
    assert.throws(() => quote(rows), /exceed your limit/);
    return "capBlocked";
  }
  const proposal = quote(rows);
  assert.equal(proposal.total, total);
  assert.deepEqual(quote([...rows].reverse()), proposal);
  const cart = parseStoredCart(JSON.stringify(proposal.items.reduce(addCartLine, [])));
  assert.equal(cartSubtotal(cart), total);
  assert.deepEqual(
    cart.map((l) => [l.inventoryItemId, l.quantity, l.collectorNumber, l.finish, l.condition]),
    intended.map((p, i) => [p.inventoryItemId, quantities[i], p.number, p.finish, p.condition]),
  );
  // A partial change must never produce the other lines, a cheaper substitute
  // or a silently reduced order.
  for (const [i, p] of intended.entries()) {
    const change = (fields) =>
      rows.map((q) => (q.inventoryItemId === p.inventoryItemId ? { ...q, ...fields } : q));
    assert.throws(() => quote(change({ price: p.price + 0.01 })));
    assert.throws(() => quote(change({ condition: "Changed" })));
    assert.throws(() => quote(change({ available: quantities[i] - 1, onlineQty: 0 })));
    assert.throws(() => quote(rows.filter((q) => q.inventoryItemId !== p.inventoryItemId)));
  }
  const final = await verify(cart);
  assert.equal(final.subtotal, total);
  return action.type;
}

export async function replayComplex({ snapshot, verify, loadSnapshot, versions }) {
  assert([1, scenarios.length].includes(versions.length));
  assert(versions.every((v) => /^v[0-9]+$/.test(v)));
  const shelf = Object.values(snapshot).flatMap((i) => i.shelfCopies ?? [i]);
  const metrics = {},
    errors = [];
  let count = 0;
  for (const [index, steps] of scenarios.entries()) {
    const name = (versions[index] ?? versions[0]) + "-" + (index + 1);
    const turns = loadSnapshot("complex-checkout/" + name);
    assert.equal(turns.length, steps.length, "Incomplete script " + name);
    assert.equal(new Set(turns.map((t) => t.surface)).size, 3);
    let tag;
    const log = [];
    for (const [j, step] of steps.entries()) {
      count++;
      if (step.tag) tag = step.tag;
      const rows = artworkMatches(tag, loadSnapshot("art-test-" + tag), shelf, null).shop;
      try {
        const t = turns[j];
        assert.equal(t.memory?.source, "shop");
        assert.equal(t.memory?.tag, tag);
        const result = await replayTurn(t, step, rows, verify);
        metrics[result] = (metrics[result] ?? 0) + 1;
        log.push(result);
      } catch (e) {
        errors.push(name + " turn " + (j + 1) + ": " + e.message.slice(0, 160));
        log.push("FAIL");
      }
    }
    console.log(name, log.join(" / "));
  }
  console.log("Cross-surface shopping", { count, matched: count - errors.length, ...metrics });
  if (errors.length) throw Error(errors.join("\n"));
}
