/**
 * Read-only: how many inventory rows can ring up when a QR sticker is scanned.
 * Run: npx tsx --env-file=.env.local scripts/audit-shopify-qr-register.ts
 */
import { cardLinkBaseUrlV1 } from "../src/lib/inventory/card-link-base";
import { cardLinkUrlV1 } from "../src/lib/inventory/card-link-key";
import { inventoryEffectiveQuantity, isCatalogImportItem, isInventoryAvailable } from "../src/lib/inventory/status";
import { dataStore } from "../src/lib/storage/data-store";
import { hasShopifyListing } from "../src/lib/shopify/inventory-listing";
import { resolveShopifyAccessTokenForStore } from "../src/lib/shopify/resolve-access-token";
import { syncShopifyBarcodes } from "../src/lib/shopify/sync-barcodes";
import {
  findPointOfSalePublicationId,
  syncShopifyPointOfSale,
} from "../src/lib/shopify/sync-point-of-sale";
import { shelfCustomerName } from "../src/lib/inventory/shelf-row-edit";

const STORE_ID = process.env.STORE_ID?.trim() || "the-game-lodge";

async function main() {
  const settings = await dataStore.getSettings(STORE_ID);
  const store = await dataStore.getStore(STORE_ID);
  const integration = settings.shopifyIntegration;
  if (!integration?.enabled || !integration.shopDomain) {
    throw new Error("Shopify is not connected");
  }
  const { accessToken } = await resolveShopifyAccessTokenForStore(STORE_ID, settings);
  const domain = integration.shopDomain;
  const slug = store?.storeSlug || STORE_ID;
  const base = cardLinkBaseUrlV1();

  const inventory = await dataStore.getInventory(STORE_ID);
  const shelf = inventory.filter((i) => isCatalogImportItem(i) && isInventoryAvailable(i) && inventoryEffectiveQuantity(i) > 0);
  const withKey = shelf.filter((i) => Boolean(i.cardLinkKey));
  const listed = shelf.filter(hasShopifyListing);
  const listedWithKey = listed.filter((i) => Boolean(i.cardLinkKey));
  const printedish = withKey; // any row that can get a QR (same as labels route)
  const notListedWithKey = withKey.filter((i) => !hasShopifyListing(i));

  console.log("=== QR ↔ register audit ===");
  console.log(`Store: ${STORE_ID} / ${domain}`);
  console.log(`Card link base (must match printed stickers): ${base}`);
  console.log(`Example barcode POS expects: ${cardLinkUrlV1(base, slug, withKey[0]?.cardLinkKey || "593337-nm")}`);
  console.log("");
  console.log(`On shelf (in stock): ${shelf.length}`);
  console.log(`  with QR key (can print sticker): ${withKey.length}`);
  console.log(`  listed on Shopify: ${listed.length}`);
  console.log(`  listed + QR key: ${listedWithKey.length}`);
  console.log(`  QR key but NOT listed (sticker won't ring up until listed): ${notListedWithKey.length}`);

  // Barcode preview (all listed, chunked)
  let barcode = {
    listed: 0,
    checked: 0,
    needsUpdate: 0,
    alreadyCorrect: 0,
    noCardLink: 0,
    failed: 0,
  };
  let cursor: number | null = 0;
  const barcodeSamples: Array<{ name: string; from: string; to: string }> = [];
  for (let i = 0; cursor != null && i < 200; i += 1) {
    const summary = await syncShopifyBarcodes({
      items: inventory,
      shopDomain: domain,
      accessToken,
      storeSlug: slug,
      apply: false,
      cursor,
      limit: 100,
      deadlineMs: Date.now() + 55_000,
    });
    barcode.listed = summary.listed;
    barcode.checked += summary.checked;
    barcode.needsUpdate += summary.needsUpdate;
    barcode.alreadyCorrect += summary.alreadyCorrect;
    barcode.noCardLink += summary.noCardLink;
    barcode.failed += summary.failed;
    for (const o of summary.outcomes) {
      if (!o.error && o.from !== undefined && o.to && barcodeSamples.length < 5) {
        barcodeSamples.push({ name: o.displayName, from: o.from || "(blank)", to: o.to });
      }
    }
    if (summary.nextCursor != null && summary.nextCursor <= cursor) break;
    cursor = summary.nextCursor;
  }

  console.log("");
  console.log("=== Shopify barcodes (listed products only) ===");
  console.log(`Listed with variant: ${barcode.listed}`);
  console.log(`Checked: ${barcode.checked}`);
  console.log(`Already match QR link: ${barcode.alreadyCorrect}`);
  console.log(`Need barcode update: ${barcode.needsUpdate}`);
  console.log(`No card link on row: ${barcode.noCardLink}`);
  console.log(`Failed to read: ${barcode.failed}`);
  for (const s of barcodeSamples) {
    console.log(`  sample need: ${s.name}`);
    console.log(`    from: ${s.from}`);
    console.log(`    to:   ${s.to}`);
  }

  // POS preview
  const publicationId = await findPointOfSalePublicationId(domain, accessToken);
  console.log("");
  console.log("=== Point of Sale channel ===");
  if (!publicationId) {
    console.log("Point of Sale publication not found — register can't sell listings.");
  } else {
    console.log(`POS publication: ${publicationId}`);
    let pos = {
      listed: 0,
      checked: 0,
      needsUpdate: 0,
      alreadyCorrect: 0,
      missingFromPos: 0,
      inStockDraft: 0,
      failed: 0,
    };
    cursor = 0;
    for (let i = 0; cursor != null && i < 200; i += 1) {
      const summary = await syncShopifyPointOfSale({
        items: inventory,
        shopDomain: domain,
        accessToken,
        publicationId,
        activateInStock: integration.defaultProductStatus === "ACTIVE",
        apply: false,
        cursor,
        limit: 100,
        deadlineMs: Date.now() + 55_000,
      });
      pos.listed = summary.listed;
      pos.checked += summary.checked;
      pos.needsUpdate += summary.needsUpdate;
      pos.alreadyCorrect += summary.alreadyCorrect;
      pos.missingFromPos += summary.missingFromPos;
      pos.inStockDraft += summary.inStockDraft;
      pos.failed += summary.failed;
      if (summary.nextCursor != null && summary.nextCursor <= cursor) break;
      cursor = summary.nextCursor;
    }
    console.log(`Listed products: ${pos.listed}`);
    console.log(`Checked: ${pos.checked}`);
    console.log(`Already on POS (+ active if required): ${pos.alreadyCorrect}`);
    console.log(`Need POS publish / activate: ${pos.needsUpdate}`);
    console.log(`  missing from POS channel: ${pos.missingFromPos}`);
    console.log(`  in-stock Draft: ${pos.inStockDraft}`);
    console.log(`Failed: ${pos.failed}`);
  }

  console.log("");
  console.log("=== Sample: in stock with QR but not listed (first 15) ===");
  for (const item of notListedWithKey.slice(0, 15)) {
    console.log(
      `  ${shelfCustomerName(item)} · qty ${inventoryEffectiveQuantity(item)} · ${item.cardLinkKey} · ${item.setName ?? ""}`,
    );
  }
  if (notListedWithKey.length > 15) {
    console.log(`  …and ${notListedWithKey.length - 15} more`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
