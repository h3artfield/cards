import assert from "node:assert/strict";
import { checkTools, inspectRows } from "../src/lib/professor-deck-editor/assistant-tools";
import { binderSearch, creditMessage } from "../src/lib/professor-deck-editor/customer-tools";
import { fallbackInterpretation } from "../src/lib/store-inventory/interpret-inventory-query";
import { createEditableDeckFromBuildV1 } from "../src/lib/professor-deck-editor/from-build-v1";
import { createEditableDeckFromScratchV1 } from "../src/lib/professor-deck-editor/from-scratch-v1";
import { coachFacts } from "../src/lib/professor-deck-editor/coach-facts";
import { drawQuestion } from "../src/lib/professor-deck-editor/hand-mentor";
import type { CollectionCard } from "../src/lib/types";
import type { Piece } from "../src/lib/professor-deck-editor/workshop";
import type { BridgeRow } from "../src/lib/professor-deck-editor/deck-bridge";
import { entryEvents, renderEntryCase } from "../src/lib/professor-deck-editor/entry-events";
import { combatEvidence } from "../src/lib/professor-deck-editor/verify-advice";
const leader = { name: "Miirym, Sentinel Wyrm", oracleId: "m", colorIdentity: ["U", "R", "G"] };
const now = "2026-12-17";
const common = { customerId: "a", storeId: "s", storeSlug: "slug", deckId: "t", commander: leader, now };
const blank = createEditableDeckFromScratchV1(common);
assert.equal(blank.reportVersion, 2);
for (const current of [false, true]) {
  const source = {
    now,
    job: { userId: "a", buildId: "m", ...(current ? { reportVersion: 2 } : {}) },
    result: {
      commander: leader,
      status: "COMPLETE",
      constructedDeck: { lands: [{ name: "Island", copies: 99 }], nonlands: [] },
    },
  };
  const deck = createEditableDeckFromBuildV1(source as Parameters<typeof createEditableDeckFromBuildV1>[0]);
  assert(deck.ok);
  assert.equal(deck.deck.reportVersion, current ? 2 : undefined);
}
const deck = {
  ...blank,
  cards: ["Twinflame Tyrant", "Sol Ring", "Arcane Signet", "Bench"].map((name, i) => ({
    name,
    copies: 1,
    board: i === 3 ? "considering" : "mainboard",
  })),
} as typeof blank;
const pool = ["Twinflame Tyrant", "Sol Ring", "Arcane Signet", "Bench", "Forest", "Plains", leader.name].map(
  (name, i) => ({
    name,
    id: String(i),
    types: "Creature",
    ci: i === 5 ? ["W"] : [],
    text: "Text " + i,
    mv: 1,
    power: 2,
  }),
);
const entries = entryEvents([
  {...pool[0], name:"Copy maker", types:"Creature — Dragon", text:"Whenever another nontoken Dragon you control enters, create a token that's a copy of it, except the token isn't legendary."},
  {...pool[0], name:"Payoff", types:"Enchantment", text:"Whenever a Dragon you control enters, it deals X damage to any target, where X is the number of Dragons you control."},
  {...pool[0], name:"Visitor", types:"Creature — Dragon", text:"Whenever this creature or another Dragon you control enters, it deals X damage to any target, where X is the number of Dragons you control."},
]);
assert.equal(entries?.cases[0].totalDamage,15);
assert.deepEqual(entries?.cases[0].events.map(e=>e.observedBy),[
  ["Payoff","Visitor (original)"], ["Payoff","Visitor (original)","Visitor (copy)"]
]);
assert.equal(entries?.cases[1].totalDamage,6);
assert.match(renderEntryCase(entries!.cases[0]),/Payoff × 2 \+ Visitor × 3/);
assert.match(renderEntryCase(entries!.cases[0]),/token deals 9 and the original deals 6 for 15/);
const anthem = combatEvidence([{...pool[0],text:"Other colorless creatures you control get +3/+2.\nCreatures you control get +2/+2.\nWhenever you attack, creatures you control get +1/+1 until end of turn."}]);
assert.equal(anthem.length,2);
assert.deepEqual(anthem[0].selfAdjustment,[0,0]);
assert.deepEqual(anthem[0].adjustment,[3,2]);
assert.equal(anthem[1].excludedSource,undefined);
const plan = (t: unknown, cap: number | null = null, owned = false) =>
  checkTools([t], deck, pool, ["Sol Ring"], cap, owned)[0];
