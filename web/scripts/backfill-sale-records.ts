/**
 * Copies every sale still held in inventory rows' `saleLog` (and, for rows
 * sold before the log existed, `soldAt` / `soldPrice`) into the `sales`
 * collection. Safe to run again: a record that exists is left as it is, so a
 * sale written live keeps its ticket or order links.
 *
 *   npx tsx scripts/backfill-sale-records.ts --store <storeId>            (dry run: counts only)
 *   npx tsx scripts/backfill-sale-records.ts --store <storeId> --write
 *
 * The card details on a copied record are the row as it is now, which is the
 * best that is left; a live record holds the row as it was when it sold.
 */
import { loadEnvLocal } from "./lib/script-env";
loadEnvLocal();
import { buildSaleRecord, createSaleRecordStore, type SaleRecord } from "../src/lib/inventory/sale-records";
import { dataStore } from "../src/lib/storage/data-store";
import type { InventoryItem } from "../src/lib/types";

export function saleRecordsFromRow(item: InventoryItem, recordedAt: string): SaleRecord[] {
  const records: SaleRecord[] = [];
  if (item.saleLog?.length) {
    for (const entry of item.saleLog) {
      const record = buildSaleRecord(item, entry, { origin: "sale_log" }, recordedAt);
      if (record) records.push(record);
    }
    return records;
  }
  if (item.soldAt) {
    const record = buildSaleRecord(
      item,
      { at: item.soldAt, quantity: 1, unitPrice: item.soldPrice ?? 0, channel: item.soldChannel ?? "other" },
      { origin: "sale_log" },
      recordedAt,
    );
    if (record) records.push(record);
  }
  return records;
}

async function main() {
  const storeFlag = process.argv.indexOf("--store");
  const storeId = storeFlag >= 0 ? process.argv[storeFlag + 1] : undefined;
  if (!storeId) throw new Error("--store <storeId> is required");
  const write = process.argv.includes("--write");
  const recordedAt = new Date().toISOString();
  const rows = await dataStore.getInventory(storeId);
  const records = rows.flatMap((row) => saleRecordsFromRow(row, recordedAt));
  let written = 0;
  let existed = 0;
  if (write) {
    const store = createSaleRecordStore();
    for (const record of records) {
      if (await store.putIfMissing(record)) written += 1;
      else existed += 1;
    }
  }
  const units = records.reduce((sum, r) => sum + r.quantity, 0);
  console.log(JSON.stringify({ storeId, rows: rows.length, records: records.length, units, write, written, existed }));
}

if (process.argv[1]?.includes("backfill-sale-records")) {
  main().then(
    () => process.exit(0),
    (err) => {
      console.error(String((err as Error)?.message ?? err));
      process.exit(1);
    },
  );
}
