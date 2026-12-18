import assert from "node:assert/strict";
import type { CustomerDeckListEntryV1 } from "../src/lib/professor-deck-editor/deck-list-v1";
import {
  defaultShelfView,
  matchesShelfColors,
  matchesShelfText,
  sortShelfDecks,
  toggleShelfColor,
  type ShelfSort,
} from "../src/lib/professor-deck-editor/deck-shelf-view";

const base = { ...defaultShelfView, colors: ["U", "G"] };
assert(matchesShelfColors(["G", "R", "U"], base));
assert(!matchesShelfColors(["U"], base));
assert(matchesShelfColors(["G", "U"], { ...base, exact: true }));
assert(!matchesShelfColors(["G", "U", "R"], { ...base, exact: true }));
assert(!matchesShelfColors(undefined, { ...base, colors: ["C"] }));
assert(matchesShelfColors([], { ...base, colors: ["C"] }));
assert.deepEqual(toggleShelfColor(["U", "R"], "C"), ["C"]);
assert.deepEqual(toggleShelfColor(["C"], "W"), ["W"]);
assert.deepEqual(toggleShelfColor(["U", "G"], "G"), ["U"]);

const decks = [
  { key: "a", deckName: "Sky", commanderName: "Tawnos", registrationBracket: 3, structureScore: 78 },
  { key: "b", registrationBracket: 5, checkedBracket: 2, structureScore: null },
  { key: "c", registrationBracket: 4, structureScore: 95 },
  { key: "d", registrationBracket: 5, registrationBracketStale: true, structureScore: 78 },
] as CustomerDeckListEntryV1[];
assert(matchesShelfText(decks[0], " tAwNos "));
assert(matchesShelfText(decks[0], "Sky"));
const owned = new Map(
  [
    ["a", 40],
    ["b", 0],
    ["d", 100],
  ].map(([key, percent]) => [
    String(key),
    { owned: Number(percent), percent: Number(percent), total: 100, missing: [] },
  ]),
);
const sorted = (sort: ShelfSort, ascending = false) =>
  sortShelfDecks(decks, { ...defaultShelfView, sort, ascending }, owned)
    .map((d) => d.key)
    .join("");
assert.equal(sorted("bracket"), "cabd");
assert.equal(sorted("bracket", true), "bacd");
assert.equal(sorted("structure"), "cadb");
assert.equal(sorted("structure", true), "adcb");
assert.equal(sorted("owned"), "dabc");
assert.equal(sorted("owned", true), "badc");
assert.equal(sorted("manual"), "abcd");
console.log(
  "PASS deck shelf color identities, search, ties, stale checks, missing values and sort directions",
);
