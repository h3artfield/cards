// Offline. Run from web with node scripts/test-professor-activated-costs.cjs.
// Also checks the optional local Oracle catalog when present.
require("./refresh-professor-preview-pools.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { activatedCosts, castingTiming, coachFacts } = require("@/lib/professor-deck-editor/coach-facts");
const copy = {
  name: "Copyist",
  id: "1234",
  text: "Haste\n{T}: Create a token that's a copy of target nonlegendary creature you control.",
  types: "Legendary Creature — Goblin",
  mv: 5,
  cost: "{2}{R}{R}{R}",
};
const pump = {
  name: "Other permanent",
  id: "5678",
  text: "Whenever a creature enters, you gain 1 life.\n{2}{R}: Creatures you control get +1/+0 until end of turn.",
  types: "Enchantment",
  mv: 4,
  cost: "{3}{R}",
};
const rows = [
  copy,
  pump,
  undefined,
  copy,
  { name: "Giver", text: 'Each other creature has "{T}: Add {G}."\nEquip {1} ({1}: Attach.)' },
  { name: "Colon", text: "Ultimate Magic: Meteor deals damage." },
  { name: "Land", text: "{T}: Add {G}.\nChannel — {1}{G}, Discard this card: Destroy target artifact." },
  { name: "Walker", text: "+1: Draw a card.\n−X: Create X tokens." },
  { name: "Outlet", text: "Sacrifice a creature: Draw a card." },
];
assert.deepEqual(activatedCosts(rows), {
  Copyist: ["{T}"],
  "Other permanent": ["{2}{R}"],
  Land: ["{T}", "{1}{G}, Discard this card"],
  Walker: ["+1", "−X"],
  Outlet: ["Sacrifice a creature"],
});
const facts = coachFacts(
  {
    commander: { name: copy.name, oracleId: copy.id },
    cards: [{ name: pump.name, oracleId: pump.id, copies: 1, board: "mainboard" }],
  },
  [copy, pump],
  "How much does copying cost?",
  "",
  [],
);

assert.deepEqual(facts.castingTiming.instantOrFlash, []);
const timing = castingTiming([
  ...[copy, pump],
  undefined,
  { name: "Flier", types: "Creature", text: "Flash, flying" },
  {
    name: "Choice",
    types: "Sorcery",
    text: "You may cast this spell as though it had flash if you pay {2} more to cast it.",
  },
  { name: "Spell", types: "Kindred Instant — Elf", text: "Draw a card." },
  { name: "Spell", types: "Kindred Instant — Elf", text: "Draw a card." },
  { name: "Two sides", types: "Creature // Instant", text: "Haste" },
  { name: "Graveyard", types: "Sorcery", text: "Flashback {R}" },
  { name: "Various", types: "Creature", text: "Flash; convoke" },
]);
assert.deepEqual(timing.instantOrFlash, ["Flier", "Spell", "Various"]);
assert.deepEqual(timing.checkOracleForExceptions, ["Choice"]);
assert.equal(facts.mana.Copyist, copy.cost);
assert.deepEqual(facts.activatedCosts, activatedCosts([copy, pump]));
const comparisons = coachFacts(
  {
    commander: { name: copy.name, oracleId: copy.id },
    cards: [],
  },
  [
    copy,
    { ...pump, id: "a", name: "Fling", types: "Instant" },
    { ...pump, id: "b", name: "Kazuul's Fury // Kazuul's Cliffs", types: "Instant" },
    { ...pump, id: "c", name: "Opt", types: "Instant" },
    { ...pump, id: "d", name: "Commander", types: "Creature" },
  ],
  "Which option is a better fit for commanders, Fling or Kazuul’s Fury?",
  "",
  [],
);
assert.deepEqual(
  new Set(Object.keys(comparisons.rules)),
  new Set(["Copyist", "Fling", "Kazuul's Fury // Kazuul's Cliffs"]),
);
assert.equal(comparisons.library.length, 0);
const file = ".cache/card-studio/theme-pool.json.gz";
if (fs.existsSync(file)) {
  const cards = JSON.parse(require("node:zlib").gunzipSync(fs.readFileSync(file)));
  const activations = activatedCosts(cards);
  const speeds = castingTiming(cards);
  for (const name of ["Goblin Bombardment", "Greater Good", "Farewell"])
    assert(!speeds.instantOrFlash.includes(name));
  for (const name of ["Dictate of the Twin Gods", "Swords to Plowshares"])
    assert(speeds.instantOrFlash.includes(name));
  assert(speeds.checkOracleForExceptions.includes("Asinine Antics"));
  assert.deepEqual(activations["Kiki-Jiki, Mirror Breaker"], ["{T}"]);
  assert.deepEqual(activations["Purphoros, God of the Forge"], ["{2}{R}"]);
  assert.deepEqual(activations["Goblin Engineer"], ["{R}, {T}, Sacrifice an artifact"]);
  assert.deepEqual(activations["Boseiju, Who Endures"], ["{T}", "{1}{G}, Discard this card"]);
  assert.equal(activations["Fable of the Mirror-Breaker // Reflection of Kiki-Jiki"], undefined);
  console.log("Checked", cards.length, "cards,", Object.values(activations).flat().length, "explicit costs");
}
console.log("Activation evidence passed.");
