/**
 * DeckCheck import helpers (URL parsing + decklist text shape).
 *
 *   npx tsx scripts/test-deckcheck-import-v1.ts
 */
import assert from "node:assert/strict";
import {
  deckcheckDeckCommanderNamesV1,
  deckcheckDeckToImportTextV1,
  parseDeckCheckDeckIdV1,
  parseDeckCheckDeckRefsV1,
} from "../src/lib/professor-deck-editor/deckcheck-import-v1";

assert.equal(
  parseDeckCheckDeckIdV1("https://deckcheck.co/app/decklist/BcvRBeQ9FnnV"),
  "BcvRBeQ9FnnV",
);
assert.equal(
  parseDeckCheckDeckIdV1("https://deckcheck.co/app/deckview/abc123XYZ"),
  "abc123XYZ",
);
assert.equal(
  parseDeckCheckDeckIdV1("https://www.deckcheck.co/app/builder/sBid_JEUQZ4D?x=1"),
  "sBid_JEUQZ4D",
);
assert.equal(parseDeckCheckDeckIdV1("BcvRBeQ9FnnV"), "BcvRBeQ9FnnV");
assert.equal(parseDeckCheckDeckIdV1("not a link"), null);

assert.deepEqual(
  parseDeckCheckDeckRefsV1(
    "https://deckcheck.co/app/decklist/BcvRBeQ9FnnV\nsBid_JEUQZ4D\nhttps://deckcheck.co/app/decklist/BcvRBeQ9FnnV",
  ),
  ["BcvRBeQ9FnnV", "sBid_JEUQZ4D"],
);

const text = deckcheckDeckToImportTextV1({
  boards: {
    commanders: {
      cards: { a: { quantity: 1, card: { name: "Kykar, Zephyr Awakener" } } },
    },
    mainboard: {
      cards: {
        b: { quantity: 1, card: { name: "Sol Ring" } },
        c: { quantity: 10, card: { name: "Island" } },
      },
    },
  },
});
assert.match(text, /^Commanders\n1 Kykar, Zephyr Awakener\n\nMainboard\n/m);
assert.match(text, /1 Sol Ring/);
assert.match(text, /10 Island/);

assert.deepEqual(
  deckcheckDeckCommanderNamesV1({
    boards: { commanders: { cards: {} } },
    mainCommander: { name: "Kykar, Zephyr Awakener" },
  }),
  ["Kykar, Zephyr Awakener"],
);

console.log("deckcheck-import-v1 tests passed");
