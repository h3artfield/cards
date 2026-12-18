import { createHash } from "node:crypto";
import type { InventoryItem } from "../types";
import {
  inventoryEffectiveQuantity,
  inventoryEffectiveStatus,
  inventoryChannelSplit,
  isCatalogImportItem,
} from "./status";
import { inferInventoryFinish } from "./inventory-finish-v1";
import { shelfCustomerName, shelfConditionLabel } from "./shelf-row-edit";
import { sellPrice } from "./sell-price";

// Always quote, including numbers. A leading apostrophe prevents a spreadsheet
// from treating product names or SKUs as formulas, even after whitespace.
function cell(value: string | number | undefined) {
  const clean = String(value ?? "")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .trim();
  const safe = /^[\s\p{Cf}]*[=+\-@＝＋－＠]/u.test(clean) ? "'" + clean : clean;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function units(value?: number) {
  if (value == null) return 0;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid count");
  return value;
}

/** One current listing per row. Stable references keep same-name printings separate
 * without exporting internal order, staff or customer identifiers. */
export function posSnapshot(
  storeId: string,
  inventory: InventoryItem[],
  pickupHolds: ReadonlyMap<string, number>,
) {
  if (!storeId) throw new Error("Select a shop");
  const lines = [
    [
      "Listing reference",
      "SKU",
      "Product name",
      "Game",
      "Set",
      "Collector number",
      "Condition",
      "Finish (inferred)",
      "TCGplayer ID",
      "Shelf",
      "Price USD",
      "Status",
      "On hand",
      "Reserved",
      "Committed",
      "Damaged",
      "Pickup holds",
      "Available",
      "Shelf allocation",
      "Online allocation",
    ]
      .map(cell)
      .join(","),
  ];
  let total = 0;
  for (const item of inventory) {
    const status = inventoryEffectiveStatus(item);
    if (item.storeId !== storeId || (status !== "on_hand" && status !== "listed")) continue;
    if (!item.id) throw new Error("Missing listing reference");
    const ref =
      "row-" +
      createHash("sha256")
        .update(JSON.stringify([storeId, item.id]))
        .digest("hex")
        .slice(0, 24);
    const reserved = units(item.quantityReserved);
    const committed = units(item.quantityCommitted);
    const damaged = units(item.quantityDamaged);
    const held = units(pickupHolds.get(item.id));
    const effective = units(inventoryEffectiveQuantity(item));
    const physical = isCatalogImportItem(item)
      ? units(item.quantityOnHand ?? item.quantity ?? item.quantityAvailable)
      : 1;
    const available = Math.max(0, Math.min(physical - reserved - committed - damaged, effective) - held);
    const split = inventoryChannelSplit(item);
    const price = sellPrice(item);
    total += available;
    lines.push(
      [
        ref,
        item.shopifyListing?.sku,
        shelfCustomerName(item),
        item.productLine || item.category,
        item.setName,
        item.cardNumber,
        shelfConditionLabel(item),
        inferInventoryFinish(item),
        item.tcgplayerProductId,
        item.shelfLocation,
        Number.isFinite(price) && price > 0 ? price.toFixed(2) : "",
        status,
        physical,
        reserved,
        committed,
        damaged,
        held,
        available,
        split?.inStore,
        split?.online,
      ]
        .map(cell)
        .join(","),
    );
  }
  return { csv: "\uFEFF" + lines.join("\r\n") + "\r\n", count: lines.length - 1, available: total };
}
