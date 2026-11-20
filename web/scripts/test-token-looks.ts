/**
 * The pick-a-look list: every look has its own id and name, survives a save and reload with its
 * frame intact, and keeps the standard card shape (the layout boxes stay inside the card).
 * Run: npx tsx scripts/test-token-looks.ts
 */
import assert from "node:assert/strict";
import { sanitizeTokenCardV1 } from "../src/lib/token-creator/design-v1";
import { TOKEN_CARD_DIMENSIONS_V1, TOKEN_FAMILIES_V1, defaultTokenCardV1, tokenFamilyByIdV1 } from "../src/lib/token-creator/templates-v1";

assert.ok(TOKEN_FAMILIES_V1.length >= 40, `expected at least 40 looks, got ${TOKEN_FAMILIES_V1.length}`);
assert.equal(new Set(TOKEN_FAMILIES_V1.map((f) => f.id)).size, TOKEN_FAMILIES_V1.length, "look ids are unique");
assert.equal(new Set(TOKEN_FAMILIES_V1.map((f) => f.label)).size, TOKEN_FAMILIES_V1.length, "look names are unique");

const seen = new Set<string>();
for (const family of TOKEN_FAMILIES_V1) {
  assert.match(family.id, /^[a-z0-9_]+$/, family.id);
  assert.equal(tokenFamilyByIdV1(family.id).id, family.id);
  const card = defaultTokenCardV1("creature", family.id);
  seen.add(card.frame.style);
  const again = sanitizeTokenCardV1(JSON.parse(JSON.stringify(card)), card);
  assert.equal(again.frame.style, card.frame.style, `${family.id} keeps its frame after a save`);
  assert.equal(again.frame.color, card.frame.color, `${family.id} keeps its colour`);
  for (const name of ["title", "type", "rules", "pt", "art"] as const) {
    const box = (card[name] as { box?: { x: number; y: number; w: number; h: number } }).box;
    if (!box) continue;
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= TOKEN_CARD_DIMENSIONS_V1.width && box.y + box.h <= TOKEN_CARD_DIMENSIONS_V1.height, `${family.id} ${name} box stays on the card`);
  }
}
for (const style of ["wood", "crystal", "scales", "circuit"]) assert.ok(seen.has(style), `a look uses the ${style} frame`);
// An unknown frame style from an old or hand-edited save falls back, it does not crash the renderer.
const base = defaultTokenCardV1("creature", "dragon_hoard");
const odd = sanitizeTokenCardV1({ ...JSON.parse(JSON.stringify(base)), frame: { ...base.frame, style: "lava" } }, base);
assert.equal(odd.frame.style, "scales");

console.log(`token looks: ${TOKEN_FAMILIES_V1.length} looks, all assertions passed`);
