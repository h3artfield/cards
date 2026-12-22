import { counterExpired } from "./counter";
import { inferInventoryFinish, inventoryFinishBadgeLabel } from "../inventory/inventory-finish-v1";
import { shelfConditionGrade } from "../inventory/shelf-row-edit";
import type { InventoryItem, PickupReservation } from "../types";
import { pickupLineKey } from "./shelf-locations";

export type PickupPullDetail = {
  condition: string;
  finish: string;
  setName: string;
  cardNumber: string;
  language: string;
  rarity: string;
};

export type PickupPullCard = {
  orderName: string;
  customerName: string;
  cardName: string;
  quantity: number;
  /** Empty when the inventory row has no shelf spot. */
  shelf: string;
  condition: string;
  finish: string;
  setName: string;
  cardNumber: string;
  language: string;
  rarity: string;
};

const LANGUAGE = /\s+-\s+(Japanese|Chinese|Korean|German|French|Italian|Spanish|Portuguese|Russian)\s*$/i;

/** Printing details a clerk needs when two copies share a name. */
export function pickupPullDetail(item: Pick<InventoryItem, "tcgplayerCondition" | "condition" | "productName" | "displayName" | "rarity" | "setName" | "cardNumber">): PickupPullDetail {
  const raw = item.tcgplayerCondition?.trim() ?? "";
  const language = raw.match(LANGUAGE)?.[1] ?? "";
  return {
    condition: shelfConditionGrade(item),
    finish: inventoryFinishBadgeLabel(inferInventoryFinish(item)) ?? "Non-foil",
    setName: item.setName?.trim() ?? "",
    cardNumber: item.cardNumber?.trim() ?? "",
    language,
    rarity: item.rarity?.trim() ?? "",
  };
}

export function pickupPullDetails(
  reservations: PickupReservation[],
  inventory: Array<Pick<InventoryItem, "id" | "storeId" | "tcgplayerCondition" | "condition" | "productName" | "displayName" | "rarity" | "setName" | "cardNumber">>,
  storeId: string,
): Record<string, PickupPullDetail> {
  const wanted = new Set<string>();
  for (const reservation of reservations) {
    if (reservation.storeId !== storeId || !pickupStillToPull(reservation)) continue;
    for (const line of reservation.lines) wanted.add(line.inventoryItemId);
  }
  const details: Record<string, PickupPullDetail> = {};
  for (const item of inventory) {
    if (item.storeId === storeId && wanted.has(item.id)) details[item.id] = pickupPullDetail(item);
  }
  return details;
}

/** The line under the card name: condition, finish, set, number, language, rarity. */
export function pickupPullDetailLine(card: Pick<PickupPullCard, "condition" | "finish" | "setName" | "cardNumber" | "language" | "rarity">): string {
  return [
    card.condition,
    card.finish,
    card.setName,
    card.cardNumber ? `#${card.cardNumber.replace(/^#/, "")}` : "",
    card.language,
    card.rarity,
  ]
    .filter(Boolean)
    .join(" · ");
}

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
  details: Record<string, PickupPullDetail> = {},
): PickupPullCard[] {
  const cards: PickupPullCard[] = [];
  for (const reservation of reservations) {
    if (!pickupStillToPull(reservation)) continue;
    for (const line of reservation.lines) {
      if (soldElsewhere[pickupLineKey(reservation.id, line.inventoryItemId)]) continue;
      const detail = details[line.inventoryItemId];
      cards.push({
        orderName: reservation.draftOrderName,
        customerName: reservation.customerName?.trim() || "Online customer",
        cardName: line.displayName,
        quantity: line.quantity,
        shelf: locations[line.inventoryItemId]?.trim() ?? "",
        condition: detail?.condition ?? "",
        finish: detail?.finish ?? "",
        setName: detail?.setName ?? "",
        cardNumber: detail?.cardNumber ?? "",
        language: detail?.language ?? "",
        rarity: detail?.rarity ?? "",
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
