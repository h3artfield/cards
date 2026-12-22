/** Where reserved cards are on the shelf. No network.  npx tsx scripts/test-pickup-shelf-locations.ts */
import assert from "node:assert/strict";
import { pickupLineKey, pickupLinesSoldElsewhere, pickupShelfLocations } from "../src/lib/pickup/shelf-locations";
import { pickupPullCards, pickupPullDetailLine, pickupPullDetails } from "../src/lib/pickup/pull-list";
import { pickupPullToken, pickupPullTokenReservation } from "../src/lib/pickup/pull-link";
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

// Cards sold on some other order after the hold (#D44: Annie Joins Up rung up elsewhere two days later).
const held = { createdAt: "2026-11-21T02:17:27.780Z" };
const stock = [
  { id: "annie", storeId: "s", quantity: 0, soldAt: "2026-11-23T00:47:38.287Z", soldOrderId: "7557098766648", soldChannel: "shopify" as const },
  { id: "before", storeId: "s", quantity: 0, soldAt: "2026-11-20T00:00:00.000Z", soldOrderId: "1" },
  { id: "spare", storeId: "s", quantity: 1, soldAt: "2026-11-22T00:00:00.000Z", soldOrderId: "2" },
  { id: "ours", storeId: "s", quantity: 0, soldAt: "2026-11-22T00:00:00.000Z", soldOrderId: "555" },
  { id: "listed", storeId: "s", quantity: 1 },
  { id: "elsewhere", storeId: "other", quantity: 0, soldAt: "2026-11-23T00:00:00.000Z", soldOrderId: "3" },
];
assert.deepEqual(
  pickupLinesSoldElsewhere([r("1", "active", ["annie", "before", "spare", "listed", "elsewhere"], held)], stock, "s"),
  { "1:annie": { soldAt: "2026-11-23T00:47:38.287Z", orderId: "7557098766648", channel: "shopify" } },
  "a held card that sold out after the hold is flagged; one sold before the hold, one with a copy left, one still listed, and another store's row are not",
);
assert.deepEqual(
  pickupLinesSoldElsewhere([r("2", "completed", ["ours"], { ...held, payOnline: true, shopifyOrderId: "gid://shopify/Order/555" })], stock, "s"),
  {},
  "a paid-online pickup's own sale is not 'sold elsewhere'",
);
assert.deepEqual(
  pickupLinesSoldElsewhere([r("3", "completed", ["annie"], held), r("4", "cancelled", ["annie"], held)], stock, "s"),
  {},
  "finished and cancelled pickups are not checked",
);
assert.equal(pickupLineKey("1", "annie"), "1:annie");

const pull = pickupPullCards(
  [
    r("1", "active", ["a", "c"], { draftOrderName: "#D2", customerName: "Bea", lines: [
      { inventoryItemId: "a", displayName: "Bolt", variantId: "v", quantity: 2, unitPrice: 1 },
      { inventoryItemId: "c", displayName: "Island", variantId: "v", quantity: 1, unitPrice: 1 },
      { inventoryItemId: "annie", displayName: "Sold one", variantId: "v", quantity: 1, unitPrice: 1 },
    ] }),
    r("2", "completed", ["d"], { payOnline: true, draftOrderName: "#D10", customerName: "Cam" }),
    r("3", "completed", ["f"], { payOnline: true, pickedUpAt: "x" }),
  ],
  { a: "10-1", d: "2-1" },
  { "1:annie": { soldAt: "x" } },
);
assert.deepEqual(
  pull.map((card) => [card.shelf, card.cardName, card.quantity, card.orderName]),
  [["2-1", "Card", 1, "#D10"], ["10-1", "Bolt", 2, "#D2"], ["", "Island", 1, "#D2"]],
  "pull list walks shelf order, skips a card sold elsewhere and a pickup already handed over, and leaves blank shelves last",
);
const oneOrder = pickupPullCards(
  [r("1", "active", ["a"], { draftOrderName: "#D2", customerName: "Bea" })],
  { a: "10-1" },
  {},
);
assert.deepEqual(oneOrder.map((card) => card.orderName), ["#D2"]);
const printing = pickupPullDetails(
  [r("1", "active", ["foil"], { lines: [{ inventoryItemId: "foil", displayName: "Yoshimaru, Ever Faithful", variantId: "v", quantity: 1, unitPrice: 8 }] })],
  [{
    id: "foil",
    storeId: "s",
    displayName: "Yoshimaru, Ever Faithful",
    productName: "Dogmeat, Constant Companion",
    setName: "Secret Lair Drop",
    cardNumber: "2463",
    tcgplayerCondition: "Near Mint Foil - Japanese",
    rarity: "Rare",
  }],
  "s",
);
assert.equal(
  pickupPullDetailLine({ ...printing.foil!, condition: printing.foil!.condition, finish: printing.foil!.finish, setName: printing.foil!.setName, cardNumber: printing.foil!.cardNumber, language: printing.foil!.language, rarity: printing.foil!.rarity }),
  "Near Mint · Foil · Secret Lair Drop · #2463 · Japanese · Rare",
);
const printed = pickupPullCards(
  [r("1", "active", ["foil"], { lines: [{ inventoryItemId: "foil", displayName: "Yoshimaru, Ever Faithful", variantId: "v", quantity: 1, unitPrice: 8 }] })],
  { foil: "1-1" },
  {},
  printing,
);
assert.equal(printed[0]?.setName, "Secret Lair Drop");
assert.equal(printed[0]?.cardNumber, "2463");
assert.equal(printed[0]?.finish, "Foil");
const now = 1_700_000_000_000;
const token = pickupPullToken("order-1", now);
assert.equal(pickupPullTokenReservation(token, now + 1000), "order-1");
assert.equal(pickupPullTokenReservation(token, now + 17 * 60 * 60 * 1000), null, "a scan from yesterday does not open the list");
assert.equal(pickupPullTokenReservation(`${token}x`, now), null);
assert.equal(pickupPullTokenReservation(token.replace("order-1", "order-2"), now), null);

console.log("pickup shelf locations: all assertions passed");
