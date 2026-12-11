import assert from "node:assert/strict";
import sharp from "sharp";
import {
  cardsForGallery,
  christmasStoragePaths,
  parseGalleryLimit,
  pictureIsMine,
  publicChristmasCard,
  toggleGallerySelection,
} from "../src/lib/christmas-gallery";
import { christmasOwnerKey, christmasOwnerToken, newChristmasOwnerToken } from "../src/lib/christmas-owner";
import { painterPrompt, paintingBrief, plannerPlan } from "../src/lib/christmasfy-brief";
import { christmasThumb } from "../src/lib/lodge-christmas-cards";

assert.equal(parseGalleryLimit(null), null);
assert.equal(parseGalleryLimit(""), null);
assert.equal(parseGalleryLimit("50"), 50);
assert.throws(() => parseGalleryLimit("0"), /whole number/);
assert.throws(() => parseGalleryLimit("no"), /whole number/);

const cards = [
  { id: "new", hidden: false },
  { id: "secret", hidden: true },
  { id: "older", hidden: false },
  { id: "oldest", hidden: false },
];

assert.deepEqual(
  cardsForGallery(cards, null).map((card) => card.id),
  ["new", "older", "oldest"],
);
assert.deepEqual(
  cardsForGallery(cards, 2).map((card) => card.id),
  ["new", "older"],
);
assert.equal(cardsForGallery(cards, 50).length, 3);
assert.deepEqual(toggleGallerySelection(["a"], "b"), ["a", "b"]);
assert.deepEqual(toggleGallerySelection(["a", "b"], "a"), ["b"]);
assert.deepEqual(toggleGallerySelection(["a"], ""), ["a"]);

const brief = paintingBrief("  The hippo rises as a river-lantern, its breath a string of gold lights.  ");
assert.ok(brief?.includes("river-lantern"));
assert.ok(brief?.endsWith("Return only the painting."));
assert.equal(paintingBrief("too short"), null);

const sand = plannerPlan("Sandworm");
assert.ok(sand.includes('"Sandworm"'));
assert.ok(sand.includes("creative and funny"));
assert.ok(sand.includes("staying true to the card's identity"));
assert.equal(sand.includes("water"), false);
const sandPaint = painterPrompt("Sandworm", "The worm wears the desert as a red-and-green scarf and grins at its own shadow.");
assert.ok(sandPaint.startsWith('The card is named "Sandworm". Stay true to that identity.'));
assert.equal(sandPaint.includes("water"), false);
const hippoPaint = painterPrompt("Bull Hippo", null);
assert.ok(hippoPaint.startsWith('The card is named "Bull Hippo". Stay true to that identity.'));
assert.ok(hippoPaint.includes("creative, funny Christmas"));

const files = christmasStoragePaths({
  storagePath: "christmas/store/card.png",
  image: "https://firebasestorage.googleapis.com/v0/b/bucket/o/christmas%2Fstore%2Fcard.png?alt=media&token=abc",
  thumb: "https://firebasestorage.googleapis.com/v0/b/bucket/o/christmas%2Fstore%2Fcard-thumb.jpg?alt=media&token=abc",
});
assert.ok(files.includes("christmas/store/card.png"));
assert.ok(files.includes("christmas/store/card-thumb.jpg"));
assert.deepEqual(christmasStoragePaths({ storagePath: "../secret" }), []);

const maker = newChristmasOwnerToken();
const other = newChristmasOwnerToken();
assert.equal(christmasOwnerToken(maker), maker);
assert.equal(christmasOwnerToken("nope"), null);
assert.equal(christmasOwnerToken(maker.slice(0, 32)), null);
const makerKey = christmasOwnerKey(maker);
assert.notEqual(makerKey, maker);
assert.equal(pictureIsMine(makerKey, makerKey), true);
assert.equal(pictureIsMine(makerKey, christmasOwnerKey(other)), false);
assert.equal(pictureIsMine(null, makerKey), false);
const shown = publicChristmasCard(
  {
    id: "card",
    name: "Sol Ring",
    setName: "Commander",
    image: "https://example.com/a.jpg",
    thumb: null,
    createdAt: "2026-12-11T00:00:00.000Z",
    hidden: false,
    ownerKey: makerKey,
  },
  makerKey,
);
assert.equal(shown.mine, true);
assert.equal("ownerKey" in shown, false);
assert.equal(
  publicChristmasCard(
    {
      id: "old",
      name: "Sandworm",
      setName: "Unstable",
      image: "https://example.com/b.jpg",
      thumb: null,
      createdAt: "2026-12-01T00:00:00.000Z",
      hidden: false,
    },
    makerKey,
  ).mine,
  false,
);

void sharp({
  create: { width: 900, height: 1200, channels: 3, background: { r: 180, g: 40, b: 40 } },
})
  .jpeg()
  .toBuffer()
  .then(async (source) => {
    const thumb = await christmasThumb(source);
    assert.ok(thumb);
    const meta = await sharp(thumb).metadata();
    assert.equal(meta.width, 430);
    assert.ok((meta.height ?? 0) > 0 && (meta.height ?? 0) <= 575);
    console.log("christmas gallery: ok");
  });
