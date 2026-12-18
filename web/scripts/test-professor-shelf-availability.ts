/** Synthetic catalog rows and pickups only. No store lookup or checkout. */
import { professorCartOffer, professorShoppingSplit } from "../src/lib/professor-deck-editor/cart-stock";
import assert from "node:assert/strict";
import {
  indexProfessorShelf,
  professorShelfInventory,
  purchasableNames,
} from "../src/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import type { InventoryItem, PickupReservation, StoreSettings } from "../src/lib/types";

const store = {
  id: "alpha",
  shopifyIntegration: { enabled: true, shopDomain: "alpha.example.test" },
} as StoreSettings;

function item(id: string, fields: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id,
    storeId: store.id,
    category: "magic",
    source: "manual",
    displayName: "Lightning Bolt",
    status: "listed",
    listPrice: 1,
    quantityOnHand: 5,
    shopifyListing: { variantId: "demo-variant", exportPrice: 2 },
    ...fields,
  } as InventoryItem;
}

function hold(itemId: string, quantity: number, storeId = store.id): PickupReservation {
  return {
    storeId,
    status: "active",
    lines: [{ inventoryItemId: itemId, quantity }],
  } as PickupReservation;
}

const exhausted = item("first", { quantityReserved: 5 });
const held = item("held", { quantityReserved: 1, quantityDamaged: 1, quantityCommitted: 1 });
const pickupOnly = item("shelf", { quantityInStore: 5, quantityOnline: 0 });
const unlinked = item("unlinked", { shopifyListing: undefined });
const explicit = item("explicit", { quantityAvailable: 2 });
const split = item("split", { quantityOnline: 2, quantityInStore: 3 });
const rows = [
  exhausted,
  held,
  pickupOnly,
  unlinked,
  explicit,
  split,
  item("sold", { status: "sold" }),
  item("withdrawn", { status: "withdrawn" }),
  item("other", { storeId: "beta" }),
  item("fully-held"),
];
const shelf = professorShelfInventory(store, rows, [
  hold(held.id, 1),
  hold(held.id, 4, "beta"),
  { ...hold(held.id, 4), status: "expired" },
  hold("fully-held", 5),
]);
assert.deepEqual(
  [...shelf.values()].map((copy) => copy.inventoryItemId),
  ["held", "shelf", "unlinked", "explicit", "split"],
);
assert.equal(shelf.get(held)?.quantity, 1);
assert.equal(shelf.get(held)?.onlineQty, 1);
assert.equal(shelf.get(held)?.listPrice, 2);
assert.equal(shelf.get(pickupOnly)?.quantity, 5);
assert.equal(shelf.get(pickupOnly)?.onlineQty, 0);
assert.equal(shelf.get(pickupOnly)?.cartEligible, true);
assert.equal(shelf.get(unlinked)?.cartEligible, false);
assert.equal(shelf.get(explicit)?.quantity, 2);
assert.equal(shelf.get(split)?.onlineQty, 2);
assert.equal(shelf.get(split)?.quantity, 5);
assert.equal(professorShelfInventory({ id: store.id }, [held], []).get(held)?.cartEligible, false);

assert.deepEqual(purchasableNames(shelf, ["Lightning Bolt", "Absent"]), ["Lightning Bolt"]);
assert.deepEqual(
  purchasableNames(professorShelfInventory(store, [unlinked, exhausted], []), ["Lightning Bolt"]),
  [],
);
assert.deepEqual(
  purchasableNames(professorShelfInventory(store, [held], [hold(held.id, 5)]), ["Lightning Bolt"]),
  [],
);
const alternate = item("variant", {
  catalogOracleId: "shared",
  cardNumber: "023",
  catalogSetCode: "ABC",
  tcgplayerCondition: "Near Mint Foil",
});
const colliding = item("other-id", { catalogOracleId: "different" });
const alias = item("alias", { displayName: "Alternate title", catalogOracleId: "shared" });
const lookup = indexProfessorShelf([colliding, alternate, alias, held]);
assert.deepEqual(lookup("Lightning Bolt", "shared").map(x => x.id), ["variant", "alias"]);
assert.deepEqual(lookup("Lightning Bolt", "absent"), []);
assert.deepEqual(lookup("Lightning Bolt"), []);
assert.deepEqual(lookup("Alternate title").map(x => x.id), ["variant", "alias"]);
assert.deepEqual(indexProfessorShelf([held, alternate])("Lightning Bolt", "shared").map(x=>x.id), ["variant","held"]);
const altShelf = professorShelfInventory(store, [alternate], []);
assert.deepEqual(purchasableNames(altShelf, ["Other name"], { "Other name": "shared" }), ["Other name"]);
assert.equal(altShelf.get(alternate)?.collectorNumber, "023");
assert.equal(altShelf.get(alternate)?.finish, "Foil");
assert.equal(altShelf.get(alternate)?.condition, "Near Mint Foil");
const inventory = {
  ...shelf.get(held)!,
  shelfCopies: [{ ...shelf.get(pickupOnly)!, scryfallId: "wanted" }],
};
assert.equal(professorCartOffer(inventory, "missing"), null);
assert.equal(professorCartOffer({ ...inventory, cartEligible: undefined }), null);
assert.equal(professorCartOffer(shelf.get(unlinked)), null);
const chosen = professorShoppingSplit(
  {
    copies: 4,
    printing: { scryfallId: "wanted" },
    copyOwnership: { owned: 1 },
  },
  inventory,
);
assert.equal(chosen.offer?.inventoryItemId, pickupOnly.id);
assert.equal(chosen.offer?.onlineQty, 0);
assert.equal(chosen.buyHere, 3);
const limited = professorShoppingSplit({ copies: 4, copyOwnership: { owned: 1 } }, inventory);
assert.equal(limited.buyHere, 1);
assert.equal(limited.needElsewhere, 2);
assert.equal(
  professorShoppingSplit({ copies: 1, derivedMarkers: [{ kind: "owned" }] }, inventory).buyHere,
  0,
);
console.log("professor shelf availability: passed");
