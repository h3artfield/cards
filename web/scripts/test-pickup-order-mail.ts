import assert from "node:assert/strict";
import { pickupCardsLeftOff, pickupNoteEmail, pickupReadyEmail } from "../src/lib/pickup/order-mail";
import type { PickupMissingNote, PickupReservation } from "../src/lib/types";

const reservation: PickupReservation = {
  id: "hold-1",
  storeId: "the-game-lodge",
  status: "active",
  customerName: "Alex",
  customerEmail: "alex@example.test",
  draftOrderName: "#1042",
  shopifyOrderId: "gid://shopify/Order/1042",
  lines: [
    { inventoryItemId: "row-keep", displayName: "Sol Ring", quantity: 1, unitPrice: 2 },
    { inventoryItemId: "row-sold", displayName: "Arcane Signet", quantity: 1, unitPrice: 3 },
  ],
  subtotal: 5,
  reserveUntil: "2026-12-28T00:00:00.000Z",
  createdAt: "2026-12-21T12:00:00.000Z",
  updatedAt: "2026-12-21T12:00:00.000Z",
};

const missing: PickupMissingNote = {
  id: "note-1",
  storeId: "the-game-lodge",
  createdAt: "2026-12-21T15:00:00.000Z",
  authorName: "Cat",
  inventoryItemId: "row-gone",
  cardName: "Command Tower",
  orderId: "hold-1",
  orderNumber: "#1042",
  disposition: "inventory",
};

const leftOff = pickupCardsLeftOff(reservation, [missing], [
  {
    id: "row-sold",
    storeId: "the-game-lodge",
    quantity: 0,
    soldAt: "2026-12-21T16:00:00.000Z",
    soldOrderId: "9999",
    soldChannel: "shopify",
  },
]);
assert.deepEqual(leftOff, ["Command Tower", "Arcane Signet"]);

const ready = pickupReadyEmail({ reservation, storeName: "The Game Lodge", leftOff });
assert.match(ready.subject, /#1042/);
assert.match(ready.html, /ready for pickup/);
assert.match(ready.html, /These cards are ready:[\s\S]*Sol Ring/);
assert.match(ready.html, /These cards are not in the order:[\s\S]*Command Tower/);
assert.match(ready.html, /These cards are not in the order:[\s\S]*Arcane Signet/);
assert.doesNotMatch(ready.html, /These cards are ready:[\s\S]*Arcane Signet[\s\S]*These cards are not/);

const note = pickupNoteEmail({
  reservation,
  storeName: "The Game Lodge",
  message: "The foil is in the case.\nAsk for Cody.",
});
assert.match(note.subject, /#1042/);
assert.match(note.html, /The foil is in the case\.<br\/>Ask for Cody\./);
assert.doesNotMatch(note.html, /<script>/);

console.log("pickup order mail: ok");
