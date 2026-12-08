import type { InventoryItem } from "../types";
import { COLLECTIONS } from "../firebase/collections";
import { isAdminConfigured, requireFirestore } from "../firebase/admin";
import { forFirestore } from "../firebase/for-firestore";
import { dataStore } from "../storage/data-store";

let memoryQueue: Promise<unknown> = Promise.resolve();

function claimId(storeId: string, cardLinkKey: string): string {
  return `${storeId}__${cardLinkKey}`.replace(/[^a-zA-Z0-9_-]/g, "_");
}

/**
 * Adds copies to one row, or creates the row, inside one transaction.
 * A second attempt that wants a different row for the same barcode fails
 * instead of creating a duplicate sticker.
 */
export async function commitNewStockQuantity(input: {
  storeId: string;
  cardLinkKey: string;
  mode: "increase" | "create";
  inventoryId: string;
  addedQuantity: number;
  item?: InventoryItem;
}): Promise<InventoryItem> {
  if (!isAdminConfigured()) {
    const run = memoryQueue.then(() => memoryCommit(input));
    memoryQueue = run.then(() => undefined, () => undefined);
    return run;
  }
  const db = requireFirestore();
  const claimRef = db.collection(COLLECTIONS.inventoryStockClaims).doc(claimId(input.storeId, input.cardLinkKey));
  const itemRef = db.collection(COLLECTIONS.inventory).doc(input.inventoryId);
  return db.runTransaction(async (tx) => {
    const claim = await tx.get(claimRef);
    const claimedId = claim.exists ? String(claim.data()?.inventoryId ?? "") : "";
    if (claimedId && claimedId !== input.inventoryId) {
      throw new Error("This barcode was claimed by another row while the card was being added.");
    }
    if (input.mode === "create") {
      if (!input.item) throw new Error("Missing inventory row");
      tx.set(itemRef, forFirestore(input.item));
      tx.set(claimRef, { inventoryId: input.inventoryId, storeId: input.storeId, cardLinkKey: input.cardLinkKey });
      return input.item;
    }
    const snap = await tx.get(itemRef);
    if (!snap.exists) throw new Error("That inventory row is gone.");
    const current = snap.data() as InventoryItem;
    const more = Math.max(0, Math.trunc(input.addedQuantity));
    const onHand = Math.max(0, current.quantityOnHand ?? current.quantity ?? 0) + more;
    const next: InventoryItem = {
      ...current,
      quantity: onHand,
      quantityOnHand: onHand,
      quantityAvailable: onHand,
    };
    tx.set(itemRef, forFirestore(next), { merge: true });
    tx.set(claimRef, { inventoryId: input.inventoryId, storeId: input.storeId, cardLinkKey: input.cardLinkKey });
    return next;
  });
}

async function memoryCommit(input: {
  storeId: string;
  cardLinkKey: string;
  mode: "increase" | "create";
  inventoryId: string;
  addedQuantity: number;
  item?: InventoryItem;
}): Promise<InventoryItem> {
  if (input.mode === "create") {
    if (!input.item) throw new Error("Missing inventory row");
    const existing = (await dataStore.getInventory(input.storeId)).find(
      (row) => row.cardLinkKey === input.cardLinkKey && row.id !== input.inventoryId && row.status !== "sold" && row.status !== "withdrawn",
    );
    if (existing) throw new Error("This barcode was claimed by another row while the card was being added.");
    await dataStore.saveInventoryItem(input.item);
    return input.item;
  }
  const current = await dataStore.getInventoryItem(input.inventoryId);
  if (!current) throw new Error("That inventory row is gone.");
  const more = Math.max(0, Math.trunc(input.addedQuantity));
  const onHand = Math.max(0, current.quantityOnHand ?? current.quantity ?? 0) + more;
  const next = { ...current, quantity: onHand, quantityOnHand: onHand, quantityAvailable: onHand };
  await dataStore.saveInventoryItem(next);
  return next;
}
