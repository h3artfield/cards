// Loaded by test-professor-checkout.mjs --dialogs[=version-prefix].
// Read recorded planner replies only. Neither refresh the AI nor issue remote calls.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { artworkMatches } = require("@/lib/professor-deck-editor/artwork");
const { resultPicks, exactCart } = require("@/lib/professor-deck-editor/result-memory");
const { addCartLine, cartSubtotal, parseStoredCart } = require("@/lib/store-inventory/cart");

const cart = (positions, qty = 1, cap) => ({ type: "resultCart", positions, qty, cap });
const hold = (positions, qty = 1, cap) => ({ type: "resultHold", positions, qty, cap });
// Expectations describe the shoppers’ instructions, independently of model output.
const cases = [
  [8, "dog", cart([7], 2), cart([7], 3), hold([7], 3)],
  [9, "rabbit", hold([2, 5]), hold([5]), cart([5])],
  [10, "dog", cart([2], 1, 7.99), cart([2], 1, 9), { answer: 2 }],
  [11, "cat", cart([3]), cart([1]), hold([1])],
  [12, "dog", cart([1, 2], 1, 10.99), cart([1, 2], 1, 12), hold([1, 2], 1, 12)],
  [13, "rabbit", hold(["last"]), { answer: 2 }, cart([2])],
  [14, "dog", { decline: true }, cart([3]), hold([3])],
];

function validateReply(turn, expected, rows, memory) {
  const { out } = turn;
  const tools = (out.tools ?? []).filter((t) => t.type !== "lookup");
  if (expected.decline) {
    assert.equal(tools.length, 0, "Out-of-bounds request cannot produce an action");
    assert.match(
      out.reply || out.error || "",
      /99|shown|only|visible|number|range|position|displayed|showing|result|choose|available/i,
    );
    return;
  }
  assert.equal(out.mode, "model");
  if (expected.answer) {
    assert.equal(tools.length, 0, "A question should not repeat a purchase");
    const answer = rows[expected.answer - 1];
    assert(
      [answer.name, answer.printedTitle].some((s) => s && out.reply.toLowerCase().includes(s.toLowerCase())),
      "Reply must name the selected card",
    );
    return;
  }
  assert.equal(tools.length, 1, "Expected a single reviewable proposal");
  const [tool] = tools;
  assert.equal(tool.type, expected.type, "Wrong action");
  const positions = expected.positions.map((i) => (i === "last" ? memory.shown : i));
  assert.deepEqual(tool.cards, positions.map(String), "Wrong result positions");
  assert.equal(tool.quantity ?? 1, expected.qty, "Wrong quantity");
  if (expected.cap != null) assert.equal(tool.maxSubtotal, expected.cap, "Spending limit changed");
  const picks = resultPicks(memory, tool);
  const requested = positions.map((i) => rows[i - 1]);
  assert.deepEqual(
    picks.map((p) => p.inventoryItemId),
    requested.map((p) => p.inventoryItemId),
  );
  const cents = requested.reduce((n, p) => n + expected.qty * Math.round(p.price * 100), 0);
  const quote = () => exactCart(picks, [...rows].reverse(), [], tool);
  if (expected.cap != null && cents > Math.round(expected.cap * 100)) {
    assert.throws(quote, /exceed your limit/);
    return "overLimit";
  }
  const reviewed = quote();
  const repriced = exactCart(picks, rows, [], tool);
  assert.deepEqual(reviewed, repriced, "Sort changes cannot change a chosen printing");
  const items = parseStoredCart(JSON.stringify(reviewed.items.reduce(addCartLine, [])));
  assert.equal(cartSubtotal(items), cents / 100);
  assert.equal(reviewed.total, cents / 100);
  assert.deepEqual(
    items.map((i) => [i.inventoryItemId, i.collectorNumber, i.quantity, i.finish, i.condition]),
    requested.map((p) => [p.inventoryItemId, p.number, expected.qty, p.finish, p.condition]),
  );
  assert.throws(() =>
    exactCart(
      picks,
      rows.filter((p) => p.inventoryItemId !== picks[0].inventoryItemId),
      [],
      tool,
    ),
  );
  assert.throws(() =>
    exactCart(
      picks,
      rows.map((p) => (p.inventoryItemId === picks[0].inventoryItemId ? { ...p, price: p.price + 1 } : p)),
      [],
      tool,
    ),
  );
  return items;
}

export async function replayCartDialogs({ snapshot, loadSnapshot, prefix, verify }) {
  if (!/^[A-Za-z0-9_-]*$/.test(prefix)) throw Error("Invalid file prefix");
  const questions = loadSnapshot("dialogs/questions");
  const stock = Object.values(snapshot).flatMap((i) => i.shelfCopies ?? [i]);
  const errors = [];
  const scores = { turns: 0, matched: 0, baskets: 0, overLimit: 0, noAction: 0 };
  for (const [id, tag, ...expectations] of cases) {
    const rows = artworkMatches(tag, loadSnapshot("art-test-" + tag), stock, null).shop;
    let turns;
    try {
      turns = loadSnapshot("dialogs/" + prefix + id);
    } catch (e) {
      if (process.argv.includes("--partial") && e.code === "ENOENT") continue;
      throw e;
    }
    if (!process.argv.includes("--partial"))
      assert.equal(turns.length, expectations.length + 1, "Incomplete dialog " + id);
    const shown = Math.min(rows.length, 8);
    const ledger = [];
    for (const [i, turn] of turns.entries()) {
      scores.turns++;
      try {
        assert.equal(turn.q, questions[id - 1][i + 1]);
        const memory = turn.memory;
        assert(memory, "Missing ordered search context");
        assert.equal(memory.tag, tag);
        assert.equal(memory.source, "shop");
        assert.equal(memory.shown, shown);
        assert.deepEqual(
          memory.rows.slice(0, shown).map((r) => r.inventoryItemId),
          rows.slice(0, shown).map((r) => r.inventoryItemId),
          "Result order changed",
        );
        if (i === 0) {
          assert.equal(turn.out.mode, "model");
          const tools = turn.out.tools.filter((t) => t.type !== "lookup");
          assert.equal(tools.length, 1);
          assert.equal(tools[0].type, "artwork");
          assert.equal(tools[0].name, tag);
          ledger.push(tag);
        } else {
          const result = validateReply(turn, expectations[i - 1], rows, memory);
          if (Array.isArray(result)) {
            const outcome = await verify(result);
            scores.baskets++;
            ledger.push(
              expectations[i - 1].type +
                " " +
                outcome.copies +
                " copies · $" +
                outcome.subtotal.toFixed(2) +
                " total",
            );
          } else {
            scores[result || "noAction"]++;
            ledger.push(result || "noAction");
          }
        }
        scores.matched++;
      } catch (e) {
        ledger.push("FAIL");
        errors.push("Dialog " + id + ", turn " + (i + 1) + " " + String(e.message).slice(0, 160));
      }
    }
    console.log("Dialog " + id, turns[0]?.version ?? prefix, ledger.join(" / "));
  }
  console.log("Recorded cart dialog coverage", scores);
  if (errors.length) throw Error(errors.join("\n"));
}
