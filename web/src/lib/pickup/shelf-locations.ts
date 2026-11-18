import type { InventoryItem, PickupReservation } from "../types";

/**
 * Where each reserved card is on the shelf, so the clerk can pull a pickup
 * without looking every card up. Keyed by inventory row id. Read from
 * inventory when the list is shown, not stored on the reservation: a card that
 * was moved since it was reserved shows where it is now.
 *
 * Only rows of this store are read, and only for reservations still to be
 * pulled (waiting, or paid online and not yet handed over).
 */
export function pickupShelfLocations(
  reservations: PickupReservation[],
  inventory: Pick<InventoryItem, "id" | "storeId" | "shelfLocation">[],
  storeId: string,
): Record<string, string> {
  const wanted = new Set<string>();
  for (const r of reservations) {
    const toPull = r.status === "active" || (r.payOnline === true && r.status === "completed" && !r.pickedUpAt);
    if (r.storeId !== storeId || !toPull) continue;
    for (const line of r.lines) wanted.add(line.inventoryItemId);
  }
  const locations: Record<string, string> = {};
  for (const item of inventory) {
    const where = item.shelfLocation?.trim();
    if (where && item.storeId === storeId && wanted.has(item.id)) locations[item.id] = where;
  }
  return locations;
}
