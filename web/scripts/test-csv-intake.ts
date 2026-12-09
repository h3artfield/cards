import assert from "node:assert/strict";
import { commanderIntakeSplit } from "../src/lib/inventory/commander-staples";
import { applyCommanderIntakeChannels } from "../src/lib/inventory/csv-intake";
import type { CombinedRowV1 } from "../src/lib/inventory/combined-list";
import { inventoryChannelSplit, inventoryInStoreQuantity, inventoryOnlineQuantity } from "../src/lib/inventory/status";
import type { InventoryItem } from "../src/lib/types";

const sol = commanderIntakeSplit("Sol Ring", 2);
assert.deepEqual(sol, { inStore: 2, online: 2 }, "a top Commander card is on the shelf and online");
const other = commanderIntakeSplit("Utterly Unknown Card", 3);
assert.deepEqual(other, { inStore: 0, online: 3 }, "any other card is online only");

function row(partial: Pick<CombinedRowV1, "productName" | "source" | "inStore" | "online" | "fileOrder">): CombinedRowV1 {
  return {
    tcgplayerProductId: "1",
    productLine: "Magic",
    setName: "Set",
    productName: partial.productName,
    title: "",
    number: "1",
    rarity: "",
    condition: "Near Mint",
    tcgMarketPrice: 1,
    storePrice: 1,
    inStore: partial.inStore,
    online: partial.online,
    location: "",
    ingestedAt: "",
    lastSold: "",
    priceNote: "",
    photoUrl: "",
    cardLinkKey: null,
    source: partial.source,
    fileOrder: partial.fileOrder,
  };
}

const intake = applyCommanderIntakeChannels([
  row({ productName: "Utterly Unknown Card", source: "tcgplayer", inStore: 0, online: 1, fileOrder: 2 }),
  row({ productName: "Sol Ring", source: "tcgplayer", inStore: 0, online: 1, fileOrder: 0 }),
  row({ productName: "Counted By Hand", source: "both", inStore: 4, online: 1, fileOrder: 1 }),
]);
assert.deepEqual(
  intake.rows.map((item) => item.productName),
  ["Sol Ring", "Counted By Hand", "Utterly Unknown Card"],
  "intake keeps the file order",
);
assert.equal(intake.rows[0]?.inStore, 1);
assert.equal(intake.rows[0]?.online, 1);
assert.equal(intake.rows[2]?.inStore, 0);
assert.equal(intake.rows[2]?.online, 1);
assert.equal(intake.rows[1]?.inStore, 4, "a store sheet that already counted copies is left alone");

function stock(partial: Partial<InventoryItem>): InventoryItem {
  return {
    id: "1",
    storeId: "the-game-lodge",
    source: "tcgplayer_import",
    displayName: "Card",
    category: "magic",
    condition: "Near Mint",
    itemType: "raw",
    acquiredAt: "2026-12-08T00:00:00.000Z",
    quantity: 2,
    quantityOnHand: 2,
    quantityAvailable: 2,
    status: "on_hand",
    ...partial,
  };
}

const shared = stock({ quantityInStore: 2, quantityOnline: 2 });
assert.equal(inventoryInStoreQuantity(shared), 2);
assert.equal(inventoryOnlineQuantity(shared), 2);
assert.deepEqual(inventoryChannelSplit(shared), { inStore: 2, online: 2 });

const split = stock({ quantityInStore: 1, quantityOnline: 1 });
assert.equal(inventoryInStoreQuantity(split), 1);
assert.equal(inventoryOnlineQuantity(split), 1);

const online = stock({ quantityInStore: 0, quantityOnline: 2 });
assert.equal(inventoryInStoreQuantity(online), 0);
assert.equal(inventoryOnlineQuantity(online), 2);

console.log("csv intake: ok");
