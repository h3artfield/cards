/**
 * Read-only inventory assessment. This script never writes Firestore.
 * Run: npx tsx scripts/variant-inventory-assessment.ts
 */
import { writeFileSync } from "node:fs";
import { loadEnvLocal } from "./lib/script-env";
import { cardLinkKeyV1 } from "../src/lib/inventory/card-link-key";

loadEnvLocal();

const SPECIALTY = /\b(surge foil|galaxy foil|etched foil|foil etched|chocobo track|textured foil|confetti foil|ripple foil|raised foil|halo foil)\b/i;

function textOf(row: { productName?: string; displayName?: string; tcgplayerCondition?: string; condition?: string }): string {
  return [row.productName, row.displayName, row.tcgplayerCondition, row.condition].filter(Boolean).join(" | ");
}

async function main() {
  const { dataStore } = await import("../src/lib/storage/data-store");
  const { DEFAULT_STORE_ID } = await import("../src/lib/firebase/collections");
  const rows = await dataStore.getInventory(DEFAULT_STORE_ID);
  const byKey = new Map<string, number>();
  let specialtyText = 0;
  let specialtyOnTraditionalKey = 0;
  let foilWord = 0;
  let missingNumber = 0;
  let suffixedNumber = 0;
  let orderLinked = 0;
  let shopifyLinked = 0;
  let missingLanguage = 0;
  const examples: Record<string, string[]> = {
    specialtyOnTraditionalKey: [],
    duplicateBarcode: [],
    suffixedNumber: [],
  };
  for (const row of rows) {
    const text = textOf(row);
    const key = row.cardLinkKey ?? "";
    if (key) byKey.set(key, (byKey.get(key) ?? 0) + 1);
    if (SPECIALTY.test(text)) specialtyText += 1;
    if (SPECIALTY.test(text) && key.endsWith("-f")) {
      specialtyOnTraditionalKey += 1;
      if (examples.specialtyOnTraditionalKey.length < 8) {
        examples.specialtyOnTraditionalKey.push(`${row.id} ${key} ${row.productName ?? row.displayName}`);
      }
    }
    if (/\bfoil\b/i.test(text) && !/\bnon-?foil\b/i.test(text)) foilWord += 1;
    if (!row.cardNumber?.trim()) missingNumber += 1;
    if (row.cardNumber && /[a-z]/i.test(row.cardNumber)) {
      suffixedNumber += 1;
      if (examples.suffixedNumber.length < 8) examples.suffixedNumber.push(`${row.cardNumber} ${row.displayName}`);
    }
    if (row.orderId) orderLinked += 1;
    if (row.shopifyListing?.productId) shopifyLinked += 1;
    if (!/\b(japanese|chinese|korean|german|french|italian|spanish)\b/i.test(text)) missingLanguage += 1;
    const rebuilt = row.tcgplayerProductId && row.tcgplayerCondition ? cardLinkKeyV1(row.tcgplayerProductId, row.tcgplayerCondition) : null;
    if (rebuilt && key && rebuilt !== key && examples.duplicateBarcode.length < 8) {
      examples.duplicateBarcode.push(`${row.id} stored ${key} rebuilt ${rebuilt}`);
    }
  }
  const duplicateKeys = [...byKey.entries()].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1]);
  const report = {
    readAt: new Date().toISOString(),
    project: process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "unknown",
    wroteFirestore: false,
    inventoryRows: rows.length,
    specialtyNamedInText: specialtyText,
    specialtyTextOnTraditionalFoilBarcode: specialtyOnTraditionalKey,
    foilWordPresent: foilWord,
    missingCollectorNumber: missingNumber,
    collectorNumberHasLetters: suffixedNumber,
    orderLinkedRows: orderLinked,
    shopifyLinkedRows: shopifyLinked,
    noLanguageWord: missingLanguage,
    duplicateBarcodeKeys: duplicateKeys.length,
    duplicateBarcodeExamples: duplicateKeys.slice(0, 8).map(([key, count]) => ({ key, rows: count })),
    languageNamed: rows.length - missingLanguage,
    examples,
    note: "Foil without a specialty word is not counted as a missing treatment. Language is unconfirmed when the row does not name one; English was not assumed.",
  };
  writeFileSync("scripts/fixtures/variant-inventory-assessment.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

void main();
