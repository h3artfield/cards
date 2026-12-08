/**
 *   npx tsx scripts/test-fuzzy-card-name.ts
 */
import assert from "node:assert/strict";
import {
  fuzzyNameMatches,
  queryNeedsClerkAssist,
  bestFuzzyNameCorrection,
} from "../src/lib/inventory/fuzzy-card-name";

assert.equal(fuzzyNameMatches("Lightning Bolt", "lightning bolt"), true);
assert.equal(fuzzyNameMatches("Lightning Bolt", "lightnig bolt"), true);
assert.equal(fuzzyNameMatches("Lightning Bolt", "bolt"), true);
assert.equal(fuzzyNameMatches("Sol Ring", "soll ring"), true);
assert.equal(fuzzyNameMatches("Counterspell", "xyzzy"), false);

assert.equal(queryNeedsClerkAssist("Lightning Bolt"), false);
assert.equal(queryNeedsClerkAssist("lightnig bolt"), false);
assert.equal(queryNeedsClerkAssist("red burn spells under $5"), true);
assert.equal(queryNeedsClerkAssist("mono green ramp"), true);

assert.equal(
  bestFuzzyNameCorrection("lightnig bolt", ["Sol Ring", "Lightning Bolt", "Shock"]),
  "Lightning Bolt",
);

console.log("fuzzy-card-name tests passed");
