import { withSaleLog } from "../src/lib/inventory/sale-log";
import {
  buildSaleRecord,
  createMemorySaleRecordStore,
  recordSale,
  saleRecordId,
  type SaleRecordStore,
} from "../src/lib/inventory/sale-records";
import type { InventoryItem } from "../src/lib/types";
import { saleRecordsFromRow } from "./backfill-sale-records";

let passed = 0;
let failed = 0;

function assert(cond: boolean, msg: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ ${msg}`);
  }
}

const ITEM: InventoryItem = {
  id: "inv-1",
  storeId: "store-a",
  source: "tcgplayer_import",
  displayName: "Sol Ring",
  setName: "Commander Masters",
  productLine: "Magic",
  rarity: "Uncommon",
  tcgplayerCondition: "Near Mint Foil",
  shelfLocation: "1-2",
  acquiredAt: "2026-11-01T12:00:00.000Z",
  quantity: 3,
  addedBy: "staff-9",
  staffNote: "do not show",
} as InventoryItem;

const AT = "2026-11-16T18:30:00.000Z";

async function main() {
  console.log("building a record");
  const sale = { at: AT, quantity: 2, unitPrice: 4.5, channel: "in_store" as const };
  const record = buildSaleRecord(ITEM, sale, { origin: "ticket", ticketId: "t-1", customerId: "c-7" }, AT)!;
  assert(record.id === saleRecordId("store-a", "inv-1", AT) && record.id === `store-a__inv-1__${AT}`, "the id is store, row and moment");
  assert(record.shopDay === "2026-11-16" && record.quantity === 2 && record.unitPrice === 4.5, "day in store time, quantity and price");
  assert(record.name === "Sol Ring" && record.setName === "Commander Masters" && record.condition === "Near Mint Foil" && record.shelfLocation === "1-2", "the card as it was, with its shelf");
  assert(record.ticketId === "t-1" && record.customerId === "c-7" && record.inferred === false, "links kept; a ticket sale is not inferred");
  assert(!("addedBy" in record) && !("staffNote" in record) && !JSON.stringify(record).includes("do not show"), "no staff fields copied");
  assert(Object.values(record).every((v) => v !== undefined), "no undefined values (Firestore refuses them)");
  assert(record.finish === "foil", "the finish is kept as its own field");
  assert(buildSaleRecord({ ...ITEM, tcgplayerCondition: "Near Mint" }, sale, { origin: "ticket" }, AT)!.finish === "nonfoil", "a non-foil says so");
  assert(buildSaleRecord({ ...ITEM, tcgplayerCondition: "Lightly Played Etched Foil" }, sale, { origin: "ticket" }, AT)!.finish === "etched", "an etched foil is its own finish");
  assert(!("shopifyOrderId" in record), "absent links are left off, not written empty");
  assert(buildSaleRecord(ITEM, { ...sale, quantity: 0 }, { origin: "ticket" }) === null, "nothing sold, no record");
  assert(buildSaleRecord(ITEM, { ...sale, at: "not a date" }, { origin: "ticket" }) === null, "a bad time, no record");
  const inferred = buildSaleRecord(ITEM, { ...sale, channel: "shopify" }, { origin: "shopify_quantity" })!;
  assert(inferred.inferred === true && !("customerId" in inferred), "a quantity drop is marked inferred");
  const moved = buildSaleRecord({ ...ITEM, shelfLocation: "9-9" }, { ...sale, location: "1-2" }, { origin: "sale_log" })!;
  assert(moved.shelfLocation === "1-2", "the shelf it sold from wins over where the row is now");

  console.log("\nlive and copied records are one");
  const map = new Map();
  const store = createMemorySaleRecordStore(map);
  const saleLog = withSaleLog(ITEM, sale);
  await recordSale(ITEM, sale, { origin: "ticket", ticketId: "t-1" }, store);
  const after: InventoryItem = { ...ITEM, quantity: 1, saleLog };
  const copies = saleRecordsFromRow(after, AT);
  assert(copies.length === 1 && copies[0]!.id === record.id, "the copy from saleLog has the live record's id");
  assert((await store.putIfMissing(copies[0]!)) === false && map.get(record.id)?.ticketId === "t-1", "copying again leaves the live record and its links");
  const again = saleRecordsFromRow(after, AT);
  assert(again[0]!.id === copies[0]!.id, "running the copy twice gives the same ids");

  const old: InventoryItem = { ...ITEM, id: "inv-2", status: "sold", soldAt: "2026-10-01T10:00:00.000Z", soldPrice: 12, soldChannel: "shopify" } as InventoryItem;
  const fromSold = saleRecordsFromRow(old, AT);
  assert(fromSold.length === 1 && fromSold[0]!.quantity === 1 && fromSold[0]!.unitPrice === 12 && fromSold[0]!.channel === "shopify", "a row sold before the log existed gives one sale from soldAt");
  assert(saleRecordsFromRow({ ...ITEM, id: "inv-3" }, AT).length === 0, "a row that never sold gives none");

  console.log("\nrecording never undoes a sale");
  const broken: SaleRecordStore = {
    put: async () => {
      throw new Error("database down");
    },
    putIfMissing: async () => false,
    list: async () => [],
    listForCustomer: async () => [],
    listBetween: async () => [],
    listForItem: async () => [],
    remove: async () => {},
  };
  const warned: string[] = [];
  const realWarn = console.warn;
  console.warn = (line: string) => warned.push(line);
  let threw = false;
  try {
    await recordSale(ITEM, sale, { origin: "ticket" }, broken);
  } catch {
    threw = true;
  } finally {
    console.warn = realWarn;
  }
  assert(!threw && warned.length === 1 && warned[0]!.includes("sale_record_failed") && warned[0]!.includes("inv-1"), "a failed write is logged with the ids, not thrown");
  assert(!warned[0]!.includes("Sol Ring") && !warned[0]!.includes("c-7"), "the log line holds no card name or customer");

  console.log("\none customer's sales for a period");
  const history = createMemorySaleRecordStore();
  const day = (d: string, i: number) => ({ ...record, id: `r-${d}-${i}`, customerId: "c-9", shopDay: d, at: `${d}T12:00:${String(i % 60).padStart(2, "0")}.000Z` });
  for (let i = 0; i < 3; i++) await history.put(day("2025-03-10", i));
  for (let i = 0; i < 520; i++) await history.put(day("2026-11-01", i));
  await history.put({ ...day("2025-03-11", 0), customerId: "c-other" });
  const lastYear = await history.listForCustomer(record.storeId, "c-9", { fromDay: "2025-01-01", toDay: "2025-12-31" });
  assert(lastYear.length === 3 && lastYear.every((r) => r.shopDay === "2025-03-10"), "a past period is not crowded out by 500 later sales");
  const capped = await history.listForCustomer(record.storeId, "c-9", { fromDay: "2025-01-01" });
  assert(capped.length === 500 && capped[0]!.shopDay === "2026-11-01", "with no end day it is the newest 500");
  const otherStore = await history.listForCustomer("another-store", "c-9");
  assert(otherStore.length === 0, "another store's id sees none of them");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
