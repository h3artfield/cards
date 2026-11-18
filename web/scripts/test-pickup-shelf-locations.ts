/** Where reserved cards are on the shelf. No network.  npx tsx scripts/test-pickup-shelf-locations.ts */
import assert from "node:assert/strict";
import { pickupShelfLocations } from "../src/lib/pickup/shelf-locations";
import type { PickupReservation } from "../src/lib/types";

const r = (id: string, status: PickupReservation["status"], items: string[], more: Partial<PickupReservation> = {}) =>
  ({ id, storeId: "s", status, customerName: "A Customer", draftOrderId: "d", draftOrderName: "#D1", lines: items.map((inventoryItemId) => ({ inventoryItemId, displayName: "Card", variantId: "v", quantity: 1, unitPrice: 1 })), subtotal: 1, reserveUntil: "x", createdAt: "x", updatedAt: "x", ...more }) as PickupReservation;
const inventory = [
  { id: "a", storeId: "s", shelfLocation: "2-2" },
  { id: "b", storeId: "s", shelfLocation: "  Binder U " },
  { id: "c", storeId: "s", shelfLocation: "" },
  { id: "d", storeId: "s", shelfLocation: "4-1" },
  { id: "e", storeId: "other", shelfLocation: "9-9" },
  { id: "f", storeId: "s", shelfLocation: "1-1" },
  { id: "g", storeId: "s", shelfLocation: "3-1" },
];

assert.deepEqual(
  pickupShelfLocations([r("1", "active", ["a", "b", "c", "missing"]), r("2", "completed", ["d"], { payOnline: true }), r("3", "completed", ["f"], { payOnline: true, pickedUpAt: "x" }), r("4", "cancelled", ["g"]), r("5", "expired", ["g"]), r("6", "completed", ["g"])], inventory, "s"),
  { a: "2-2", b: "Binder U", d: "4-1" },
  "waiting pickups and paid-online ones not yet handed over get their cards' locations, trimmed; a card with none, a card no longer on file, and finished, cancelled or expired pickups get nothing",
);
assert.deepEqual(pickupShelfLocations([r("1", "active", ["e"])], inventory, "s"), {}, "another store's inventory row is never read, even when a reservation names it");
assert.deepEqual(pickupShelfLocations([r("1", "active", ["a"], { storeId: "other" })], inventory, "s"), {}, "nor another store's reservation");
assert.deepEqual(pickupShelfLocations([], inventory, "s"), {});

console.log("pickup shelf locations: all assertions passed");
