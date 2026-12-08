import { fuzzyNameMatches, normalizeCardNameQuery } from "./fuzzy-card-name";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

assert(normalizeCardNameQuery("Lightning Bolt!") === "lightning bolt", "normalize strips punct");
assert(fuzzyNameMatches("Lightning Bolt", "lightnig bolt"), "1–2 edit distance matches typo");
assert(fuzzyNameMatches("Lightning Bolt", "lightning bolt"), "exact after normalize");
assert(!fuzzyNameMatches("Sol Ring", "lightning bolt"), "unrelated names do not match");

console.log("fuzzy-card-name.selftest: ok");
