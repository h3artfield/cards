import type { PickupReservation } from "../types";

/**
 * Text the Shopify kiosk scan gun should type into search.
 * The cart treats a scan as a product barcode, so the QR carries the same
 * customer name staff already type to bring the order up.
 */
export function shopifyKioskScanText(
  reservation: Pick<PickupReservation, "customerName" | "draftOrderName" | "customerEmail" | "customerPhone">,
): string {
  const name = reservation.customerName?.trim() ?? "";
  if (name && name.toLowerCase() !== "online customer") return name;
  const email = reservation.customerEmail?.trim() ?? "";
  if (email) return email;
  const phone = reservation.customerPhone?.trim() ?? "";
  if (phone) return phone;
  return reservation.draftOrderName.replace(/^#/, "").trim();
}
