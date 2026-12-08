import assert from "node:assert/strict";
import { planRefileBulkV1 } from "../src/lib/inventory/refile-bulk";
import { shelfLocationV1 } from "../src/lib/inventory/shelf-location";
import { shelfPriceFromMarketV1 } from "../src/lib/inventory/shelf-price";
import type { InventoryItem } from "../src/lib/types";

function row(partial: Partial<InventoryItem>): InventoryItem {
  return {
    id: "item-1",
    storeId: "store-1",
    source: "tcgplayer_import",
    displayName: "Llanowar Elves",
    productName: "Llanowar Elves",
    setName: "Dominaria",
    productLine: "Magic",
    tcgplayerCondition: "Near Mint",
    quantity: 2,
    quantityOnHand: 2,
    quantityInStore: 2,
    listPrice: 0.12,
    tcgMarketPrice: 0.12,
    shelfLocation: "Bulk",
    catalogColorIdentity: ["G"],
    catalogTypeLine: "Creature — Elf Druid",
    acquiredAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

assert.equal(shelfPriceFromMarketV1(0.01), 0.25);
assert.equal(shelfPriceFromMarketV1(0.29), 0.25);
assert.equal(shelfPriceFromMarketV1(0.3), 0.5);
assert.equal(shelfPriceFromMarketV1(0.59), 0.5);
assert.equal(shelfPriceFromMarketV1(0.6), 1);
assert.equal(shelfPriceFromMarketV1(0.99), 1);
assert.equal(shelfPriceFromMarketV1(1.25), 1.25);

assert.equal(
  shelfLocationV1({ productLine: "Magic", market: 0.12, colorIdentity: ["G"], typeLine: "Creature — Elf Druid" }),
  "Binder G",
);
assert.equal(
  shelfLocationV1({ productLine: "Magic", market: 7, colorIdentity: ["G"], typeLine: "Creature — Elf Druid" }),
  "3-1",
);
assert.equal(shelfLocationV1({ productLine: "Pokemon", market: 0.2 }), "Pokémon Binder");

const now = "2026-11-30T18:00:00.000Z";
const placed = planRefileBulkV1(row({}), "Binder G", now);
assert.equal(placed.placed, true);
assert.equal(placed.item.shelfLocation, "Binder G");
assert.equal(placed.item.listPrice, 0.25);
assert.equal(placed.item.suggestedLocation, "");
assert.equal(placed.item.changeLog?.some((entry) => entry.field === "location" && entry.to === "Binder G"), true);

const pricey = planRefileBulkV1(row({ tcgMarketPrice: 8, listPrice: 0.4 }), "3-1", now);
assert.equal(pricey.item.shelfLocation, "3-1");
assert.equal(pricey.item.listPrice, 8);

const noPrice = planRefileBulkV1(row({ tcgMarketPrice: null, marketPrice: null, listPrice: null }), null, now);
assert.equal(noPrice.placed, false);
assert.equal(noPrice.reason, "no price");
assert.equal(noPrice.item.shelfLocation, "Bulk");

const unplaced = planRefileBulkV1(row({}), null, now);
assert.equal(unplaced.placed, false);
assert.equal(unplaced.reason, "unplaced");
assert.equal(unplaced.item.shelfLocation, "Bulk");
assert.equal(unplaced.item.listPrice, 0.25);

console.log("refile bulk: ok");
