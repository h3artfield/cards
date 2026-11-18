/**
 * Removes Shopify sales stored twice (a stock drop and its order) before the
 * order path took over stock drops. Lists by default; changes nothing without --apply.
 *
 *   npx tsx --env-file=.env.local scripts/fix-duplicate-shopify-sales.ts [--store <id>]
 *   npx tsx --env-file=.env.local scripts/fix-duplicate-shopify-sales.ts [--store <id>] --apply --backup <file>
 *
 * For each pair the stock-drop half goes: its sale record, and its entry in the
 * row's sale log (which the Daily report reads). The order half stays. Stock is
 * not touched: Shopify's count is the stock for these rows and the next sync sets it.
 * --apply first writes every record and sale log it will change to the backup file.
 */
import fs from "node:fs";
import { getAdminFirestore } from "../src/lib/firebase/admin";
import { COLLECTIONS } from "../src/lib/firebase/collections";
import { SALES_COLLECTION, type SaleRecord } from "../src/lib/inventory/sale-records";
import { findDuplicateStockDrops, saleLogWithoutDrop } from "../src/lib/inventory/duplicate-stock-drops";
import type { InventoryItem } from "../src/lib/types";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function main() {
  const db = getAdminFirestore();
  if (!db) {
    console.error("Firestore isn't configured; nothing to look at.");
    process.exit(1);
  }
  const store = arg("--store");
  const apply = process.argv.includes("--apply");
  const backup = arg("--backup");
  if (apply && !backup) {
    console.error("--apply needs --backup <file>, written before anything changes.");
    process.exit(1);
  }

  const query = store ? db.collection(SALES_COLLECTION).where("storeId", "==", store) : db.collection(SALES_COLLECTION);
  const records = (await query.get()).docs.map((d) => d.data() as SaleRecord);
  const pairs = findDuplicateStockDrops(records);

  const rowIds = [...new Set(pairs.map((p) => p.drop.inventoryItemId))];
  const rows = new Map<string, InventoryItem>();
  for (const id of rowIds) {
    const doc = await db.collection(COLLECTIONS.inventory).doc(id).get();
    if (doc.exists) rows.set(id, doc.data() as InventoryItem);
  }

  console.log(`${records.length} sale records read${store ? ` for ${store}` : ""}; ${pairs.length} counted twice.\n`);
  let total = 0;
  for (const { drop, order } of pairs) {
    const minutes = Math.round((Date.parse(order.at) - Date.parse(drop.at)) / 60_000);
    const inLog = saleLogWithoutDrop(rows.get(drop.inventoryItemId)?.saleLog, drop, order) !== null;
    total += drop.quantity * drop.unitPrice;
    console.log(
      `${drop.name} (${drop.storeId}) x${drop.quantity}: stock drop ${when(drop.at)} $${drop.unitPrice.toFixed(2)}` +
        ` = order ${order.shopifyOrderId} ${when(order.at)} $${order.unitPrice.toFixed(2)}, ${minutes} min later` +
        `${inLog ? "; sale log holds both, drop entry goes" : "; sale log already holds it once, left alone"}`,
    );
  }
  console.log(`\nRemoving the stock-drop halves takes $${total.toFixed(2)} off the sales totals.`);

  if (!apply) {
    console.log("Listed only; nothing changed. Add --apply --backup <file> to remove them.");
    return;
  }

  fs.writeFileSync(
    backup!,
    JSON.stringify(
      {
        writtenAt: new Date().toISOString(),
        removedSaleRecords: pairs.map((p) => p.drop),
        keptOrderRecords: pairs.map((p) => p.order.id),
        saleLogsBefore: Object.fromEntries([...rows].map(([id, item]) => [id, item.saleLog ?? []])),
      },
      null,
      2,
    ),
  );
  console.log(`Backup written to ${backup}.`);

  let removed = 0;
  let logsFixed = 0;
  for (const { drop, order } of pairs) {
    const batch = db.batch();
    batch.delete(db.collection(SALES_COLLECTION).doc(drop.id));
    const item = rows.get(drop.inventoryItemId);
    const nextLog = item ? saleLogWithoutDrop(item.saleLog, drop, order) : null;
    if (item && nextLog) {
      batch.update(db.collection(COLLECTIONS.inventory).doc(item.id), { saleLog: nextLog });
      item.saleLog = nextLog;
      logsFixed++;
    }
    await batch.commit();
    removed++;
  }
  console.log(`Removed ${removed} duplicate sale records and ${logsFixed} sale-log entries.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "failed");
  process.exit(1);
});
