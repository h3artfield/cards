/**
 * The second name line on a Token Creator card: what each look gives it, where it sits, and what is
 * kept when a card is saved. Pure functions only; the drawing is checked by eye in a browser.
 *
 *   npx tsx scripts/test-token-subtitle.ts
 */
import assert from "node:assert/strict";
import { defaultSubtitleV1, sanitizeTokenCardV1, tokenHasSubtitleV1, tokenSubtitleBoxV1, tokenSubtitleV1, TOKEN_SUBTITLE_STYLES_V1, type TokenCardV1 } from "../src/lib/token-creator/design-v1";
import { TOKEN_FAMILIES_V1, defaultTokenCardV1 } from "../src/lib/token-creator/templates-v1";

const base = defaultTokenCardV1("creature", "retro_collectible");
const withLine = (card: TokenCardV1, more: Partial<TokenCardV1> = {}): TokenCardV1 => ({ ...card, subtitle: "Innocent Traveler", ...more });

// A card with no second line is exactly what it was.
assert.equal(tokenHasSubtitleV1(base), false);
assert.equal(tokenSubtitleBoxV1(base), null);
const saved = sanitizeTokenCardV1(base, base);
assert.ok(!("subtitle" in saved) && !("sub" in saved), "nothing is written for a card without one, so old designs keep their shape");
assert.equal(tokenHasSubtitleV1({ ...base, subtitle: "   " }), false, "spaces are not a second line");

// Every look gives it a shape of its own, and every shape is one the editor offers.
const styles = new Map<string, string>();
for (const family of TOKEN_FAMILIES_V1) {
  const card = withLine(defaultTokenCardV1("creature", family.id));
  const sub = defaultSubtitleV1(card);
  styles.set(family.id, sub.style);
  assert.ok(TOKEN_SUBTITLE_STYLES_V1.some((style) => style.id === sub.style) && sub.style !== "none", `${family.id}: a style the editor offers`);
  assert.ok(sub.size >= 16 && sub.size < card.title.size, `${family.id}: smaller than the name, never tiny`);
  assert.equal(sub.font, card.title.font, `${family.id}: the name's own font`);
  if (card.title.plate === "none") assert.equal(sub.style, "plain", `${family.id}: no name plate, so lettering only`);
  else assert.notEqual(sub.style, "plain", `${family.id}: a name plate, so it hangs from it`);
}
assert.ok(new Set(styles.values()).size >= 3, "the looks do not all get the same shape");
assert.equal(styles.get("retro_collectible"), "banner");

// It hangs from the name bar, tucked a little behind it, inside the bar's width, and moves with it.
{
  const card = withLine({ ...base, title: { ...base.title, align: "center" } });
  const bar = card.title.box;
  const box = tokenSubtitleBoxV1(card)!;
  assert.ok(box.y < bar.y + bar.h && box.y > bar.y + bar.h * 0.5, "its top is tucked behind the bottom of the name bar");
  assert.ok(box.y + box.h > bar.y + bar.h + 10, "and it hangs below it");
  assert.ok(box.x >= bar.x && box.x + box.w <= bar.x + bar.w, "inside the bar's width");
  assert.ok(Math.abs(box.x + box.w / 2 - (bar.x + bar.w / 2)) <= 1, "centred under a centred name") ;
  const moved = tokenSubtitleBoxV1({ ...card, title: { ...card.title, box: { ...bar, x: bar.x + 40, y: bar.y + 100 } } })!;
  assert.deepEqual([moved.x - box.x, moved.y - box.y], [40, 100], "drag the name and it comes too");
  const left = tokenSubtitleBoxV1({ ...card, title: { ...card.title, align: "left" } })!;
  const right = tokenSubtitleBoxV1({ ...card, title: { ...card.title, align: "right" } })!;
  assert.ok(left.x < box.x && right.x > box.x && right.x + right.w <= bar.x + bar.w, "it follows the name's side");
  const plain = tokenSubtitleBoxV1({ ...card, sub: { ...tokenSubtitleV1(card), style: "plain" } })!;
  assert.equal(plain.y, bar.y + bar.h, "lettering alone starts under the bar, with nothing to tuck");
  assert.equal(tokenSubtitleBoxV1({ ...card, sub: { ...tokenSubtitleV1(card), style: "none" } }), null, "hidden means nothing is drawn");
  assert.equal(tokenSubtitleBoxV1({ ...card, title: { ...card.title, show: false } }), null, "no name, no second line");
}

// Saving: the words and the look are kept, tidied and bounded.
{
  const kept = sanitizeTokenCardV1({ ...base, subtitle: "  Sisay,   Weatherlight Captain ", sub: { style: "ribbon", width: 5, size: 500, font: "not-a-font", italic: false, color: "#abcdef", plateColor: "javascript:x" } }, base);
  assert.equal(kept.subtitle, "Sisay, Weatherlight Captain");
  assert.deepEqual([kept.sub?.style, kept.sub?.width, kept.sub?.size, kept.sub?.font, kept.sub?.italic, kept.sub?.color], ["ribbon", 1, 48, base.title.font, false, "#abcdef"]);
  assert.notEqual(kept.sub?.plateColor, "javascript:x", "a colour that is not a colour is not kept");
  assert.equal(sanitizeTokenCardV1({ ...base, subtitle: "x".repeat(200) }, base).subtitle?.length, 60);
  assert.equal(sanitizeTokenCardV1({ ...base, sub: { style: "sparkly" } }, base).sub?.style, "banner", "an unknown style becomes the plain default");
  assert.ok(!("subtitle" in sanitizeTokenCardV1({ ...base, subtitle: 7 }, base)), "words that are not words are dropped");
  // An edit that does not mention the line keeps the one already there.
  const before = withLine(base);
  const after = sanitizeTokenCardV1({ name: "New Name" }, before);
  assert.deepEqual([after.name, after.subtitle], ["New Name", "Innocent Traveler"]);
  assert.ok(!("subtitle" in sanitizeTokenCardV1({ subtitle: "" }, before)), "clearing the field removes the line");
}

console.log("token subtitle: all assertions passed");
