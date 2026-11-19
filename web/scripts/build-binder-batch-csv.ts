/**
 * Dedupes the Nov 19 binder / scan CSVs into one in-store quantity export
 * ready for Combine → Add to existing stock.
 */
import fs from "node:fs";
import path from "node:path";
import { parseTcgplayerInventoryExportCsv } from "../src/lib/tcgplayer-inventory/parse-export-csv";
import { buildTcgplayerListingKey } from "../src/lib/tcgplayer-inventory/listing-key";

const DIR = path.resolve("C:/Users/h3art/PycharmProjects/cards/tmp/inventory-binders-2026-11-19");
const FILES = [
  "11-18 Scan.csv",
  "Scan 11-18 1795039017 In-store.csv",
  "Red.csv",
  "Red Green Colorless.csv",
  "Colorless.csv",
  "Lands.csv",
  "Multi Color.csv",
];

type Agg = { id: string; condition: string; qty: number; price: number; files: string[] };
const byKey = new Map<string, Agg>();

for (const name of FILES) {
  const text = fs.readFileSync(path.join(DIR, name), "utf8");
  const { rows } = parseTcgplayerInventoryExportCsv(text);
  for (const row of rows) {
    const condition = row.condition || "Near Mint";
    const key = buildTcgplayerListingKey(row.tcgplayerProductId, condition);
    const qty = row.quantityInStore ?? row.totalQuantity;
    const prev = byKey.get(key);
    if (prev) {
      prev.qty += qty;
      if (!prev.price && row.storePrice > 0) prev.price = row.storePrice;
      prev.files.push(name);
    } else {
      byKey.set(key, {
        id: row.tcgplayerProductId,
        condition,
        qty,
        price: row.storePrice > 0 ? row.storePrice : row.tcgMarketplacePrice,
        files: [name],
      });
    }
  }
}

const lines = ["TCGplayer Id,Condition,Add to Quantity,TCG Marketplace Price"];
let units = 0;
let multiFile = 0;
for (const row of [...byKey.values()].sort((a, b) => a.id.localeCompare(b.id) || a.condition.localeCompare(b.condition))) {
  units += row.qty;
  if (row.files.length > 1) multiFile += 1;
  const price = row.price > 0 ? row.price.toFixed(2) : "";
  lines.push(`${row.id},${csv(row.condition)},${row.qty},${price}`);
}

function csv(s: string) {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const out = path.join(DIR, "binder-batch-deduped-2026-11-19.csv");
fs.writeFileSync(out, lines.join("\n"), "utf8");
console.log({
  out,
  listings: byKey.size,
  units,
  listingsInMultipleSourceFiles: multiFile,
});
