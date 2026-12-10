import assert from "node:assert/strict";
import { takeOneCopyOut } from "./remove-copy";
import { inventoryRemovalsAnswer } from "../shop-assistant/tools/inventory-removals";
import type { InventoryItem, InventoryRemovalNote } from "../types";

function item(partial: Partial<InventoryItem>): InventoryItem {
  return {
    id: "row-1",
    storeId: "s",
    source: "tcgplayer_import",
    displayName: "Sol Ring",
    setName: "Commander Masters",
    cardNumber: "380",
    quantity: 2,
    quantityOnHand: 2,
    quantityInStore: 2,
    quantityOnline: 0,
    acquiredAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  } as InventoryItem;
}

const now = "2026-12-04T18:00:00.000Z";
const taken = takeOneCopyOut(item({}), "Avery", now);
assert.equal(taken.taken, 1);
assert.equal(taken.item.quantityOnHand, 1);
assert.equal(taken.item.quantityInStore, 1);
assert.equal(taken.item.changeLog?.at(-1)?.by, "Avery");
assert.equal(taken.item.changeLog?.at(-1)?.from, "2");
assert.equal(taken.item.changeLog?.at(-1)?.to, "1");

const gone = takeOneCopyOut(item({ quantity: 0, quantityOnHand: 0, quantityInStore: 0 }), "Avery", now);
assert.equal(gone.taken, 0);
assert.equal(gone.item.quantityOnHand, 0);

const last = takeOneCopyOut(item({ quantity: 1, quantityOnHand: 1, quantityInStore: 1 }), "Avery", now);
assert.equal(last.taken, 1);
assert.equal(last.item.status, "sold");
assert.equal(last.item.quantityOnHand, 0);
assert.equal(last.item.quantity, 0);

const notes: InventoryRemovalNote[] = [
  {
    id: "1",
    storeId: "s",
    createdAt: now,
    authorName: "Avery",
    inventoryItemId: "row-1",
    cardName: "Sol Ring",
    setName: "Commander Masters",
    cardNumber: "380",
    quantity: 1,
    alreadyGone: false,
    orderId: "order-1",
    orderNumber: "#1042",
  },
];
const answer = inventoryRemovalsAnswer(notes, {}, new Date(now));
assert.equal(answer.columns?.[1], "Who");
assert.equal(answer.rows?.[0]?.[1], "Avery");
assert.equal(answer.rows?.[0]?.[2], "#1042");
assert.match(answer.rows?.[0]?.[3] ?? "", /Sol Ring/);
assert.equal(answer.rows?.[0]?.[4], "Taken out of inventory");

console.log("remove-copy.selftest: ok");
