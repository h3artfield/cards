import { counterExpired } from "./counter";
import type { PickupReservation } from "../types";
import { pickupLineKey } from "./shelf-locations";

export type PickupPullCard = {
  orderName: string;
  customerName: string;
  cardName: string;
  quantity: number;
  /** Empty when the inventory row has no shelf spot. */
  shelf: string;
};

/** Orders staff still have to walk the shelf for. */
export function pickupStillToPull(reservation: PickupReservation): boolean {
  if (counterExpired(reservation)) return false;
  if (reservation.status === "active" && !reservation.payOnline) return true;
  return reservation.payOnline === true && reservation.status === "completed" && !reservation.pickedUpAt;
}

/**
 * Cards still to pull, shelf first, so a walk through the shop follows the list.
 * A card that sold on another order is left out. Cards with no shelf come last.
 */
export function pickupPullCards(
  reservations: PickupReservation[],
  locations: Record<string, string>,
  soldElsewhere: Record<string, unknown>,
): PickupPullCard[] {
  const cards: PickupPullCard[] = [];
  for (const reservation of reservations) {
    if (!pickupStillToPull(reservation)) continue;
    for (const line of reservation.lines) {
      if (soldElsewhere[pickupLineKey(reservation.id, line.inventoryItemId)]) continue;
      cards.push({
        orderName: reservation.draftOrderName,
        customerName: reservation.customerName?.trim() || "Online customer",
        cardName: line.displayName,
        quantity: line.quantity,
        shelf: locations[line.inventoryItemId]?.trim() ?? "",
      });
    }
  }
  cards.sort((a, b) => {
    if (!a.shelf && b.shelf) return 1;
    if (a.shelf && !b.shelf) return -1;
    const shelf = a.shelf.localeCompare(b.shelf, undefined, { numeric: true, sensitivity: "base" });
    if (shelf) return shelf;
    const order = a.orderName.localeCompare(b.orderName, undefined, { numeric: true });
    if (order) return order;
    return a.cardName.localeCompare(b.cardName);
  });
  return cards;
}
