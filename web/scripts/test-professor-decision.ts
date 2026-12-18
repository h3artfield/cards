import assert from "node:assert/strict";
import {
  auditList,
  entryDrawSupport,
  dominates,
  functionsOf,
  playerBrief,
  withProtectedCards,
} from "../src/lib/deck-synthesis/professor-decision";
import { applySolDirectedCriticSwapsV111 } from "../src/lib/deck-synthesis/professor-sol-directed-critic-v1-1-1";
import { normalizeHeadProfessorVerdictV111 } from "../src/lib/deck-synthesis/professor-sol-directed-head-professor-v1-1-1";
import { assignImportedCardRequirementV111 } from "../src/lib/deck-synthesis/professor-imported-optimize-plan-v1-1-1";
import type {
  CanonicalCardFactsV11 as Card,
  SolDirectedConstructedDeckV11 as Deck,
} from "../src/lib/deck-synthesis/professor-sol-directed-types-v1-1";
import { landAndRamp, setupThenPayoff } from "../src/lib/professor-deck-editor/opening-odds";
function card(name: string, oracleText: string, manaValue = 1, typeLine = "Creature — Elf"): Card {
  return {
    name,
    oracleId: name,
    typeLine,
    manaValue,
    oracleText,
    commanderLegal: true,
    isLand: false,
    colorIdentity: ["G"],
    semanticFunctions: [],
    semanticOracle: null,
  };
}
const elf = card("Elvish Mystic", "{T}: Add {G}.");
const bird = card("Birds of Paradise", "Flying\n{T}: Add one mana of any color.", 1, "Creature — Bird");
const entry = card(
  "Elemental Bond",
  "Whenever a creature you control with power 3 or greater enters, draw a card.",
  3,
  "Enchantment",
);
assert.equal(entryDrawSupport(entry, [{ ...elf, printedPower: 3 }, { ...bird, printedPower: 2 }, bird]), 1);
assert.equal(
  functionsOf(card("Selection", "{T}: Draw a card, then put this artifact on top of its owner's library."))
    .draw,
  false,
);
const removal = card("Beast Within", "Destroy target permanent.", 3, "Instant");
const filler = card("Vanilla", "", 6);
const dragon = card("Utvara Hellkite", "", 8, "Creature — Dragon");
const scourge = card("Scourge of Valkas", "", 5, "Creature — Dragon");
const leader = card(
  "Miirym, Sentinel Wyrm",
  "Whenever another nontoken Dragon you control enters, create a token that's a copy of it.",
  6,
  "Legendary Creature — Dragon",
);
const evidence = auditList(leader, [dragon, scourge, elf, bird], 11);
assert.equal(evidence.trigger?.printed, 2);
assert.equal(evidence.library, 15);
assert.equal(evidence.independentLines, 1);
assert.equal(
  auditList(
    card("Tawnos", "Whenever you cast a Beast or Bird creature spell, you may copy it."),
    [bird, elf, dragon],
    10,
  ).trigger?.printed,
  1,
);
assert.equal(normalizeHeadProfessorVerdictV111(JSON.parse(JSON.stringify({ evidence })))?.evidence?.early, 2);
assert.equal(normalizeHeadProfessorVerdictV111({ evidence: "old" })?.evidence, undefined);
assert.equal(landAndRamp(5, 3, 1, 3), 30);
// Of 120 equally likely orders, 36 have the required 3-card opening, 18 include the payoff by draw four.
assert.equal(setupThenPayoff(5, 3, 1, 1, 3, 4), 15);
assert.equal(setupThenPayoff(5, 3, 1, 1, 3, 5), 30);
assert.equal(setupThenPayoff(5, 3, 1, 2, 3, 5), null);
assert.equal(dominates({ ...evidence, fast: 1 }, evidence), true);
assert.equal(dominates({ ...evidence, fast: 1, early: 0 }, evidence), false);
assert.equal(landAndRamp(5, 3, 3, 3), null);
assert.equal(landAndRamp(99, 38, 10), 57.4);
assert.equal(functionsOf(card("blink", "Exile target permanent you control.")).answers, false);
assert.equal(
  functionsOf(
    card(
      "combat",
      "Whenever this creature deals combat damage to a player, it deals that much damage to each creature they control.",
    ),
  ).answers,
  false,
);
assert.equal(functionsOf(card("Negate", "Counter target noncreature spell.", 2, "Instant")).fast, true);
assert.equal(
  functionsOf(card("token", "Create a Treasure token. ({T}: Add one mana of any color.)")).early,
  false,
);
assert.equal(
  assignImportedCardRequirementV111(
    card("Dragon Tempest", "Whenever a Dragon you control enters, it deals X damage to any target."),
  ).requirementId,
  "triggered_damage",
);
const deck = {
  commander: leader,
  landCount: 38,
  lands: [],
  nonlands: [elf, dragon, scourge, filler],
  primaryWinPaths: [],
  secondaryWinPaths: [],
  structuralNecessities: [],
  replaceableFlex: [],
} as unknown as Deck;
const dict = Object.fromEntries(
  [
    ...deck.nonlands,
    removal,
    bird,
    { ...card("Off color", ""), colorIdentity: ["W"] },
    { ...card("Banned", ""), commanderLegal: false },
  ].map((c) => [c.name, c]),
) as Record<string, Card>;
const swap = (cut: string, add: string) => ({ cut, add, reason: "unverified explanation" });
const input = [swap("Vanilla", removal.name), swap(elf.name, bird.name)];
const run = (text: string, swaps = input, review = true) =>
  applySolDirectedCriticSwapsV111({
    deck,
    candidateDictionary: dict,
    swaps,
    decision: { text, bracket: 3, review },
  });
const named = "Swap out Elvish Mystic for Birds of Paradise";
assert.deepEqual(
  run(named).appliedSwaps.map((c) => c.add),
  [bird.name],
);
assert.match(run(named).appliedSwaps[0].reason, /any color.*Give up.*\{G\}/);
assert.equal(run(withProtectedCards(named, [elf.name])).appliedSwaps.length, 0);
assert.equal(playerBrief(withProtectedCards("", [elf.name]).trim()).keep[0], "elvish mystic");
for (const text of [
  "What bracket is this deck?",
  "How do I win after a board wipe?",
  "Swap out all Dragons for Birds and redesign deck",
])
  assert.equal(run(text).appliedSwaps.length, 0);
assert.equal(run("Suggest a swap").appliedSwaps.length, 1);
assert.equal(run("More removal").appliedSwaps[0].add, removal.name);
assert.equal(run("More card draw").appliedSwaps.length, 0);
for (const add of ["Off color", "Banned"])
  assert.equal(run("Replace Vanilla with " + add, [swap("Vanilla", add)]).appliedSwaps.length, 0);
assert.equal(
  run("", [swap(dragon.name, removal.name)], false).rejectedSwaps[0].reason,
  "REMOVES_LAST_FALLBACK",
);
assert.equal(run("", [swap(elf.name, removal.name)], false).rejectedSwaps[0].reason, "EARLY_MANA_LOSS");
assert.equal(deck.nonlands[0].name, elf.name);
console.log(
  "PASS role conditions, commander triggers, odds, replay evidence, locks, grade persistence, scope, legality and fallback protection",
);
