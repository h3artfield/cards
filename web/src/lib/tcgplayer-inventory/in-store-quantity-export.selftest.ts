import assert from "node:assert/strict";
import {
  isInStoreQuantityExportHeaders,
  parseTcgplayerInventoryExportCsv,
} from "./parse-export-csv";
import { combineInventoryListsV1 } from "../inventory/combined-list";

const binderCsv = [
  "TCGplayer Id,Condition,Add to Quantity,TCG Marketplace Price",
  "8006585,Near Mint Foil,2,2.57",
  "5641449,Near Mint Foil,1,5.58",
].join("\n");

assert.equal(
  isInStoreQuantityExportHeaders(binderCsv.split("\n")[0]!.split(",")),
  true,
);

const parsed = parseTcgplayerInventoryExportCsv(binderCsv);
assert.equal(parsed.rows.length, 2);
assert.equal(parsed.rows[0]!.quantityInStore, 2);
assert.equal(parsed.rows[0]!.quantityOnline, 0);
assert.equal(parsed.rows[0]!.storePrice, 2.57);
assert.equal(parsed.rows[0]!.tcgMarketPrice, 2.57);
assert.match(parsed.rows[0]!.productLine, /magic/i);

const kioskCsv = [
  "TCGplayer Id,Product Line,Product Name,Condition,Add to Quantity,My Store Price",
  "111,Magic: The Gathering,Sol Ring,Near Mint,3,1.00",
].join("\n");
assert.equal(isInStoreQuantityExportHeaders(kioskCsv.split("\n")[0]!.split(",")), false);
const kiosk = parseTcgplayerInventoryExportCsv(kioskCsv);
assert.equal(kiosk.rows[0]!.quantityInStore, undefined);
assert.equal(kiosk.rows[0]!.totalQuantity, 3);

const combined = combineInventoryListsV1({
  tcgplayerFiles: [
    { name: "Red.csv", text: binderCsv },
    {
      name: "Red2.csv",
      text: ["TCGplayer Id,Condition,Add to Quantity,TCG Marketplace Price", "8006585,Near Mint Foil,1,2.57"].join("\n"),
    },
  ],
  storeFiles: [],
  catalog: null,
  linkBaseUrl: "https://example.com",
  storeSlug: "the-game-lodge",
});
assert.equal(combined.rows.length, 2);
const foil = combined.rows.find((r) => r.tcgplayerProductId === "8006585")!;
assert.equal(foil.inStore, 3, "same listing across two binder files should sum in-store");
assert.equal(foil.online, 0);

console.log("in-store-quantity-export.selftest: ok");
