import { randomUUID } from "node:crypto";
import { invalidateStoreInventoryCache } from "../deck-builder/store-inventory-cache";
import { inventoryEffectiveQuantity, isInventoryAvailable, isCatalogImportItem } from "../inventory/status";
import { applySaleToQuantities } from "../shopify/sold-detection";
import { dataStore } from "../storage/data-store";
import type { CartCheckoutRequestLine } from "../store-inventory/validate-cart";
import { duplicateHandoffMessage } from "../store-inventory/cart-handoff";
import type { PickupReservation, PickupReservationLine, StoreSettings } from "../types";
import { confirmPickup, singleMailbox } from "./confirmation-email";
import { counterExpired, supportsCounterPickup } from "./counter";

export class CounterPickupError extends Error {}

function held(active: PickupReservation[], id: string, except?: string) {
  return active.reduce((sum, row) => {
    if (row.id === except || counterExpired(row)) return sum;
    return sum + row.lines.reduce((count, line) =>
      count + (line.inventoryItemId === id ? line.quantity : 0), 0);
  }, 0);
}

/** No register calls. Holds live only in the pickup ledger until staff record handoff. */
export async function createCounterPickup(input: {
  store: StoreSettings;
  customerId?: string;
  contact: { firstName: string; lastName: string; email: string; phone?: string };
  requested: CartCheckoutRequestLine[];
  days: number;
  maximum: number;
}) {
  const { store, customerId, contact, requested } = input;
  const id = randomUUID();
  const email = singleMailbox(contact.email);
  if (!email) throw new CounterPickupError("Enter a valid pickup email.");
  const keys = requested.map(line => line.inventoryItemId);
  if (!keys.length || new Set(keys).size !== keys.length) throw new CounterPickupError("Check the items in your cart.");
  const reservation = await dataStore.transactCounterPickup(store.id, id, keys, (settings, current, items, active) => {
    if (current || !supportsCounterPickup(settings)) throw new CounterPickupError("Refresh the shop before reserving.");
    const mine = active.filter(r => !counterExpired(r) &&
      ((customerId && r.customerId === customerId) || r.customerEmail?.toLowerCase() === email.toLowerCase()));
    if (mine.some(hold => Date.now() - Date.parse(hold.createdAt) < 120_000 &&
      hold.lines.length === requested.length && requested.every(item => hold.lines.some(line =>
        line.inventoryItemId === item.inventoryItemId && line.quantity === item.quantity))))
      throw new CounterPickupError(duplicateHandoffMessage);
    if (mine.length >= input.maximum) throw new CounterPickupError("Please pick up your existing orders before reserving more.");
    const lines: PickupReservationLine[] = requested.map(({ inventoryItemId, quantity, expectedPriceCents }) => {
      const item = items.find(row => row.id === inventoryItemId);
      if (!item || !isInventoryAvailable(item)) throw new CounterPickupError("A card is no longer available. Refresh the cart.");
      const available = inventoryEffectiveQuantity(item) - held(active, item.id);
      if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > available) {
        throw new CounterPickupError("The requested quantity is no longer available. Refresh the cart.");
      }
      const unitPrice = item.listPrice;
      if (!unitPrice || !Number.isFinite(unitPrice) || unitPrice <= 0) throw new CounterPickupError("A card needs a price. Ask staff.");
      if (expectedPriceCents !== undefined && Math.round(unitPrice * 100) !== expectedPriceCents)
        throw new CounterPickupError(item.displayName + " is now $" + unitPrice.toFixed(2) + ". Remove it and add it again to accept the new price.");
      return { inventoryItemId, quantity, displayName: item.displayName, unitPrice };
    });
    const now = new Date();
    return { reservation: {
      id, storeId: store.id, fulfillment: "counter", status: "active",
      customerId, customerEmail: email, customerPhone: contact.phone,
      customerName: [contact.firstName, contact.lastName].join(" ").trim(),
      draftOrderName: "P-" + id.slice(0, 8).toUpperCase(),
      lines,
      subtotal: lines.reduce((sum, line) => sum + Math.round(line.unitPrice * 100) * line.quantity, 0) / 100,
      reserveUntil: new Date(now.getTime() + input.days * 86400000).toISOString(),
      createdAt: now.toISOString(), updatedAt: now.toISOString(),
    } };
  });
  invalidateStoreInventoryCache(store.id);
  // A mail failure must never turn an accepted hold into another checkout attempt.
  try {
    const mailed = await confirmPickup(store, reservation, false);
    return await dataStore.transactCounterPickup(store.id, id, [], (_, latest) => {
      if (!latest || latest.storeId !== store.id || latest.fulfillment !== "counter") throw new Error();
      return { reservation: {
        ...latest, confirmationDelivery: mailed.confirmationDelivery,
        confirmationEmailSentAt: mailed.confirmationEmailSentAt,
      } };
    });
  } catch {
    console.warn("[pickup] Counter hold saved but notification state unavailable.");
    return reservation;
  }
}

export async function settleCounterPickup(row: PickupReservation, action: "complete" | "cancel" | "expire") {
  const keys = action === "complete" ? row.lines.map(line => line.inventoryItemId) : [];
  const result = await dataStore.transactCounterPickup(row.storeId, row.id, keys, (store, current, items, active) => {
    if (!current || current.storeId !== store.id || current.fulfillment !== "counter") throw new CounterPickupError("Hold not found.");
    if (current.status !== "active") return { reservation: current };
    const now = new Date().toISOString();
    if (counterExpired(current)) {
      return { reservation: { ...current, status: "expired", releasedAt: now, updatedAt: now } };
    }
    if (action === "expire") return { reservation: current };
    if (action === "cancel") {
      return { reservation: { ...current, status: "cancelled", releasedAt: now, updatedAt: now } };
    }
    if (!supportsCounterPickup(store)) throw new CounterPickupError("The store changed checkout systems. Reconcile this hold before closing it.");
    const changes = current.lines.map(line => {
      const item = items.find(i => i.id === line.inventoryItemId);
      if (!item || !isInventoryAvailable(item) ||
          inventoryEffectiveQuantity(item) - held(active, item.id, current.id) < line.quantity) {
        throw new CounterPickupError("Stock changed. Check the held cards before handoff.");
      }
      const sale = applySaleToQuantities(item, line.quantity, "in_store");
      return sale.remaining > 0 || (isCatalogImportItem(item) && (sale.item.quantityOnHand ?? sale.item.quantity ?? 0) > 0) ? sale.item : { ...sale.item, status: "sold" as const, soldAt: now };
    });
    return { reservation: {
      ...current, status: "completed", completedAt: now, pickedUpAt: now, updatedAt: now,
    }, changes };
  });
  invalidateStoreInventoryCache(row.storeId);
  return result;
}
