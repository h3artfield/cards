import { inventoryEffectiveQuantity, isInventoryAvailable } from "../inventory/status";
import type { InventoryItem, PickupReservation, StoreSettings } from "../types";

export function supportsCounterPickup(store: Pick<StoreSettings, "id" | "posProvider" | "shopifyIntegration">) {
  return Boolean(store.id && store.id !== "the-game-lodge" && !store.shopifyIntegration?.enabled &&
    ["square", "clover", "other", "standalone"].includes(store.posProvider ?? ""));
}

export function counterExpired(
  hold: Pick<PickupReservation, "fulfillment" | "status" | "reserveUntil">,
  now = Date.now(),
) {
  return hold.fulfillment === "counter" && hold.status === "active" && Date.parse(hold.reserveUntil) <= now;
}

/** A customer-facing snapshot only. Never persist it over physical stock. */
export function counterStock(item: InventoryItem, holds: ReadonlyMap<string, number>): InventoryItem {
  const available = isInventoryAvailable(item)
    ? Math.max(0, inventoryEffectiveQuantity(item) - (holds.get(item.id) ?? 0))
    : 0;
  return {
    ...item,
    quantityAvailable: available, quantityInStore: available, quantityOnline: 0,
    quantityReserved: undefined, quantityCommitted: undefined, quantityDamaged: undefined,
    ...(available === 0 ? { status: "sold" as const } : {}),
  };
}
