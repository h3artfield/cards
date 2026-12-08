/**
 * Parse shelf-label QR payloads into card link keys.
 *
 *   npx tsx scripts/test-shelf-label-qr.ts
 */
import assert from "node:assert/strict";
import { cardLinkKeyFromQrValue } from "../src/components/store-inventory/ShelfLabelQrScanner";

assert.equal(
  cardLinkKeyFromQrValue("https://thegamelodge.store/s/thegamelodge/c/593337-nm-f", "thegamelodge"),
  "593337-nm-f",
);
assert.equal(
  cardLinkKeyFromQrValue("/s/thegamelodge/c/m-3f9a1c2b7d-nm", "thegamelodge"),
  "m-3f9a1c2b7d-nm",
);
assert.equal(cardLinkKeyFromQrValue("593337-nm-f", "thegamelodge"), "593337-nm-f");
assert.equal(
  cardLinkKeyFromQrValue("https://thegamelodge.store/s/other/c/593337-nm-f", "thegamelodge"),
  null,
);
assert.equal(cardLinkKeyFromQrValue("not a label", "thegamelodge"), null);

console.log("shelf-label qr parse tests passed");
