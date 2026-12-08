/**
 * Moxfield import helpers (URL parsing + decklist text shape).
 *
 *   npx tsx scripts/test-moxfield-import-v1.ts
 */
import assert from "node:assert/strict";
import {
  moxfieldDeckToImportTextV1,
  parseMoxfieldDeckPublicIdV1,
  parseMoxfieldUsernameV1,
} from "../src/lib/professor-deck-editor/moxfield-import-v1";

assert.equal(
  parseMoxfieldDeckPublicIdV1("https://moxfield.com/decks/5Mp2kEi4AEarvMNtbBWmFQ"),
  "5Mp2kEi4AEarvMNtbBWmFQ",
);
assert.equal(parseMoxfieldDeckPublicIdV1("5Mp2kEi4AEarvMNtbBWmFQ"), "5Mp2kEi4AEarvMNtbBWmFQ");
assert.equal(parseMoxfieldDeckPublicIdV1("not a link"), null);

assert.equal(parseMoxfieldUsernameV1("frogminute"), "frogminute");
assert.equal(
  parseMoxfieldUsernameV1("https://moxfield.com/users/frogminute"),
  "frogminute",
);
assert.equal(parseMoxfieldUsernameV1(""), null);

const text = moxfieldDeckToImportTextV1({
  boards: {
    commanders: {
      cards: { a: { quantity: 1, card: { name: "Pantlaza, Sun-Favored" } } },
    },
    mainboard: {
      cards: {
        b: { quantity: 1, card: { name: "Sol Ring" } },
        c: { quantity: 10, card: { name: "Forest" } },
      },
    },
  },
});
assert.match(text, /^Commanders\n1 Pantlaza, Sun-Favored\n\nMainboard\n/m);
assert.match(text, /1 Sol Ring/);
assert.match(text, /10 Forest/);

console.log("moxfield-import-v1 tests passed");
