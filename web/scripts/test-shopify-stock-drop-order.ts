/**
 * A Shopify sale seen twice: once as a stock drop, once as its order. It must be
 * one sale, and one copy off the shelf, whichever arrives first. Runs the real
 * sync and order paths against the dev store in a scratch folder, never Firestore.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

for (const name of ["FIREBASE_SERVICE_ACCOUNT_KEY", "GOOGLE_APPLICATION_CREDENTIALS", "REQUIRE_FIRESTORE", "K_SERVICE"]) {
  delete process.env[name];
}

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

const STORE = "test-store-stock-drop";

async function pure() {
  const { findStockDropForOrder, claimStockDropForOrder } = await import("../src/lib/inventory/sale-records");
  const now = Date.parse("2026-11-17T18:00:00.000Z");
  const rec = (id: string, minutesAgo: number, extra: Record<string, unknown> = {}) =>
    ({
      id,
      storeId: STORE,
      inventoryItemId: "row-1",
      at: new Date(now - minutesAgo * 60_000).toISOString(),
      shopDay: "2026-11-17",
      quantity: 1,
      unitPrice: 7.5,
      channel: "shopify",
      origin: "shopify_quantity",
      inferred: true,
      name: "Germination Practicum",
      recordedAt: "2026-11-17T18:00:00.000Z",
      ...extra,
    }) as never;
  const order = { inventoryItemId: "row-1", quantity: 1, atMs: now };

  console.log("matching an order to a stock drop");
  assert(findStockDropForOrder([rec("a", 15)], order)?.id === "a", "a drop 15 minutes before the order is that order's sale");
  assert(findStockDropForOrder([rec("a", 120), rec("b", 15)], order)?.id === "b", "the closest drop in time wins");
  assert(findStockDropForOrder([rec("a", 25 * 60)], order) === null, "a drop more than a day away is a different sale");
  assert(findStockDropForOrder([rec("a", 15, { quantity: 2 })], order) === null, "an order for 1 doesn't swallow a drop of 2");
  assert(findStockDropForOrder([rec("a", 15, { shopifyOrderId: "x", origin: "shopify_order", inferred: false })], order) === null, "a drop already claimed by an order isn't claimed again");
  assert(findStockDropForOrder([rec("a", 15, { origin: "ticket", inferred: false })], order) === null, "a register sale is never taken for a Shopify drop");
  assert(findStockDropForOrder([rec("a", 15, { inventoryItemId: "row-2" })], order) === null, "another row's drop doesn't count");
  assert(findStockDropForOrder([rec("a", 15, { at: "garbage" })], order) === null, "an unreadable time doesn't match");

  const claimed = claimStockDropForOrder(rec("a", 15), { shopifyOrderId: "9001", shopifyLineItemId: "55", unitPrice: 7.08 }) as unknown as Record<string, unknown>;
  assert(claimed.id === "a" && claimed.origin === "shopify_order" && claimed.inferred === false, "claimed: same record, now an order");
  assert(claimed.shopifyOrderId === "9001" && claimed.shopifyLineItemId === "55" && claimed.unitPrice === 7.08, "with the order's ids and real price");
  assert((claimStockDropForOrder(rec("a", 15), { shopifyOrderId: "9001", unitPrice: 0 }) as unknown as { unitPrice: number }).unitPrice === 7.5, "a $0 order price keeps the listed price");

  console.log("finding pairs already stored twice");
  const { findDuplicateStockDrops, saleLogWithoutDrop } = await import("../src/lib/inventory/duplicate-stock-drops");
  const orderRec = (id: string, minutesAgo: number, extra: Record<string, unknown> = {}) =>
    rec(id, minutesAgo, { origin: "shopify_order", inferred: false, shopifyOrderId: `o-${id}`, unitPrice: 7.08, ...extra });
  const pairs = findDuplicateStockDrops([rec("d1", 30), orderRec("o1", 15)]);
  assert(pairs.length === 1 && pairs[0]!.drop.id === "d1" && pairs[0]!.order.id === "o1", "a drop then its order is one pair; the drop is the half to remove");
  assert(findDuplicateStockDrops([orderRec("o1", 30), rec("d1", 15)]).length === 0, "a drop 15 minutes after the order isn't its duplicate (the sync saw no change then)");
  const raced = findDuplicateStockDrops([orderRec("o1", 10), rec("d1", 10 - 0.2 / 60)]);
  assert(raced.length === 1 && raced[0]!.drop.id === "d1", "a drop a moment after its order (the two webhooks raced) is a pair");
  assert(findDuplicateStockDrops([rec("d1", 30), orderRec("o1", 20), orderRec("o2", 10)]).length === 1, "one drop pairs with one order, never two");
  assert(findDuplicateStockDrops([rec("d1", 40), rec("d2", 25), orderRec("o1", 20), orderRec("o2", 10)]).length === 2, "two drops and two orders: two pairs");
  assert(findDuplicateStockDrops([rec("d1", 26 * 60), orderRec("o1", 10)]).length === 0, "more than a day apart: two real sales");
  assert(findDuplicateStockDrops([rec("d1", 30, { quantity: 2 }), orderRec("o1", 10)]).length === 0, "different quantities: two real sales");
  assert(findDuplicateStockDrops([rec("d1", 30), orderRec("o1", 10, { inventoryItemId: "row-2" })]).length === 0, "different rows: two real sales");
  assert(findDuplicateStockDrops([rec("d1", 30), orderRec("o1", 10, { shopifyOrderId: "inventory_level:5" })]).length === 0, "a stock-level 'order' isn't a real order");
  assert(findDuplicateStockDrops([rec("d1", 30, { storeId: "other" }), orderRec("o1", 10)]).length === 0, "different stores never pair");

  const drop = rec("d1", 30) as unknown as { at: string; quantity: number };
  const orderAt = { at: "2026-11-17T17:45:00.000Z", quantity: 1 };
  const log = [
    { at: drop.at, quantity: 1, unitPrice: 7.5, channel: "shopify" },
    { at: orderAt.at, quantity: 1, unitPrice: 7.08, channel: "shopify" },
  ] as never;
  const trimmed = saleLogWithoutDrop(log, drop, orderAt);
  assert(trimmed?.length === 1 && trimmed[0]!.unitPrice === 7.08, "the sale log loses the drop's entry and keeps the order's");
  assert(saleLogWithoutDrop(log, { at: "2020-01-01T00:00:00.000Z", quantity: 1 }, orderAt) === null, "no drop entry: nothing to change");
  const onlyDrop = [{ at: drop.at, quantity: 1, unitPrice: 7.5, channel: "shopify" }] as never;
  assert(saleLogWithoutDrop(onlyDrop, drop, orderAt) === null, "a log that holds the sale once (raced saves) is left alone");
}

async function flows() {
  const { getAdminFirestore } = await import("../src/lib/firebase/admin");
  if (getAdminFirestore()) {
    console.error("Firestore is configured; this test only runs against memory.");
    process.exit(1);
  }
  const { dataStore } = await import("../src/lib/storage/data-store");
  const { claimStockDropSale, processShopifyInventoryLevelUpdate, processShopifyOrderPaid } = await import("../src/lib/shopify/sold-detection");
  const { createSaleRecordStore } = await import("../src/lib/inventory/sale-records");
  const { inventoryEffectiveQuantity } = await import("../src/lib/inventory/status");
  const sales = createSaleRecordStore();
  const now = new Date().toISOString();

  const row = async (n: number, quantity: number, split?: { quantityInStore: number; quantityOnline: number }) => {
    const item = {
      ...split,
      id: `row-${n}`,
      storeId: STORE,
      source: "manual",
      displayName: `Test Card ${n}`,
      status: "listed",
      quantity,
      quantityOnHand: quantity,
      quantityAvailable: quantity,
      listPrice: 7.5,
      marketPrice: 7,
      shopifyListing: { inventoryItemId: `${1000 + n}`, variantId: `${2000 + n}`, exportPrice: 7.5, syncedQuantity: quantity },
      createdAt: now,
      updatedAt: now,
    };
    await dataStore.saveInventoryItem(item as never);
    return item.id;
  };
  const drop = (n: number, available: number) =>
    processShopifyInventoryLevelUpdate({ storeId: STORE, payload: { inventory_item_id: 1000 + n, available } as never });
  const order = (n: number, orderId: number, quantity = 1, price = "7.08", source = "web") =>
    processShopifyOrderPaid({ storeId: STORE, order: { id: orderId, source_name: source, line_items: [{ id: orderId * 10, variant_id: 2000 + n, price, quantity }] } });
  const stock = async (id: string) => inventoryEffectiveQuantity((await dataStore.getInventoryItem(id))!);
  const records = (id: string) => sales.listForItem(STORE, id);

  console.log("stock drop first, then the order (the double count)");
  const a = await row(1, 3);
  await drop(1, 2);
  assert((await records(a)).length === 1 && (await stock(a)) === 2, "the drop records one sale and leaves 2");
  await order(1, 9001);
  const afterOrder = await records(a);
  assert(afterOrder.length === 1, "the order makes it no second sale");
  assert(afterOrder[0]!.origin === "shopify_order" && afterOrder[0]!.shopifyOrderId === "9001" && !afterOrder[0]!.inferred, "the one sale now carries the order number");
  assert(afterOrder[0]!.unitPrice === 7.08, "and the price the customer paid");
  assert((await stock(a)) === 2, "and no second copy comes off the shelf");
  await order(1, 9001);
  assert((await records(a)).length === 1 && (await stock(a)) === 2, "the same order webhook again changes nothing");

  console.log("a stock drop sells the last copy before the order handler saves");
  const raced = await row(16, 1, { quantityInStore: 1, quantityOnline: 0 });
  const stale = await dataStore.getInventoryItem(raced);
  await drop(16, 0);
  await claimStockDropSale({
    storeId: STORE,
    item: stale!,
    quantity: 1,
    soldPrice: 16,
    orderId: "9016",
    lineItemId: "16",
    side: "in_store",
  });
  const racedRow = (await dataStore.getInventoryItem(raced))!;
  assert(inventoryEffectiveQuantity(racedRow) === 0 && racedRow.status === "sold", "claiming the drop does not put the sold copy back");
  assert(racedRow.soldOrderId === "9016", "the sold row still records the order");

  console.log("order first, then the stock drop");
  const b = await row(2, 3);
  await order(2, 9002);
  assert((await records(b)).length === 1 && (await stock(b)) === 2, "the order records one sale and leaves 2");
  await drop(2, 2);
  assert((await records(b)).length === 1 && (await stock(b)) === 2, "Shopify's count arriving after it adds nothing");

  console.log("a stock drop that sells the row out");
  const c = await row(3, 1);
  await drop(3, 0);
  assert((await records(c)).length === 1, "the drop records the sale");
  await order(3, 9003);
  const soldRecords = await records(c);
  assert(soldRecords.length === 1 && soldRecords[0]!.shopifyOrderId === "9003", "the order takes it over, no second sale");
  assert((await dataStore.getInventoryItem(c))!.soldOrderId === "9003", "the sold row now names its order");

  console.log("order and stock drop handled at the same moment");
  const r = await row(6, 3);
  // The order's record is saved, but its stock change was lost to the drop's save, as when both run at once.
  const raceAt = new Date(Date.now() - 200).toISOString();
  await sales.put({
    id: `${STORE}__${r}__${raceAt}`,
    storeId: STORE,
    inventoryItemId: r,
    at: raceAt,
    shopDay: raceAt.slice(0, 10),
    quantity: 1,
    unitPrice: 31.94,
    channel: "shopify",
    origin: "shopify_order",
    inferred: false,
    name: "Test Card 6",
    shopifyOrderId: "9006",
    recordedAt: raceAt,
  });
  await drop(6, 2);
  const racedRecords = await records(r);
  assert(racedRecords.length === 1 && racedRecords[0]!.shopifyOrderId === "9006", "the drop sees the order already counted it and keeps no record of its own");
  assert((await stock(r)) === 2, "the stock still follows Shopify's count");

  console.log("real separate sales stay separate");
  const d = await row(4, 5);
  await drop(4, 4);
  await order(4, 9004, 2);
  assert((await records(d)).length === 2, "an order for 2 after a drop of 1 is its own sale");
  const e = await row(5, 5);
  await sales.put({
    id: `${STORE}__${e}__old`,
    storeId: STORE,
    inventoryItemId: e,
    at: new Date(Date.now() - 3 * 24 * 60 * 60_000).toISOString(),
    shopDay: "2026-11-14",
    quantity: 1,
    unitPrice: 7.5,
    channel: "shopify",
    origin: "shopify_quantity",
    inferred: true,
    name: "Test Card 5",
    recordedAt: now,
  });
  await order(5, 9005);
  assert((await records(e)).length === 2 && (await stock(e)) === 4, "a drop 3 days ago isn't today's order: two sales, one copy off");

  console.log("a row split between in store and online");
  const { inventoryChannelSplit } = await import("../src/lib/inventory/status");
  const split = async (id: string) => inventoryChannelSplit((await dataStore.getInventoryItem(id))!);
  const savedSplit = async (id: string) => {
    const item = (await dataStore.getInventoryItem(id))!;
    return { inStore: item.quantityInStore, online: item.quantityOnline };
  };
  const f = await row(7, 3, { quantityInStore: 3, quantityOnline: 0 });
  await order(7, 9007);
  assert(JSON.stringify(await savedSplit(f)) === JSON.stringify({ inStore: 2, online: 0 }), "an order takes the copy off the in-store count too (3 in store becomes 2)");
  await drop(7, 1);
  assert(JSON.stringify(await savedSplit(f)) === JSON.stringify({ inStore: 1, online: 0 }), "so does a stock drop (2 becomes 1)");
  await drop(7, 4);
  assert((await stock(f)) === 4 && JSON.stringify(await savedSplit(f)) === JSON.stringify({ inStore: 1, online: 0 }), "a restock leaves the split for the shop to set");
  const g = await row(8, 3, { quantityInStore: 1, quantityOnline: 2 });
  await order(8, 9008);
  assert(JSON.stringify(await savedSplit(g)) === JSON.stringify({ inStore: 1, online: 1 }), "an online-shop order takes an online copy");
  const pos = await row(10, 3, { quantityInStore: 1, quantityOnline: 2 });
  await order(10, 9010, 1, "7.08", "pos");
  assert(JSON.stringify(await savedSplit(pos)) === JSON.stringify({ inStore: 0, online: 2 }), "a point-of-sale order takes the in-store copy");
  await order(10, 9011, 1, "7.08", "pos");
  assert(JSON.stringify(await savedSplit(pos)) === JSON.stringify({ inStore: 0, online: 1 }), "with none left in store, it takes an online one");
  const dropPos = await row(11, 3, { quantityInStore: 1, quantityOnline: 2 });
  await drop(11, 2);
  assert(JSON.stringify(await savedSplit(dropPos)) === JSON.stringify({ inStore: 1, online: 1 }), "a stock drop takes an online copy");
  await order(11, 9012, 1, "7.08", "pos");
  assert((await records(dropPos)).length === 1 && (await stock(dropPos)) === 2, "the point-of-sale order claims the drop, no second copy off");
  assert(JSON.stringify(await savedSplit(dropPos)) === JSON.stringify({ inStore: 0, online: 2 }), "and moves it to the in-store side");
  const dropPosNoOnline = await row(12, 2, { quantityInStore: 2, quantityOnline: 0 });
  await drop(12, 1);
  await order(12, 9013, 1, "7.08", "pos");
  assert(JSON.stringify(await savedSplit(dropPosNoOnline)) === JSON.stringify({ inStore: 1, online: 0 }), "a drop that already came off in store isn't moved again");
  const dropWeb = await row(13, 3, { quantityInStore: 1, quantityOnline: 2 });
  await drop(13, 2);
  await order(13, 9014);
  assert(JSON.stringify(await savedSplit(dropWeb)) === JSON.stringify({ inStore: 1, online: 1 }), "an online order claiming the drop leaves it on the online side");
  const { applySaleToQuantities } = await import("../src/lib/shopify/sold-detection");
  const rung = applySaleToQuantities((await dataStore.getInventoryItem(await row(14, 3, { quantityInStore: 1, quantityOnline: 2 })))!, 1, "in_store").item;
  assert(rung.quantityInStore === 0 && rung.quantityOnline === 2, "a register sale takes the in-store copy");
  const h = await row(9, 1, { quantityInStore: 3, quantityOnline: 0 });
  assert(JSON.stringify(await split(h)) === JSON.stringify({ inStore: 1, online: 0 }), "a split saved before this fix never shows more copies than are left");
  await drop(9, 0);
  assert(JSON.stringify(await split(h)) === JSON.stringify({ inStore: 0, online: 0 }), "and a sold-out row shows none");
}

async function main() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "stock-drop-test-"));
  const home = process.cwd();
  process.chdir(scratch);
  try {
    await pure();
    await flows();
  } finally {
    process.chdir(home);
    const file = path.join(scratch, ".data", "dev-store.json");
    if (fs.existsSync(file)) fs.unlinkSync(file);
    if (fs.existsSync(path.join(scratch, ".data"))) fs.rmdirSync(path.join(scratch, ".data"));
    fs.rmdirSync(scratch);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
