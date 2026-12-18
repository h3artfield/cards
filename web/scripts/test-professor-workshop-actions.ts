// From web: npx tsx scripts/test-professor-workshop-actions.ts [local-playtests/lists.json]
// Offline only. Generated/de-identified fixture in, aggregate test counts out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyDeckEditOpsV1 } from "../src/lib/professor-deck-editor/ops-v1";
import { createEditableDeckFromScratchV1 } from "../src/lib/professor-deck-editor/from-scratch-v1";
import type { Evidence, Piece } from "../src/lib/professor-deck-editor/workshop";
import type { Tool } from "../src/lib/professor-deck-editor/assistant-tools";
import { groupWorkshopActions, planWorkshopEdits } from "../src/lib/professor-deck-editor/workshop-actions";
const make = (name: string, i: number): Piece => ({
  name,
  oracleId: "card" + i,
  key: "o:card" + i,
  typeLine: i ? "Artifact" : "Legendary Creature — Cat",
  quantity: 1,
  isCommander: !i,
  oracleText: "",
  land: false,
  roles: [],
  mv: 2,
});
const example = {
  cards: Array.from({ length: 100 }, (_, i) => make("Current " + i, i)),
  pool: [make("Incoming A", 100), make("Incoming B", 101)],
  pairs: null,
  revision: 0,
};
const now = "2026-12-17T00:00:00Z";
async function exercise(data: Evidence) {
  const leaders = data.cards
    .filter((c) => c.isCommander)
    .map((c) => ({ name: c.name, oracleId: c.oracleId, colorIdentity: [] }));
  const draft = createEditableDeckFromScratchV1({
    now,
    deckId: "test",
    customerId: "demo",
    storeId: "demo",
    storeSlug: "demo",
    commander: leaders[0],
    partner: leaders[1],
  });
  const deck = {
    ...draft,
    cards: data.cards
      .filter((c) => !c.isCommander)
      .map((c) => ({
        cardKey: c.key,
        name: c.name,
        oracleId: c.oracleId,
        board: "mainboard" as const,
        isLand: c.land,
        isBasicLand: c.quantity > 1,
        copies: c.quantity,
        origin: "user" as const,
        markerIds: [],
        professor: null,
        primaryMarkerId: null,
      })),
  };
  const outs = data.cards.filter((c) => !c.isCommander && c.quantity === 1).slice(0, 2);
  const incoming = data.pool
    .filter(
      (c) =>
        !c.bench &&
        !data.cards.some((a) => a.key === c.key) &&
        c.quantity === 1 &&
        c.key === "o:" + c.oracleId,
    )
    .slice(0, 2);
  assert.equal(incoming.length, 2);
  const tools: Tool[] = outs.map((out, i) => ({ type: "swap", cards: [out.name, incoming[i].name] }));
  const bundle = groupWorkshopActions(tools, [], data.cards);
  assert.equal(bundle.actions.length, 1);
  assert.equal(bundle.actions[0].edits?.length, 2);
  const lookup = async (name: string) => ({
    revision: data.revision,
    pool: incoming.filter((c) => c.name === name),
  });
  const checked: Piece[][] = [];
  const batch = await planWorkshopEdits(bundle.actions[0].edits!, data, 3, [], lookup, async (additions) => {
    checked.push(additions);
  });
  assert.equal(checked.length, 1);
  assert.equal(checked[0].length, 2);
  assert.equal(batch.report.n, 100 - leaders.length);
  const result = applyDeckEditOpsV1({ deck, ops: batch.ops, now });
  assert.equal(result.rejected.length, 0);
  assert.equal(result.deck.revision, 1);
  for (const c of incoming)
    assert(result.deck.cards.some((r) => r.cardKey === c.key && r.board === "mainboard"));
  for (const c of outs) assert(result.deck.cards.some((r) => r.cardKey === c.key && r.board === "cut"));
  const undo = applyDeckEditOpsV1({ deck: result.deck, ops: batch.undo, now });
  assert.equal(undo.rejected.length, 0);
  assert.equal(undo.deck.revision, 2);
  assert.deepEqual(undo.deck.cards, deck.cards);
  const unchanged = JSON.stringify(deck);
  const check = async () => {};
  await assert.rejects(planWorkshopEdits(tools, data, 3, [outs[1].name], lookup, check), /different cut/);
  await assert.rejects(
    planWorkshopEdits(tools, data, 3, [], async (n) => ({ ...(await lookup(n)), revision: -1 }), check),
    /deck changed/,
  );
  await assert.rejects(
    planWorkshopEdits(tools, data, 3, [], lookup, async () => {
      throw Error("Combined budget exceeded");
    }),
    /budget/,
  );
  await assert.rejects(planWorkshopEdits([tools[0], tools[0]], data, 3, [], lookup, check), /twice/);
  await assert.rejects(
    planWorkshopEdits([{ type: "add", cards: [incoming[1].name] }], data, 3, [], lookup, check),
    /over 100/,
  );
  assert.equal(JSON.stringify(deck), unchanged);
}
async function main() {
  const lists: Evidence[] = process.argv[2] && process.argv[2] !== "--run" ? JSON.parse(readFileSync(process.argv[2], "utf8")) : [];
  await exercise(example);
  for (const list of lists) await exercise({ ...list, revision: 0 });
  const a: Tool = { type: "cart", scope: "named", cards: ["Forest"], quantity: 2, maxSubtotal: 10 };
  const b: Tool = { type: "hold", scope: "named", cards: ["Mountain"], quantity: 3, maxSubtotal: 8 };
  const group = groupWorkshopActions([a, b], [], []).actions;
  assert.equal(group.length, 1);
  assert.deepEqual(group[0].quantities, { Forest: 2, Mountain: 3 });
  assert.equal(group[0].maxSubtotal, 8);
  assert.equal(group[0].type, "hold");
  assert.equal(groupWorkshopActions([a, { ...a, quantity: 4 }], [], []).actions.length, 0);
  assert.equal(
    groupWorkshopActions([a, { type: "cart", scope: "deck", cards: [] }], [], []).actions.length,
    0,
  );
  assert.equal(
    groupWorkshopActions([{ type: "binder", scope: "selection", cards: [] }], [], []).actions.length,
    0,
  );
  assert.equal(groupWorkshopActions([{ ...a, quantity: 0 }], [], []).actions.length, 0);
  assert.equal(groupWorkshopActions([{ ...a, cards: [] }], [], []).actions.length, 0);
  assert.equal(
    groupWorkshopActions([{ type: "removeBinder", scope: "deck", cards: [] }], [], []).actions.length,
    0,
  );
  assert.equal(
    groupWorkshopActions([{ type: "cart", scope: "deck", cards: [], missing: true }], [], []).actions.length,
    1,
  );
  const gaps: Tool = { type: "hold", cards: [], missing: true, scope: "deck", maxSubtotal: 8 };
  const forest = { ...make("Forest", 1), quantity: 5 };
  const extra = groupWorkshopActions([gaps, { ...b, type: "cart", maxSubtotal: 12 }], [], [forest]).actions;
  assert.equal(extra.length, 1);
  assert.equal(extra[0].maxSubtotal, 8);
  assert.equal(extra[0].type, "hold");
  assert.deepEqual(extra[0].quantities, { Forest: 5, Mountain: 3 });
  assert.deepEqual(extra[0].missingNames, ["Forest"]);
  assert.equal(groupWorkshopActions([gaps, a], [], [forest]).actions.length, 0);
  const selection = ["Forest"];
  const scoped = groupWorkshopActions([{ type: "cart", scope: "selection", cards: [] }], selection, [
    { ...make("Forest", 2), quantity: 6 },
  ]).actions[0];
  selection.splice(0);
  assert.deepEqual(scoped.cards, ["Forest"]);
  assert.deepEqual(scoped.quantities, { Forest: 6 });
  console.log(
    "PASS atomic swaps, rollback, stale/lock/budget guards and mixed quantities on 1 synthetic and " +
      lists.length +
      " saved deck fixtures.",
  );
}
void main();
