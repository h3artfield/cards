import { v4 as uuidv4 } from "uuid";
import { dataStore } from "../storage/data-store";
import { pushShopifyLevelsAfterImport } from "../shopify/sync-inventory-levels";
import { applySaleToQuantities } from "../shopify/sold-detection";
import type { InventoryItem, InventoryRemovalNote } from "../types";
import { withChangeEntries } from "./shelf-row-edit";
import {
  inventoryEffectiveQuantity,
  inventoryEffectiveStatus,
  isCatalogImportItem,
  isInventorySold,
} from "./status";

/**
 * Takes one physical copy off a row. The in-store count goes first, because
 * a pickup is a card in the shop. The last copy is sold out at zero, so a
 * later add can put the next copy back on this same barcode. A row that is
 * already sold, withdrawn, or at zero is left as it is.
 */
export function takeOneCopyOut(
  item: InventoryItem,
  by: string,
  now: string,
): { item: InventoryItem; taken: number } {
  if (isInventorySold(item) || inventoryEffectiveStatus(item) === "withdrawn") {
    return { item, taken: 0 };
  }
  const before = isCatalogImportItem(item) ? inventoryEffectiveQuantity(item) : 1;
  if (before <= 0) return { item, taken: 0 };

  const { item: decremented, remaining } = applySaleToQuantities(item, 1, "in_store");
  const gone = remaining <= 0;
  const next: InventoryItem = gone
    ? {
        ...decremented,
        quantity: 0,
        quantityOnHand: 0,
        quantityAvailable: 0,
        ...(decremented.quantityInStore != null ? { quantityInStore: 0 } : {}),
        ...(decremented.quantityOnline != null ? { quantityOnline: 0 } : {}),
        status: "sold",
      }
    : decremented;
  const after = isCatalogImportItem(next) ? inventoryEffectiveQuantity(next) : 0;
  return {
    item: withChangeEntries(next, [
      {
        at: now,
        field: "quantity",
        from: String(before),
        to: String(after),
        by,
      },
    ]),
    taken: 1,
  };
}

/**
 * Writes the permanent record and, when a copy is still on the row, takes it
 * off. Called after the pickup line is already gone, so the shelf count does
 * not keep a card the clerk said is not there.
 */
export async function recordPickupInventoryRemoval(input: {
  storeId: string;
  inventoryItemId: string;
  cardName: string;
  authorName: string;
  authorStaffId?: string;
  orderId: string;
  orderNumber: string;
  now?: string;
}): Promise<InventoryRemovalNote> {
  const now = input.now ?? new Date().toISOString();
  const item = await dataStore.getInventoryItem(input.inventoryItemId);
  const owned = item && item.storeId === input.storeId ? item : null;
  let taken = 0;
  if (owned) {
    const next = takeOneCopyOut(owned, input.authorName, now);
    taken = next.taken;
    if (next.taken > 0) {
      await dataStore.saveInventoryItem(next.item);
      // A row another open pickup still holds is left alone on Shopify, so that
      // hold is not cleared. The count here is already the lower one.
      await pushShopifyLevelsAfterImport(input.storeId, [next.item]);
    }
  }

  const note: InventoryRemovalNote = {
    id: uuidv4(),
    storeId: input.storeId,
    createdAt: now,
    authorName: input.authorName,
    ...(input.authorStaffId ? { authorStaffId: input.authorStaffId } : {}),
    inventoryItemId: input.inventoryItemId,
    cardName: owned?.displayName?.trim() || input.cardName,
    ...(owned?.setName?.trim() ? { setName: owned.setName.trim() } : {}),
    ...(owned?.cardNumber?.trim() ? { cardNumber: owned.cardNumber.trim() } : {}),
    quantity: taken,
    alreadyGone: taken === 0,
    orderId: input.orderId,
    orderNumber: input.orderNumber,
  };
  return dataStore.appendInventoryRemoval(note);
}
