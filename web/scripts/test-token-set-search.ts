/** Typing a set: name, code, year. Run: npx tsx scripts/test-token-set-search.ts */
import assert from "node:assert/strict";
import { TOKEN_SET_INDEX_V1 } from "../src/lib/token-creator/set-index-v1";
import { findTokenSetV1, searchTokenSetsV1, tokenSetSearchKeyV1 } from "../src/lib/token-creator/set-search-v1";

const all = searchTokenSetsV1("");
assert.equal(all.length, TOKEN_SET_INDEX_V1.length, "nothing typed lists every set");
for (let i = 1; i < all.length; i += 1) assert.ok(all[i - 1].released >= all[i].released, "newest first");
assert.equal(searchTokenSetsV1("   ").length, all.length);

for (const set of TOKEN_SET_INDEX_V1) {
  assert.ok(searchTokenSetsV1(set.name).some((s) => s.code === set.code), `${set.name} finds itself`);
  assert.equal(searchTokenSetsV1(set.code)[0].code, set.code, `${set.code} comes first for its code`);
  assert.ok(searchTokenSetsV1(set.code.replace(/^t/, "").toUpperCase()).some((s) => s.code === set.code), `${set.code} without the t`);
}
const strix = searchTokenSetsV1("strixhaven");
assert.ok(strix.length >= 1 && strix.every((s) => /strixhaven/i.test(s.name + (s.setting ?? ""))), "strixhaven");
assert.ok(/strixhaven/i.test(strix[0].name));
assert.ok(searchTokenSetsV1("STRIX")[0].name.toLowerCase().includes("strix"), "case and part words");
assert.equal(searchTokenSetsV1("zzzz no such set").length, 0);
assert.equal(tokenSetSearchKeyV1("Lorwyn: Eclipsed"), "lorwyn eclipsed");
const y = searchTokenSetsV1("2019");
assert.ok(y.length > 0 && y.every((s) => s.released.startsWith("2019") || /2019/.test(s.name)), "a year lists that year");

assert.equal(findTokenSetV1(""), null);
assert.equal(findTokenSetV1("no such set"), null);
const one = TOKEN_SET_INDEX_V1[0];
assert.equal(findTokenSetV1(one.code)?.code, one.code);
console.log(`token set search: ${TOKEN_SET_INDEX_V1.length} sets, all assertions passed; strixhaven ->`, strix.map((s) => `${s.name} (${s.code})`).join(", "));
