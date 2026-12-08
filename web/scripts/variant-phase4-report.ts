/**
 * Read-only phase 4 inventory report. Never writes Firestore.
 * Run: npx tsx scripts/variant-phase4-report.ts
 */
import { writeFileSync } from "node:fs";
import { loadEnvLocal } from "./lib/script-env";
import { classifyReplayRow, inventoryText, namedLanguage, registerChoice } from "../src/lib/collectible-variant/replay";

loadEnvLocal();

const SPECIALTY = /\b(surge foil|galaxy foil|etched foil|foil etched|chocobo track|textured foil|confetti foil|ripple foil|raised foil|halo foil)\b/i;

async function main() {
  const { dataStore } = await import("../src/lib/storage/data-store");
  const { DEFAULT_STORE_ID } = await import("../src/lib/firebase/collections");
  const rows = await dataStore.getInventory(DEFAULT_STORE_ID);
  const byKey = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.cardLinkKey ?? "";
    if (!key) continue;
    const list = byKey.get(key) ?? [];
    list.push(row);
    byKey.set(key, list);
  }
  const duplicateKeys = [...byKey.entries()].filter(([, list]) => list.length > 1);
  const duplicates = duplicateKeys.map(([key, list]) => {
    const stores = [...new Set(list.map((row) => row.storeId))];
    const names = [...new Set(list.map((row) => row.productName ?? row.displayName))];
    const products = [...new Set(list.map((row) => row.tcgplayerProductId ?? ""))];
    let kind = "unresolved_conflict";
    if (stores.length > 1) kind = "store_separation";
    else if (names.length === 1 && products.length === 1) kind = "duplicate_record";
    else if (names.length > 1 || products.length > 1) kind = "different_variants_sharing_barcode";
    return {
      key,
      kind,
      stores,
      registerReturns: registerChoice(list.map((row) => ({ id: row.id, quantity: row.quantity ?? row.quantityOnHand ?? 0 })))?.id ?? null,
      rows: list.map((row) => ({
        id: row.id,
        storeId: row.storeId,
        name: row.productName ?? row.displayName,
        number: row.cardNumber ?? "",
        condition: row.tcgplayerCondition ?? row.condition ?? "",
        quantity: row.quantity ?? row.quantityOnHand ?? 0,
        productId: row.tcgplayerProductId ?? "",
        shopifyProductId: row.shopifyListing?.productId ?? "",
        orderId: row.orderId ?? "",
        purchasePrice: row.purchasePrice ?? null,
        purchaseType: row.purchaseType ?? "",
      })),
    };
  });
  const specialty = rows.filter((row) => SPECIALTY.test(inventoryText(row)) && row.cardLinkKey?.endsWith("-f")).map((row) => {
    const shares = (byKey.get(row.cardLinkKey ?? "") ?? []).length > 1;
    return {
      id: row.id,
      key: row.cardLinkKey,
      name: row.productName ?? row.displayName,
      condition: row.tcgplayerCondition ?? "",
      productId: row.tcgplayerProductId ?? "",
      quantity: row.quantity ?? row.quantityOnHand ?? 0,
      shopifyProductId: row.shopifyListing?.productId ?? "",
      sharesBarcode: shares,
      recommendation: shares ? "review_lookup_ambiguity" : "preserve_label_metadata_only",
    };
  });
  const missingNumbers = rows.filter((row) => !row.cardNumber?.trim()).map((row) => ({
    id: row.id,
    name: row.productName ?? row.displayName,
    productId: row.tcgplayerProductId ?? "",
    setName: row.setName ?? "",
    key: row.cardLinkKey ?? "",
  }));
  const languageNamed = rows.filter((row) => namedLanguage(inventoryText(row))).length;
  const orderRows = rows.filter((row) => row.orderId);
  const orders = [];
  for (const row of orderRows) {
    const card = row.cardId ? await dataStore.getCard(row.cardId) : null;
    orders.push({
      inventoryId: row.id,
      orderId: row.orderId,
      cardId: row.cardId ?? "",
      inventoryName: row.productName ?? row.displayName,
      orderName: card ? (card.detectedName ?? card.playerName ?? "") : "",
      orderFinish: card?.finish ?? "",
      orderNumber: card?.cardNumber ?? "",
      purchasePrice: row.purchasePrice ?? null,
      purchaseType: row.purchaseType ?? "",
      quantity: row.quantity ?? row.quantityOnHand ?? 0,
      barcode: row.cardLinkKey ?? "",
      shopifyProductId: row.shopifyListing?.productId ?? "",
      nameAgrees: !card || !card.detectedName || (row.productName ?? row.displayName).toLowerCase().includes(card.detectedName.toLowerCase()) || card.detectedName.toLowerCase().includes((row.productName ?? row.displayName).toLowerCase()),
    });
  }
  const counts = { ordinary: 0, legacy_barcode_unique: 0, duplicate_barcode: 0, missing_collector_number: 0, language_unconfirmed: 0, order_linked: 0 };
  for (const row of rows) {
    const duplicate = (byKey.get(row.cardLinkKey ?? "") ?? []).length > 1;
    for (const kind of classifyReplayRow(row, duplicate)) counts[kind] += 1;
  }
  const report = {
    readAt: new Date().toISOString(),
    wroteFirestore: false,
    inventoryRows: rows.length,
    counts,
    languageNamed,
    languageUnconfirmed: rows.length - languageNamed,
    duplicateBarcodeGroups: duplicates.length,
    duplicates,
    specialtyLegacyBarcodes: specialty.length,
    specialty,
    missingCollectorNumbers: missingNumbers,
    orderLinked: orders,
    pricing: {
      customerPath: "Scryfall finish price, then the variant guard blocks a specialty finish with no exact price.",
      shopPath: "JustTCG exact printing name. Surge is not priced from Normal or from a different foil.",
      automaticOfferFromReferencePrice: false,
    },
  };
  writeFileSync("scripts/fixtures/variant-phase4-report.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    rows: report.inventoryRows,
    counts: report.counts,
    duplicateGroups: duplicates.length,
    specialty: specialty.length,
    specialtyShared: specialty.filter((row) => row.sharesBarcode).length,
    missingNumbers: missingNumbers.length,
    orders: orders.length,
    orderNameDisagreements: orders.filter((row) => row.nameAgrees === false).length,
  }, null, 2));
}

void main();
