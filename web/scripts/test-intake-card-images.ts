import assert from "node:assert/strict";
import { imagesFromScryfallCards } from "../src/lib/inventory/intake-card-images";

const images = imagesFromScryfallCards([
  {
    tcgplayer_id: 553174,
    image_uris: { normal: "https://cards.scryfall.io/normal/front/a.jpg", small: "https://cards.scryfall.io/small/front/a.jpg" },
  },
  {
    tcgplayer_etched_id: 99,
    card_faces: [{ image_uris: { normal: "https://cards.scryfall.io/normal/front/b.jpg" } }],
  },
  { tcgplayer_id: 1 },
]);

assert.equal(images["553174"], "https://cards.scryfall.io/normal/front/a.jpg");
assert.equal(images["99"], "https://cards.scryfall.io/normal/front/b.jpg");
assert.equal(images["1"], undefined);

console.log("intake card images: ok");
