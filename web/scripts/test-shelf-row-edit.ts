import assert from "node:assert/strict";
import type { ScryfallBulkIndex } from "../src/lib/deck-builder/scryfall-bulk-index";
import type { CatalogCard } from "../src/lib/deck-builder/types";
import { normalizeCardNameForMatch } from "../src/lib/store-inventory/clerk-tools/magic-commander-inventory";
import { planShelfRemoval, proposeShelfLocation } from "../src/lib/inventory/sheet-bulk";
import { browseInventoryItems } from "../src/lib/inventory/search";
import {
  applyShelfRowEdit,
  shelfConditionLabel,
  shelfCustomerName,
} from "../src/lib/inventory/shelf-row-edit";
import type { InventoryItem } from "../src/lib/types";

function row(partial: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: "item-1",
    storeId: "store-1",
    source: "tcgplayer_import",
    displayName: "Beast Token (Multicolor) — Shards of Alara",
    productName: "Beast Token (Multicolor)",
    setName: "Shards of Alara",
    cardNumber: "10",
    tcgplayerCondition: "Moderately Played",
    condition: "MP",
    quantity: 1,
    quantityOnHand: 1,
    quantityAvailable: 1,
    listPrice: 8,
    acquiredAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

const renamed = applyShelfRowEdit(row(), { displayName: "Beast" });
assert.equal(renamed.ok, true);
if (renamed.ok) {
  assert.equal(renamed.item.productName, "Beast");
  assert.equal(renamed.item.displayName, "Beast — Shards of Alara");
  assert.equal(renamed.item.setName, "Shards of Alara");
  assert.equal(renamed.item.cardNumber, "10");
  assert.equal(shelfCustomerName(renamed.item), "Beast");
}

const priced = applyShelfRowEdit(row(), { listPrice: 8.125 });
assert.equal(priced.ok && priced.item.listPrice, 8.13);

const locked = applyShelfRowEdit(row(), { priceLocked: true });
assert.equal(locked.ok && locked.item.priceLocked, true);
assert.equal(locked.ok && locked.item.changeLog?.some((entry) => entry.field === "lock" && entry.to === "Locked"), true);

const held = applyShelfRowEdit(
  row({ quantityReserved: 1, quantityOnHand: 3, quantity: 3, quantityAvailable: 2 }),
  { quantity: 4 },
);
assert.equal(held.ok, true);
if (held.ok) {
  assert.equal(held.item.quantityAvailable, 4);
  assert.equal(held.item.quantityOnHand, 5);
}

const played = applyShelfRowEdit(row(), { condition: "Lightly Played" }, "2026-11-30T18:00:00.000Z", "Avery");
assert.equal(played.ok, true);
if (played.ok) {
  assert.equal(played.item.tcgplayerCondition, "Lightly Played");
  assert.equal(played.item.condition, "LP");
  assert.equal(shelfConditionLabel(played.item), "Lightly Played");
  assert.equal(played.item.changeLog?.at(-1)?.by, "Avery");
  assert.equal(played.item.changeLog?.at(-1)?.field, "condition");
}

const foiled = applyShelfRowEdit(row(), { finish: "foil" });
assert.equal(foiled.ok, true);
if (foiled.ok) {
  assert.equal(foiled.item.tcgplayerCondition, "Moderately Played Foil");
  assert.equal(foiled.item.condition, "MP");
  assert.equal(foiled.item.changeLog?.some((entry) => entry.field === "finish" && entry.to === "Foil"), true);
}

const keptFoil = applyShelfRowEdit(row({ tcgplayerCondition: "Near Mint Foil", condition: "NM" }), {
  condition: "Lightly Played",
});
assert.equal(keptFoil.ok, true);
if (keptFoil.ok) {
  assert.equal(keptFoil.item.tcgplayerCondition, "Lightly Played Foil");
  assert.equal(keptFoil.item.condition, "LP");
}

const etched = applyShelfRowEdit(row({ tcgplayerCondition: "Near Mint Foil - Japanese", condition: "NM" }), {
  finish: "etched",
});
assert.equal(etched.ok, true);
if (etched.ok) assert.equal(etched.item.tcgplayerCondition, "Near Mint Etched Foil - Japanese");

const cleared = applyShelfRowEdit(row({ tcgplayerCondition: "Near Mint Rainbow Foil", condition: "NM" }), {
  finish: "nonfoil",
});
assert.equal(cleared.ok, true);
if (cleared.ok) {
  assert.equal(cleared.item.tcgplayerCondition, "Near Mint");
  assert.equal(cleared.item.changeLog?.some((entry) => entry.field === "finish" && entry.from === "Rainbow Foil"), true);
}

assert.equal(applyShelfRowEdit(row(), { displayName: "   " }).ok, false);
assert.equal(applyShelfRowEdit(row(), { listPrice: -1 }).ok, false);
assert.equal(applyShelfRowEdit(row(), { quantity: 1.5 }).ok, false);

const sorted = browseInventoryItems(
  [
    row({ id: "b", displayName: "Zebra" }),
    row({ id: "a", displayName: "Alpha", quantity: 9, quantityOnHand: 9, quantityAvailable: 9 }),
  ],
  { sort: "name", limit: 10 },
);
assert.deepEqual(
  sorted.items.map((item) => item.id),
  ["a", "b"],
);

const unsplit = applyShelfRowEdit(row({ quantity: 2, quantityOnHand: 2, quantityAvailable: 2 }), {
  inStoreQuantity: 1,
});
assert.equal(unsplit.ok, true);
if (unsplit.ok) {
  assert.equal(unsplit.item.quantityAvailable, 2);
  assert.equal(unsplit.item.quantityOnline, 1);
  assert.equal(unsplit.item.quantityInStore, 1);
}

const tooMany = applyShelfRowEdit(row({ quantity: 1, quantityAvailable: 1 }), { inStoreQuantity: 2 });
assert.equal(tooMany.ok, false);

const split = applyShelfRowEdit(
  row({ quantity: 2, quantityAvailable: 2, quantityOnline: 1, quantityInStore: 1 }),
  { inStoreQuantity: 3 },
);
assert.equal(split.ok, true);
if (split.ok) {
  assert.equal(split.item.quantityAvailable, 4);
  assert.equal(split.item.quantityOnline, 1);
  assert.equal(split.item.quantityInStore, 3);
}

const onlineTotal = applyShelfRowEdit(row({ quantity: 2, quantityAvailable: 2 }), { onlineQuantity: 5 });
assert.equal(onlineTotal.ok, true);
if (onlineTotal.ok) {
  assert.equal(onlineTotal.item.quantityAvailable, 5);
  assert.equal(onlineTotal.item.quantityOnline, undefined);
}

const onlineSplit = applyShelfRowEdit(
  row({ quantity: 2, quantityAvailable: 2, quantityOnline: 1, quantityInStore: 1 }),
  { onlineQuantity: 4 },
);
assert.equal(onlineSplit.ok, true);
if (onlineSplit.ok) {
  assert.equal(onlineSplit.item.quantityAvailable, 5);
  assert.equal(onlineSplit.item.quantityOnline, 4);
  assert.equal(onlineSplit.item.quantityInStore, 1);
}

const located = browseInventoryItems(
  [
    row({ id: "blank", shelfLocation: "  " }),
    row({ id: "case", shelfLocation: "1-1" }),
    row({ id: "empty" }),
  ],
  { location: "none", limit: 10 },
);
assert.deepEqual(
  located.items.map((item) => item.id),
  ["blank", "empty"],
);

const solRing: CatalogCard = {
  id: "sol",
  name: "Sol Ring",
  set: "c21",
  setName: "Commander 2021",
  collectorNumber: "259",
  cmc: 1,
  typeLine: "Artifact",
  colorIdentity: [],
  isCommander: false,
};
const llanowar: CatalogCard = {
  id: "elves",
  name: "Llanowar Elves",
  set: "m19",
  setName: "Core Set 2019",
  collectorNumber: "314",
  cmc: 1,
  typeLine: "Creature — Elf Druid",
  colors: ["G"],
  colorIdentity: ["G"],
  isCommander: false,
};
const catalog: ScryfallBulkIndex = {
  byTcgplayerId: new Map(),
  bySetKeyAndCn: new Map(),
  byNormalizedName: new Map([
    [normalizeCardNameForMatch(solRing.name), solRing],
    [normalizeCardNameForMatch(llanowar.name), llanowar],
  ]),
  byScryfallId: new Map([
    [solRing.id, solRing],
    [llanowar.id, llanowar],
  ]),
  setNameToCode: new Map(),
  cardCount: 2,
  loadedAt: "2026-12-08T00:00:00.000Z",
};

const unnamedId = proposeShelfLocation(
  row({
    displayName: "Sol Ring",
    productName: "Sol Ring",
    productLine: "Magic",
    tcgplayerProductId: "999999",
    listPrice: 2,
    catalogTypeLine: undefined,
    catalogColors: undefined,
    catalogColorIdentity: undefined,
  }),
  catalog,
);
assert.equal(unnamedId.to, "Binder Colorless");

const fromRules = proposeShelfLocation(
  row({
    displayName: "Llanowar Elves",
    productName: "Llanowar Elves",
    productLine: "Magic",
    listPrice: 8,
    catalogTypeLine: "Creature — Elf Druid",
    catalogColors: ["G"],
    catalogColorIdentity: ["G"],
  }),
  null,
);
assert.equal(fromRules.to, "3-1");

const falseSale = row({
  saleLog: [{ at: "2026-12-21T21:50:00.000Z", quantity: 1, unitPrice: 8.53, channel: "shopify" }],
  shopifyListing: {
    sku: "x",
    productId: "p",
    variantId: "v",
    inventoryItemId: "i",
    exportPrice: 8.53,
    exportedAt: "2026-01-01T00:00:00.000Z",
  },
});
assert.equal(planShelfRemoval(falseSale, [], "2026-12-21T21:51:00.000Z").action, "delete");
const kept = planShelfRemoval(
  falseSale,
  [{ origin: "shopify_order", inferred: false, shopifyOrderId: "1001", at: "2026-12-21T15:00:00.000Z" }],
  "2026-12-21T21:51:00.000Z",
);
assert.equal(kept.action, "keep");
if (kept.action === "keep") {
  assert.equal(kept.item.status, "withdrawn");
  assert.equal(kept.item.shopifyListing, undefined);
  assert.equal(kept.item.saleLog?.length ?? 0, 0);
  assert.equal(kept.item.quantity, 0);
}

console.log("shelf row edit: ok");