assert.equal(plan({ type: "cart", scope: "deck", missing: true, maxSubtotal: 15 }, 1234).maxSubtotal, 12.34);
assert.equal(plan({ type: "hold", cards: ["SOL RING"] }).cards[0], "Sol Ring");
assert.equal(plan({ type: "clone", name: "Flight" }).name, "Flight");
assert.equal(plan({ type: "compare", cards: ["Arcane Signet", "Forest"] }).type, "swap");
for (const tool of [
  { type: "pay" },
  { type: "cart" },
  { type: "cut", scope: "deck" },
  { type: "cut", cards: ["Bench"] },
  { type: "swap", cards: ["Sol Ring", "Forest"] },
  { type: "swap", cards: ["Arcane Signet", "Plains"] },
  { type: "binder", cards: ["Missing card"] },
  { type: "removeBinder", scope: "deck" },
  { type: "cart", scope: "selection", cards: ["Sol Ring"] },
  { type: "cart", cards: ["Sol Ring"], quantity: -1 },
])
  assert.throws(() => plan(tool));
assert.throws(() => plan({ type: "cart", scope: "deck" }, null, true));
const facts = coachFacts(deck, pool, "What stands out?", "", []);
assert(facts.recordedExamples?.some((e) => e.names.includes("Twinflame Tyrant")));
assert(!facts.library?.some(([name]) => name === "Bench"));
assert.equal(facts.printedPowerToughness?.[leader.name]?.[0], 2);
const cards = ["WUG", "UBW", "RUB", "GRB", "WRG", "GUR", "BGU", "WU", "WUBRG"].map((colors, i) => ({
  id: String(i),
  displayName: colors,
  colorIdentity: colors.split(""),
  category: "magic",
  createdAt: now,
  status: "owned",
})) as CollectionCard[];
assert.equal(binderSearch(cards, fallbackInterpretation("show me all the shards").patch).length, 5);
assert.equal(binderSearch(cards, fallbackInterpretation("wedges").patch).length, 2);
const rows = [
  {
    card: { name: "Forest", quantity: 4 },
    owned: 1,
    offers: [{ unitPrice: 2, quantity: 1, maxQuantity: 3 }],
  },
] as BridgeRow[];
assert.match(
  inspectRows({ type: "inspect", cards: [], scope: "deck" }, rows, [], true),
  /2 missing cards available for \$4.00 · 1 already/,
);
const pieces = [
  { name: "Forest", quantity: 98, land: true },
  { name: "Sol Ring", quantity: 1 },
  { name: "Miirym", quantity: 1, isCommander: true },
] as Piece[];
assert.match(drawQuestion(pieces, "Odds of Sol Ring by turn 3?")!, /10.1%/);
assert.match(drawQuestion(pieces, "What about turn 5?", "Odds of Sol Ring by turn 3?")!, /12.12%/);
assert.match(drawQuestion(pieces, "Odds of Miirym by turn 3?")!, /command zone/);
async function testBalance() {
  const native = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ balance: { balance: 23.7 } });
    assert.match(await creditMessage("fictional"), /23.70/);
    globalThis.fetch = async () => new Response(null, { status: 403 });
    assert.match(await creditMessage("fictional"), /Sign in/);
    globalThis.fetch = async () => Response.json({});
    assert.match(await creditMessage("fictional"), /couldn’t verify/);
  } finally {
    globalThis.fetch = native;
  }
  console.log(
    "PASS build routing, action guards, card evidence, shard and wedge filters, cart, draw odds, credit.",
  );
}
void testBalance();
