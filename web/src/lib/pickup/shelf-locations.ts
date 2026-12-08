import type { InventoryItem, PickupReservation } from "../types";

const toPull = (r: PickupReservation) =>
  r.status === "active" || (r.payOnline === true && r.status === "completed" && !r.pickedUpAt);

export type SoldElsewhere = { soldAt: string; orderId?: string; channel?: string };

/** Key for {@link pickupLinesSoldElsewhere}: one reserved line of one reservation. */
export const pickupLineKey = (reservationId: string, inventoryItemId: string) =>
  `${reservationId}:${inventoryItemId}`;

/**
 * Reserved cards that sold on some other order after the hold was placed, so
 * they are no longer there to hand over. Shopify POS can ring up a card a
 * pickup draft is holding; the pickup must not keep promising it.
 */
export function pickupLinesSoldElsewhere(
  reservations: PickupReservation[],
  inventory: Pick<InventoryItem, "id" | "storeId" | "quantity" | "soldAt" | "soldOrderId" | "soldChannel">[],
  storeId: string,
): Record<string, SoldElsewhere> {
  const byId = new Map(inventory.filter((i) => i.storeId === storeId).map((i) => [i.id, i]));
  const out: Record<string, SoldElsewhere> = {};
  for (const r of reservations) {
    if (r.storeId !== storeId || !toPull(r)) continue;
    const ownOrder = r.shopifyOrderId?.match(/(\d+)$/)?.[1];
    for (const line of r.lines) {
      const item = byId.get(line.inventoryItemId);
      if (!item?.soldAt || (item.quantity ?? 0) >= line.quantity) continue;
      if (Date.parse(item.soldAt) <= Date.parse(r.createdAt)) continue;
      if (ownOrder && item.soldOrderId === ownOrder) continue;
      out[pickupLineKey(r.id, line.inventoryItemId)] = {
        soldAt: item.soldAt,
        orderId: item.soldOrderId,
        channel: item.soldChannel,
      };
    }
  }
  return out;
}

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
    if (r.storeId !== storeId || !toPull(r)) continue;
    for (const line of r.lines) wanted.add(line.inventoryItemId);
  }
  const locations: Record<string, string> = {};
  for (const item of inventory) {
    const where = item.shelfLocation?.trim();
    if (where && item.storeId === storeId && wanted.has(item.id)) locations[item.id] = where;
  }
  return locations;
}
