import assert from "node:assert/strict";
import { collectionCardCopiesToScannedCards } from "../src/lib/collection/send-to-buyback";
import { upgradeBuybackInventoryItem } from "../src/lib/inventory/buyback-shelf-item";
import {
  chosenBuybackStockChannel,
  defaultBuybackStockChannel,
  isCommanderStaple,
} from "../src/lib/inventory/commander-staples";
import type { CollectionCard, InventoryItem } from "../src/lib/types";

assert.equal(isCommanderStaple("Sol Ring"), true);
assert.equal(isCommanderStaple("Ramunap Excavator"), true);
assert.equal(isCommanderStaple("Not A Real Staple Zzz"), false);
assert.equal(defaultBuybackStockChannel({ detectedName: "Sol Ring" }), "instore");
assert.equal(defaultBuybackStockChannel({ detectedName: "Not A Real Staple Zzz" }), "both");
assert.equal(
  chosenBuybackStockChannel(
    { id: "1", detectedName: "Sol Ring" },
    new Map([["1", "both"]]),
  ),
  "both",
);

const binder: CollectionCard = {
  id: "col",
  storeId: "s",
  customerId: "c",
  frontImageUrl: "https://example.com/a.jpg",
  itemType: "raw",
  displayName: "Sol Ring",
  finish: "foil",
  quantity: 2,
  status: "owned",
  createdAt: "t",
  updatedAt: "t",
};
const copies = collectionCardCopiesToScannedCards(binder, "order", "now");
assert.equal(copies.length, 2);
assert.notEqual(copies[0]?.id, copies[1]?.id);
assert.equal(copies[0]?.quantity, 1);
assert.equal(copies[1]?.quantity, 1);
assert.equal(copies[0]?.finish, "foil");
assert.equal(copies[1]?.finish, "foil");

const existing: InventoryItem = {
  id: "bare",
  storeId: "s",
  orderId: "o",
  cardId: "c",
  displayName: "Sol Ring",
  purchasePrice: 2,
  purchaseType: "cash",
  acquiredAt: "2026-01-01T00:00:00.000Z",
  status: "on_hand",
};
const built: InventoryItem = {
  id: "bare",
  storeId: "s",
  source: "manual",
  displayName: "Sol Ring",
  productName: "Sol Ring",
  cardLinkKey: "123-nm-f",
  tcgplayerCondition: "Near Mint Foil",
  listPrice: 4,
  quantity: 1,
  acquiredAt: "2026-12-01T00:00:00.000Z",
  condition: "NM",
};
const instore = upgradeBuybackInventoryItem(existing, built, "instore");
assert.equal(instore.quantityInStore, 1);
assert.equal(instore.quantityOnline, 0);
assert.equal(instore.purchasePrice, 2);
assert.equal(instore.purchaseType, "cash");
assert.equal(instore.cardLinkKey, "123-nm-f");
assert.equal(instore.orderId, "o");
assert.equal(instore.cardId, "c");

const both = upgradeBuybackInventoryItem(existing, built, "both");
assert.equal(both.quantityInStore, undefined);
assert.equal(both.quantityOnline, undefined);
assert.equal(both.listPrice, 4);

console.log("buyback shelf ok");
