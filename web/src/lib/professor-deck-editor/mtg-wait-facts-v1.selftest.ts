import assert from "node:assert/strict";
import { MTG_WAIT_FACTS_V1, MTG_WAIT_FACT_MS_V1, shuffledMtgWaitFactsV1 } from "./mtg-wait-facts-v1";

assert.ok(MTG_WAIT_FACTS_V1.length >= 200, "the wait screen needs about 200 Magic notes");
assert.equal(MTG_WAIT_FACT_MS_V1, 10_000);
const titles = MTG_WAIT_FACTS_V1.map((fact) => fact.title);
assert.equal(new Set(titles).size, titles.length, "wait notes must have unique titles");
for (const fact of MTG_WAIT_FACTS_V1) {
  assert.ok(fact.title.trim());
  assert.ok(fact.body.trim());
}
const shuffled = shuffledMtgWaitFactsV1(7);
assert.equal(shuffled.length, MTG_WAIT_FACTS_V1.length);
assert.notDeepEqual(
  shuffled.map((fact) => fact.title),
  MTG_WAIT_FACTS_V1.map((fact) => fact.title),
);
console.log("mtg-wait-facts-v1 selftest ok", MTG_WAIT_FACTS_V1.length);
