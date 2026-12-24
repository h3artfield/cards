import assert from "node:assert/strict";
import { cardLabelFromItemV1 } from "../src/lib/inventory/card-label";
import { cardLinkKeyV1, isCardLinkKeyV1, isManualCardLinkKeyV1, manualCardLinkKeyV1 } from "../src/lib/inventory/card-link-key";
import { inferInventoryFinish } from "../src/lib/inventory/inventory-finish-v1";
import {
  buildManualInventoryItem,
  findManualMergeTarget,
  ManualAddError,
  manualBuyOfferTotals,
  manualConditionLabel,
  manualConditionText,
  manualMergeNotice,
  mergeManualAdd,
  resolveManualPrinting,
} from "../src/lib/inventory/manual-add";
import { parseListingCondition } from "../src/lib/shop-assistant/query";
import type { InventoryItem } from "../src/lib/types";
import {
  inventoryEffectiveQuantity,
  isBuybackInventoryItem,
  isCatalogImportItem,
  isInventoryAvailable,
  isManualInventoryItem,
  isTcgplayerImportItem,
} from "../src/lib/inventory/status";
import {
  buildCatalogProductTitle,
  catalogExportEligibility,
} from "../src/lib/shopify/inventory-listing";
import { applyTcgplayerInventoryImport } from "../src/lib/tcgplayer-inventory/apply-import";
import type { ShopifyIntegration } from "../src/lib/shopify/types";

const INTEGRATION: ShopifyIntegration = {
  enabled: true,
  shopDomain: "test-shop.myshopify.com",
  defaultProductStatus: "ACTIVE",
  publishOnlineStore: true,
  publishShopChannel: false,
  priceStrategy: "marketPrice",
  defaultLocationId: "gid://shopify/Location/1",
  defaultTags: [],
};

function packRow(overrides: Record<string, unknown> = {}) {
  return buildManualInventoryItem({
    storeId: "store-1",
    id: "manual-1",
    displayName: "Lightning Bolt",
    setName: "Modern Horizons 2",
    cardNumber: "401",
    condition: "NM",
    quantity: 4,
    price: 3.5,
    now: "2026-09-02T00:00:00.000Z",
    ...overrides,
  });
}

