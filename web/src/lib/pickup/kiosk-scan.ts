import type { PickupReservation } from "../types";

/**
 * Text the Shopify kiosk scan gun should type into Orders search.
 * Staff tap Orders, tap search, then scan. POS finds the order by this number.
 */
export function shopifyKioskScanText(
  reservation: Pick<PickupReservation, "draftOrderName">,
): string {
  return reservation.draftOrderName.trim().replace(/^#/, "").trim();
}
