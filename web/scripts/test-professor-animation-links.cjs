// Offline. Run from web with node scripts/test-professor-animation-links.cjs.
// Compare overlapping combat and animation links on the same pair of cards.
require("./refresh-professor-preview-pools.cjs");
const assert = require("node:assert/strict");
const { deckLinks } = require("@/lib/semantic-visualization/deck-links");
const { exchangeImpact } = require("@/lib/professor-deck-editor/exchange-impact");
const leader = {
  name: "Animator",
  mv: 3,
  types: "Legendary Creature",
  text: 'During your turn, each non-Equipment artifact and non-Aura enchantment you control with mana value 4 or greater is a 4/4 Elemental creature in addition to its other types and has indestructible, haste, and "Whenever this creature deals combat damage to a player, draw a card."',
};
const sample = (name, text, types = "Enchantment", mv = 4) => ({ name, types, mv, text });
const pool = [
  leader,
  sample(
    "Devotion",
    "As long as your devotion to green is less than five, this God isn't a creature.\nOther creatures you control have trample.",
    "Legendary Enchantment Creature — God",
  ),
  sample("Temporary", "During another player's turn this is not a creature."),
  sample("Overlord", "Impending 4—{1}{G}{G} (It isn't a creature.)", "Enchantment Creature — Avatar"),
  sample("Not a type change", "If it isn't a creature card, put it on the bottom of the library."),
  sample("Wall", "Defender", "Artifact Creature — Wall"),
  sample("Stalled", "This artifact enters tapped.", "Artifact"),
  sample("Ordinary", "Draw a card."),
  sample("War drums", "Creatures you control have menace.", "Enchantment", 3),
  sample("Chant", "Attacking creatures you control get +1/+0 and have menace."),
  sample("Restricted", "Sliver creatures you control have menace.", "Creature", 2),
  sample("No blocks", "Creatures can't block."),
  sample("Small", "Creatures you control have trample.", "Enchantment", 2),
  sample("Aura", "Enchant creature", "Enchantment — Aura"),
  sample("Equipment", "Equip {1}", "Artifact — Equipment"),
];
const links = deckLinks(
  pool.map((c) => ({
    name: c.name,
    oracleText: c.text,
    typeLine: c.types,
    mv: c.mv,
    isCommander: c === leader,
  })),
);
const reason = (n) => links.find((l) => l.from === n && l.to === leader.name)?.reason;
assert.match(reason("Devotion"), /devotion.*later type effect.*noncreature.*Trample/);
assert.match(reason("Overlord"), /time counters/);
assert.doesNotMatch(reason("Not a type change"), /competing/);
assert.match(reason("Temporary"), /competing type change/);
for (const n of ["Wall", "Stalled"]) assert.match(reason(n), /attack restrictions/);
assert.match(reason("Ordinary"), /hasty 4\/4/);
assert.match(reason("Small"), /Trample/);
assert.doesNotMatch(reason("Small"), /4\/4/);
assert.match(reason("War drums"), /menace.*do not stack/);
assert.match(reason("Chant"), /hasty 4\/4.*menace.*do not stack/);
assert.equal(reason("Restricted"), undefined);
assert.match(reason("No blocks"), /disables your blockers/);
for (const n of ["Aura", "Equipment"]) assert.equal(reason(n), undefined);
const deck = {
  commander: leader,
  cards: ["Ordinary", "Wall"].map((name) => ({ name, board: "mainboard", copies: 1 })),
};
const comparison = exchangeImpact(deck, pool, [
  { type: "swap", cards: ["Ordinary", "Devotion"] },
  { type: "swap", cards: ["Wall", "Small"] },
]);
assert.match(comparison.incoming[0].possibleLinks[0][1], /devotion/);
assert.match(comparison.incoming[1].possibleLinks[0][1], /Trample/);
console.log("Animation and overlapping combat links passed.");
