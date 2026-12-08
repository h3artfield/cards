import assert from "node:assert/strict";
import { binderValueFingerprint } from "./collection-value-cache";
import type { CollectionCard } from "../types";

function card(partial: Partial<CollectionCard> & { id: string; displayName: string }): CollectionCard {
  return {
    storeId: "s",
    customerId: "c",
    frontImageUrl: "https://example.test/card.jpg",
    itemType: "raw",
    status: "owned",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

const bolt = card({ id: "bolt", displayName: "Lightning Bolt", category: "magic", quantity: 2, finish: "nonfoil", conditionEstimate: "NM" });
const island = card({ id: "island", displayName: "Island", category: "magic", quantity: 10 });

const same = binderValueFingerprint([island, bolt], "magic");
assert.equal(binderValueFingerprint([bolt, island], "magic"), same);
assert.notEqual(
  binderValueFingerprint([{ ...bolt, quantity: 3 }, island], "magic"),
  same,
);
assert.notEqual(
  binderValueFingerprint([{ ...bolt, conditionEstimate: "LP" }, island], "magic"),
  same,
);

console.log("PASS collection value cache fingerprint");
