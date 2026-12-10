import { v4 as uuidv4 } from "uuid";
import type { PickupMissingNote } from "../types";

/** Shopify refused to edit the order. The same connection is used for every sign-in. */
export function pickupMissingDeniedMessage(message: string): string | null {
  if (/write_orders|write_order_edits|write access|access denied|required access|not approved to access/i.test(message)) {
    return "Shopify did not allow the order to be edited. The card is still on the order. Every sign-in uses the same Shopify connection.";
  }
  return null;
}

export function pickupMissingNote(input: {
  storeId: string;
  authorName: string;
  authorStaffId?: string;
  inventoryItemId: string;
  cardName: string;
  orderId: string;
  orderNumber: string;
  disposition: PickupMissingNote["disposition"];
  now?: string;
}): PickupMissingNote {
  return {
    id: uuidv4(),
    storeId: input.storeId,
    createdAt: input.now ?? new Date().toISOString(),
    authorName: input.authorName,
    ...(input.authorStaffId ? { authorStaffId: input.authorStaffId } : {}),
    inventoryItemId: input.inventoryItemId,
    cardName: input.cardName,
    orderId: input.orderId,
    orderNumber: input.orderNumber,
    disposition: input.disposition,
  };
}
