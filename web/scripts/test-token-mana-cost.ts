/** Mana cost on a full card. Run: npx tsx scripts/test-token-mana-cost.ts */
import assert from "node:assert/strict";
import { sanitizeTokenCardV1, tokenManaCostV1, tokenManaSymbolsV1, TOKEN_MANA_COST_MAX_SYMBOLS } from "../src/lib/token-creator/design-v1";
import { defaultTokenCardV1 } from "../src/lib/token-creator/templates-v1";

assert.deepEqual(tokenManaSymbolsV1("{2}{B}{B}"), ["2", "B", "B"]);
assert.deepEqual(tokenManaSymbolsV1("2BB"), ["2", "B", "B"]);
assert.deepEqual(tokenManaSymbolsV1("1 w u"), ["1", "W", "U"]);
assert.deepEqual(tokenManaSymbolsV1("xrr"), ["X", "R", "R"]);
assert.deepEqual(tokenManaSymbolsV1("12G"), ["12", "G"]);
assert.deepEqual(tokenManaSymbolsV1("{W/U}{2/B}{G/P}"), ["W/U", "2/B", "G/P"]);
assert.deepEqual(tokenManaSymbolsV1("{W/W}{Q}{hello}"), [], "not mana symbols");
assert.deepEqual(tokenManaSymbolsV1(""), []);
assert.deepEqual(tokenManaSymbolsV1(null), []);
assert.equal(tokenManaSymbolsV1("W".repeat(50)).length, TOKEN_MANA_COST_MAX_SYMBOLS);
assert.equal(tokenManaCostV1("2bb"), "{2}{B}{B}");
assert.equal(tokenManaCostV1("free!"), "{R}", "only the letters that are symbols survive");
assert.equal(tokenManaCostV1("<script>"), "{S}{C}{R}");
assert.equal(tokenManaCostV1("!!"), "");

const base = defaultTokenCardV1("creature");
assert.ok(!("manaCost" in base), "a token has no cost");
assert.ok(!("manaCost" in sanitizeTokenCardV1(JSON.parse(JSON.stringify(base)), base)), "and saving does not add one");
assert.equal(sanitizeTokenCardV1({ ...base, manaCost: "3gg" }, base).manaCost, "{3}{G}{G}");
assert.ok(!("manaCost" in sanitizeTokenCardV1({ ...base, manaCost: "???" }, base)));
assert.ok(!("manaCost" in sanitizeTokenCardV1({ ...base, manaCost: 42 as unknown as string }, base)));
const withCost = { ...base, manaCost: "{1}{W}" };
assert.equal(sanitizeTokenCardV1(JSON.parse(JSON.stringify(withCost)), withCost).manaCost, "{1}{W}", "a saved cost survives a reload");
assert.ok(!("manaCost" in sanitizeTokenCardV1({ ...withCost, manaCost: "" }, withCost)), "clearing the field removes it");
console.log("token mana cost: all assertions passed");
