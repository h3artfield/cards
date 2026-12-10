import assert from "node:assert/strict";
import { pickupMissingDeniedMessage, pickupMissingNote } from "../src/lib/pickup/missing-card";

assert.equal(
  pickupMissingDeniedMessage("Access denied for orderEditBegin field. Required access: `write_orders` access scope."),
  "Shopify did not allow the order to be edited. The card is still on the order. Every sign-in uses the same Shopify connection.",
);
assert.equal(pickupMissingDeniedMessage("That card is not on this order."), null);

const note = pickupMissingNote({
  storeId: "the-game-lodge",
  authorName: "Cat",
  authorStaffId: "cat",
  inventoryItemId: "row-1",
  cardName: "Sol Ring",
  orderId: "order-1",
  orderNumber: "#D12",
  disposition: "shelf",
  now: "2026-12-10T19:00:00.000Z",
});
assert.equal(note.authorName, "Cat");
assert.equal(note.disposition, "shelf");
assert.equal(note.createdAt, "2026-12-10T19:00:00.000Z");
assert.equal(note.orderNumber, "#D12");

console.log("pickup missing card: ok");
