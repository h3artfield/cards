import assert from "node:assert/strict";
import { combinedCsvV1 } from "../src/lib/inventory/combined-list";
import {
  intakeChannels,
  intakePhysicalCopies,
  intakePublishBlock,
  intakePublishIsStuck,
  intakeRowToCombined,
  rowsFromIntakeCsv,
  unmatchedIntakeRows,
  type IntakeJob,
  type IntakeRow,
} from "../src/lib/inventory/intake-jobs";
import { parseTcgplayerInventoryExportCsv } from "../src/lib/tcgplayer-inventory/parse-export-csv";

const csv = [
  "Product Line,Product Name,Condition,Number,Set,Rarity,Quantity,Saved Price,Location,In Store,Online,TCGplayer Id",
  "Magic,Sol Ring,Near Mint,1,Commander Masters,Rare,2,3.50,A1,2,2,123",
  "Magic,Cancel,Near Mint,2,Foundations,Common,4,0.25,B2,0,4,456",
  "Magic,Binder Card,Near Mint,3,Innistrad,Uncommon,1,1.00,Binder,1,0,789",
].join("\n");

const rows = rowsFromIntakeCsv(csv);
assert.equal(rows.length, 3);
assert.equal(intakePhysicalCopies(rows[0]!), 2, "a card counted in both columns is one pile of copies");
assert.equal(intakePhysicalCopies(rows[1]!), 4, "online-only copies still get a count");
assert.equal(rows[0]!.storePrice, 3.5);
assert.equal(rows[0]!.location, "A1");
assert.equal(rows[0]!.tcgplayerId, "123");
assert.deepEqual(intakeChannels(rows), { shelfAndOnline: 1, onlineOnly: 1, inStoreOnly: 1 });

const combined = intakeRowToCombined(rows[0]!);
assert.equal(combined.tcgplayerProductId, "123");
assert.equal(combined.storePrice, 3.5);
assert.equal(combined.inStore, 2);
assert.equal(combined.online, 2);
assert.equal(combined.cardLinkKey, "123-nm");

const roundTrip = parseTcgplayerInventoryExportCsv(
  combinedCsvV1(rows.map(intakeRowToCombined), "https://kiosk.thegamelodge.store", "the-game-lodge"),
);
assert.equal(roundTrip.rows[0]!.quantityOnHand, 2, "shared shelf and online copies stay one pile");
assert.equal(roundTrip.rows[0]!.quantityInStore, 2);
assert.equal(roundTrip.rows[0]!.quantityOnline, 2);
assert.equal(roundTrip.rows[1]!.quantityOnHand, 4, "online-only copies stay online");
assert.equal(roundTrip.rows[2]!.quantityOnHand, 1);

const blank: IntakeRow = { ...rows[1]!, tcgplayerId: "" };
assert.match(intakePublishBlock([blank]) ?? "", /printing/);
assert.equal(intakePublishBlock([{ ...rows[1]!, inStore: 0, online: 0 }]), "This batch has no copies to add.");
assert.equal(intakePublishBlock(rows), null);

const held = unmatchedIntakeRows([{ productName: "Unknown Card", inStore: 1, location: "C3" }], rows.length);
assert.equal(held[0]!.tcgplayerId, "");
assert.equal(held[0]!.order, rows.length);
assert.match(intakePublishBlock(held) ?? "", /Unknown Card/);

const job = { status: "publishing", publishingStartedAt: new Date(Date.now() - 11 * 60 * 1000).toISOString() } as IntakeJob;
assert.equal(intakePublishIsStuck(job), true);
assert.equal(intakePublishIsStuck({ ...job, publishingStartedAt: new Date().toISOString() }), false);

console.log("intake jobs: ok");
