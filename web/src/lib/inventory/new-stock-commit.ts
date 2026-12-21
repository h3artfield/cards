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
 * An empty or withdrawn row does not keep the barcode. A sold row does, so the
 * next copy restocks it. A missing row does not block a new one.
 */
export function claimedRowBlocksNewStock(row: InventoryItem | null): boolean {
  if (!row) return false;
  const status = row.status ?? "on_hand";
  if (status === "withdrawn") return false;
  if (status === "sold") return true;
  const qty = row.quantityAvailable ?? row.quantityOnHand ?? row.quantity ?? 0;
  return qty > 0;
}

/** Drop the barcode claim when it still points at this row. */
export async function releaseStockClaim(storeId: string, cardLinkKey: string, inventoryId: string): Promise<void> {
  const key = cardLinkKey.trim();
  if (!key) return;
  if (!isAdminConfigured()) return;
  const db = requireFirestore();
  const ref = db.collection(COLLECTIONS.inventoryStockClaims).doc(claimId(storeId, key));
  const snap = await ref.get();
  if (!snap.exists) return;
  if (String(snap.data()?.inventoryId ?? "") !== inventoryId) return;
  await ref.delete();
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
      const other = await tx.get(db.collection(COLLECTIONS.inventory).doc(claimedId));
      const claimed = other.exists ? (other.data() as InventoryItem) : null;
      if (claimedRowBlocksNewStock(claimed)) {
        throw new Error("This barcode was claimed by another row while the card was being added.");
      }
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
    const wasSold = current.status === "sold";
    const next: InventoryItem = {
      ...current,
      quantity: onHand,
      quantityOnHand: onHand,
      quantityAvailable: onHand,
      status: wasSold ? (current.shopifyListing ? "listed" : "on_hand") : current.status,
    };
    tx.set(itemRef, forFirestore(next), { merge: true });
    tx.set(claimRef, { inventoryId: input.inventoryId, storeId: input.storeId, cardLinkKey: input.cardLinkKey });
    return next;
  }).then(async (saved) => {
    if (input.mode !== "increase" || !saved.soldAt) return saved;
    await dataStore.clearInventoryShopifySale(saved.id);
    const cleared: InventoryItem = { ...saved };
    delete cleared.soldAt;
    delete cleared.soldChannel;
    delete cleared.soldPrice;
    delete cleared.soldOrderId;
    delete cleared.soldLineItemId;
    return cleared;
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
      (row) => row.cardLinkKey === input.cardLinkKey && row.id !== input.inventoryId && claimedRowBlocksNewStock(row),
    );
    if (existing) throw new Error("This barcode was claimed by another row while the card was being added.");
    await dataStore.saveInventoryItem(input.item);
    return input.item;
  }
  const current = await dataStore.getInventoryItem(input.inventoryId);
  if (!current) throw new Error("That inventory row is gone.");
  const more = Math.max(0, Math.trunc(input.addedQuantity));
  const onHand = Math.max(0, current.quantityOnHand ?? current.quantity ?? 0) + more;
  const wasSold = current.status === "sold";
  const next: InventoryItem = {
    ...current,
    quantity: onHand,
    quantityOnHand: onHand,
    quantityAvailable: onHand,
    status: wasSold ? (current.shopifyListing ? "listed" : "on_hand") : current.status,
  };
  if (wasSold) {
    delete next.soldAt;
    delete next.soldChannel;
    delete next.soldPrice;
    delete next.soldOrderId;
    delete next.soldLineItemId;
  }
  await dataStore.saveInventoryItem(next);
  return next;
}