/** Finish, the QR key, and copies joining a listing that is already there. */
function finishAndQr() {
  // Finish is written into the condition text the way a TCGplayer import spells it,
  // so everything that reads finish from text agrees with imported rows.
  assert.equal(manualConditionText("NM"), "Near Mint");
  assert.equal(manualConditionText("LP", "foil"), "Lightly Played Foil");
  assert.equal(manualConditionText("NM", "etched"), "Near Mint Etched Foil");
  assert.equal(manualConditionText("NM", "foil", undefined, "ja"), "Near Mint Foil - Japanese");
  assert.equal(manualConditionText("LP", "nonfoil", undefined, "it"), "Lightly Played - Italian");
  const japanese = packRow({ language: "ja", tcgplayerProductId: "630955" });
  assert.equal(japanese.tcgplayerCondition, "Near Mint - Japanese");
  assert.equal(japanese.cardLinkKey, "630955-nm-ja");
  const japaneseFoil = packRow({ language: "ja", finish: "foil", tcgplayerProductId: "575286" });
  assert.equal(japaneseFoil.cardLinkKey, "575286-nm-ja-f");
  assert.equal(packRow({ language: "en", tcgplayerProductId: "630955" }).cardLinkKey, "630955-nm");
  const plain = packRow();
  const foil = packRow({ finish: "foil" });
  const etched = packRow({ finish: "etched" });
  assert.deepEqual([plain, foil, etched].map((row) => row.tcgplayerCondition), ["Near Mint", "Near Mint Foil", "Near Mint Etched Foil"]);
  assert.deepEqual([plain, foil, etched].map((row) => inferInventoryFinish(row)), ["nonfoil", "foil", "foil_etched"]);
  assert.deepEqual([plain, foil, etched].map((row) => { const c = parseListingCondition(row.tcgplayerCondition); return [c.condition, c.finish, c.recognised]; }), [["Near Mint", "Normal", true], ["Near Mint", "Foil", true], ["Near Mint", "Foil", true]], "the assistant's stock search reads the same grade and finish");
  assert.equal(buildCatalogProductTitle(foil), "Lightning Bolt — Modern Horizons 2 #401 — Near Mint Foil", "the Shopify title says foil");
  assert.throws(() => packRow({ finish: "shiny" }), (err: unknown) => err instanceof ManualAddError && err.field === "finish");
  assert.equal(foil.condition, "NM", "the condition itself is still NM");

  // The label: F or NF, and the product line that makes it a Magic label at all.
  const label = (row: InventoryItem) => cardLabelFromItemV1(row, { url: "https://x.test/s/store/c/k" });
  assert.deepEqual([label(plain).foil, label(foil).foil, label(etched).foil], ["NF", "F", "F"]);
  assert.equal(label(foil).condition, "Near Mint", "the label's condition line does not repeat the finish");
  assert.equal(label(foil).copies, 4);
  assert.equal(packRow({ rarity: "mythic" }).rarity, "mythic");
  assert.equal(label(packRow({ rarity: "mythic" })).rarity, "MR");
  assert.equal(packRow({ category: "pokemon" }).productLine, undefined, "only Magic rows are given the Magic product line");

  // Every hand-added card has a QR key from the moment it is built.
  // With a TCGplayer id it is the key an imported copy of the same card and condition has.
  const withId = packRow({ tcgplayerProductId: "593337", finish: "foil" });
  assert.equal(withId.tcgplayerProductId, "593337");
  assert.equal(withId.cardLinkKey, "593337-nm-f");
  assert.equal(withId.cardLinkKey, cardLinkKeyV1("593337", "Near Mint Foil"));
  assert.equal(packRow({ tcgplayerProductId: "593337", condition: "LP" }).cardLinkKey, "593337-lp");
  assert.equal(packRow({ tcgplayerProductId: "700001", finish: "etched" }).cardLinkKey, "700001-nm-etched");
  assert.equal(cardLinkKeyV1("519155", "Near Mint Surge Foil"), "519155-nm-surge");
  assert.notEqual(cardLinkKeyV1("519155", "Near Mint Surge Foil"), cardLinkKeyV1("519155", "Near Mint Foil"));
  assert.throws(() => packRow({ tcgplayerProductId: "59x" }), (err: unknown) => err instanceof ManualAddError && err.field === "tcgplayerProductId");
  assert.equal(withId.tcgplayerListingKey, undefined, "still no listing key: that is what an import matches rows by");
  assert.equal(isTcgplayerImportItem(withId), false);

  // Without one, the key comes from the row's own id and never changes.
  const uuid = "3F9A1C2B-7D44-4E11-9ABC-000000000001";
  const noId = packRow({ id: uuid, finish: "foil" });
  assert.equal(noId.cardLinkKey, "m-3f9a1c2b7d-nm-f");
  assert.equal(packRow({ id: uuid, condition: "HP" }).cardLinkKey, "m-3f9a1c2b7d-hp");
  assert.equal(manualCardLinkKeyV1(uuid, "Near Mint Foil"), manualCardLinkKeyV1(uuid, "Near Mint Foil"));
  assert.ok(isManualCardLinkKeyV1(plain.cardLinkKey ?? ""), `an id that is not hex still gives a valid key (${plain.cardLinkKey})`);
  assert.notEqual(packRow({ id: "manual-1" }).cardLinkKey, packRow({ id: "manual-2" }).cardLinkKey);
  for (const key of ["m-3f9a1c2b7d-nm-f", "m-3f9a1c2b7d-dmg", "m-0000000000-lp-ja-f", "593337-nm-f", "593337-sealed"]) assert.ok(isCardLinkKeyV1(key), key);
  for (const key of ["m-3f9a1c2b7-nm", "m-3F9A1C2B7D-nm", "m-3f9a1c2b7d", "m-3f9a1c2b7d-mint", "m--nm", "x-3f9a1c2b7d-nm", "m-3f9a1c2b7d-nm-f/../x", "", "593337"]) assert.ok(!isCardLinkKeyV1(key), `"${key}" is not a key`);

  // What the catalog says about the printing decides the finish offered and the id used.
  const both = { finishes: ["nonfoil", "foil"] as const, tcgplayerId: "593337", rarity: "rare" };
  assert.deepEqual(resolveManualPrinting("foil", { ...both, finishes: [...both.finishes] }), { finish: "foil", tcgplayerProductId: "593337", rarity: "rare" });
  assert.deepEqual(resolveManualPrinting(undefined, { ...both, finishes: [...both.finishes] }).finish, "nonfoil", "no finish sent means non-foil");
  assert.equal(resolveManualPrinting(undefined, { finishes: ["foil"], tcgplayerId: "1" }).finish, "foil", "a foil-only printing defaults to foil");
  assert.throws(() => resolveManualPrinting("etched", { ...both, finishes: [...both.finishes] }), (err: unknown) => err instanceof ManualAddError && err.field === "finish" && /doesn't come in etched foil/.test(err.message));
  assert.deepEqual(resolveManualPrinting("etched", { finishes: ["nonfoil", "foil", "etched"], tcgplayerId: "593337", tcgplayerEtchedId: "700001" }).tcgplayerProductId, "700001", "etched takes the etched product's id");
  assert.equal(resolveManualPrinting("etched", { finishes: ["etched"], tcgplayerId: "593337" }).tcgplayerProductId, undefined, "and never borrows the regular product's id");
  assert.deepEqual(resolveManualPrinting("foil", null), { finish: "foil", tcgplayerProductId: undefined, rarity: undefined }, "a catalog that could not be read: the clerk's finish stands and the key comes from the row");
  assert.throws(() => resolveManualPrinting("shiny" as never, null), (err: unknown) => err instanceof ManualAddError && err.field === "finish");

  // The same card already on file: the copies join it.
  const imported: InventoryItem = { ...packRow({ id: "imp-1", tcgplayerProductId: "593337" }), source: "tcgplayer_import", tcgplayerListingKey: "593337|nm", quantity: 2, quantityOnHand: 2, quantityAvailable: 2, quantityInStore: 1, listPrice: 9.99, purchasePrice: undefined, purchaseType: undefined };
  const adding = packRow({ id: "new-1", tcgplayerProductId: "593337", quantity: 3, price: 1, unitCost: 0.5 });
  assert.equal(findManualMergeTarget([imported], adding)?.id, "imp-1");
  const merged = mergeManualAdd(imported, adding);
  assert.deepEqual([merged.id, merged.quantity, merged.quantityOnHand, merged.quantityAvailable, merged.quantityInStore, merged.listPrice, merged.purchasePrice, merged.purchaseType, merged.source, merged.tcgplayerListingKey, merged.cardLinkKey],
    ["imp-1", 5, 5, 5, 4, 9.99, 0.5, "trade", "tcgplayer_import", "593337|nm", "593337-nm"], "counts go up, the row keeps its price, listing and key, and takes the cost because it had none");
  assert.equal(inventoryEffectiveQuantity(merged), 5);
  assert.equal(manualMergeNotice(imported, adding), "Added 3 to the existing Lightning Bolt (Near Mint) listing, at its price. This card is also on TCGplayer; the next TCGplayer import sets its count from there.");
  const earlier = packRow({ id: "man-1", tcgplayerProductId: "593337", quantity: 1, unitCost: 2 });
  const again = mergeManualAdd(earlier, adding);
  assert.deepEqual([again.quantity, again.quantityOnHand, again.quantityAvailable, again.quantityInStore, again.purchasePrice], [4, 4, 4, undefined, 2], "a cost already on the row is kept; a row with no in-store split does not grow one");
  assert.equal(manualMergeNotice(earlier, adding), "Added 3 to the existing Lightning Bolt (Near Mint) listing, at its price.");
  const onlineMerge = mergeManualAdd(imported, adding, "both");
  assert.deepEqual(
    [onlineMerge.quantity, onlineMerge.quantityInStore, onlineMerge.quantityOnline],
    [5, 1, 3],
    "online & in-store copies join the online side of a split row",
  );
  const shelfMerge = mergeManualAdd(earlier, adding, "instore");
  assert.deepEqual(
    [shelfMerge.quantity, shelfMerge.quantityInStore, shelfMerge.quantityOnline],
    [4, 3, 1],
    "in-store only copies leave the copies already online where they were",
  );
  const shelfOnly = packRow({ channel: "instore" });
  assert.deepEqual([shelfOnly.quantityInStore, shelfOnly.quantityOnline], [4, 0]);
  assert.equal(catalogExportEligibility(shelfOnly, INTEGRATION).eligible, true, "an in-store copy is listed so the register can scan it");
  assert.equal(catalogExportEligibility(packRow({ channel: "both" }), INTEGRATION).eligible, true);
  assert.equal(findManualMergeTarget([{ ...imported, quantity: 0, quantityOnHand: 0, quantityAvailable: 0 }], adding)?.id, "imp-1", "a listing that has run out is restocked, not doubled");
  assert.equal(findManualMergeTarget([{ ...imported, id: "empty", quantity: 0, quantityOnHand: 0 }, imported], adding)?.id, "imp-1", "of two, the one with stock");

  // And when they must not.
  const not = (row: InventoryItem, why: string) => assert.equal(findManualMergeTarget([row], adding), null, why);
  not({ ...imported, storeId: "store-2" }, "another store's row");
  not({ ...imported, status: "sold" }, "a sold row");
  not({ ...imported, status: "withdrawn" }, "a withdrawn row");
  not({ ...imported, cardLinkKey: "593337-nm-f" }, "the foil of the same card");
  not({ ...imported, cardLinkKey: "593337-lp" }, "another condition");
  not({ ...imported, source: undefined }, "a one-off buyback single");
  not({ ...imported, cardLinkKey: undefined }, "a row with no key");
  not(adding, "itself");
  const twinA = packRow({ id: uuid });
  assert.equal(findManualMergeTarget([{ ...twinA, id: "other" }], twinA), null, "cards keyed from their own row never merge, even if the key were somehow equal");

  // A later TCGplayer import still leaves a hand-added row alone, product id or not.
  const after = applyTcgplayerInventoryImport({
    csvText:
      "TCGplayer Id,Product Line,Set Name,Product Name,Title,Number,Rarity,Condition,TCG Market Price,TCG Direct Low,TCG Low Price With Shipping,TCG Low Price,Total Quantity,Add to Quantity,TCG Marketplace Price,Photo URL\n" +
      "12345,Magic,Dominaria,Shock,,100,C,Near Mint,0.10,0.05,0.30,0.05,2,0,0.25,\n",
    storeId: "store-1",
    existingInventory: [withId],
    skipConflicts: true,
  });
  assert.equal(after.items.find((i) => i.id === withId.id), undefined, "an import does not touch or withdraw a hand-added row that carries a TCGplayer product id");

  // What the label route needs of a hand-added row: it is catalog stock, in stock, and has its key.
  assert.ok(isCatalogImportItem(noId) && isInventoryAvailable(noId) && Boolean(noId.cardLinkKey));
}

function main() {
  const row = packRow();

  assert.equal(row.source, "manual");
  assert.equal(row.status, "on_hand");
  assert.equal(row.listPrice, 3.5);

  // Quantity has to land on every field the rest of the app reads.
  assert.equal(row.quantity, 4);
  assert.equal(row.quantityOnHand, 4);
  assert.equal(row.quantityAvailable, 4);
  assert.equal(
    inventoryEffectiveQuantity(row),
    4,
    "a clerk adding four copies must not collapse to a single buyback unit",
  );

  // Manual rows are catalog stock: deck builder, browsing, and Shopify export.
  assert.equal(isManualInventoryItem(row), true);
  assert.equal(isCatalogImportItem(row), true);
  assert.equal(isBuybackInventoryItem(row), false);
  assert.equal(isInventoryAvailable(row), true);
  assert.equal(
    catalogExportEligibility(row, INTEGRATION).eligible,
    true,
    "a priced clerk-added row must be listable on Shopify",
  );

  // Condition reaches the storefront as a human label, same as a CSV row.
  assert.equal(manualConditionLabel("LP"), "Lightly Played");
  assert.equal(
    buildCatalogProductTitle(row),
    "Lightning Bolt — Modern Horizons 2 #401 — Near Mint",
  );

  // The row must never look like a TCGplayer listing, because the importer
  // withdraws TCGplayer rows that are missing from a new CSV. Cards we opened
  // from packs are not on TCGplayer yet and must survive an import.
  assert.equal(isTcgplayerImportItem(row), false);
  const imported = applyTcgplayerInventoryImport({
    csvText:
      "TCGplayer Id,Product Line,Set Name,Product Name,Title,Number,Rarity,Condition,TCG Market Price,TCG Direct Low,TCG Low Price With Shipping,TCG Low Price,Total Quantity,Add to Quantity,TCG Marketplace Price,Photo URL\n" +
      "12345,Magic,Dominaria,Shock,,100,C,Near Mint,0.10,0.05,0.30,0.05,2,0,0.25,\n",
    storeId: "store-1",
    existingInventory: [row],
    skipConflicts: true,
  });
  const touchedManual = imported.items.find((i) => i.id === "manual-1");
  assert.equal(
    touchedManual,
    undefined,
    "a TCGplayer import must leave clerk-added stock completely alone",
  );

  // Validation: the clerk gets told which field is wrong.
  const bad: [Record<string, unknown>, string][] = [
    [{ displayName: "   " }, "displayName"],
    [{ quantity: 0 }, "quantity"],
    [{ quantity: 2.5 }, "quantity"],
    [{ quantity: 99_999 }, "quantity"],
    [{ price: 0 }, "price"],
    [{ price: -1 }, "price"],
    [{ price: Number.NaN }, "price"],
    [{ condition: "MINT" }, "condition"],
  ];
  for (const [overrides, field] of bad) {
    assert.throws(
      () => packRow(overrides),
      (err: unknown) =>
        err instanceof ManualAddError && err.field === field,
      `expected ${field} to be rejected for ${JSON.stringify(overrides)}`,
    );
  }

  // Cost is optional, and recorded as a trade when present.
  assert.equal(packRow().purchasePrice, undefined);
  assert.equal(packRow().purchaseType, undefined);
  assert.equal(packRow({ unitCost: 1.239 }).purchasePrice, 1.24);
  assert.equal(packRow({ unitCost: 1.239 }).purchaseType, "trade");

  finishAndQr();

  const offers = manualBuyOfferTotals([
    { market: 10, quantity: 1 },
    { market: 4.2, quantity: 2 },
    { market: null, quantity: 1 },
  ]);
  assert.equal(offers.cash, 9.2);
  assert.equal(offers.credit, 12.88);
  assert.equal(offers.unpriced, 1);

  console.log("inventory manual add: all assertions passed");
}

main();
