import { shopifyKioskScanText } from "./kiosk-scan";
import type { PickupReservation } from "../types";

export type PickupCardQr = {
  url: string;
  payload?: string;
  caption: string;
  title: string;
};

/**
 * One QR on the pickup card. Before the cards are pulled it opens the pull
 * list on a phone. After Order pulled it types the Shopify order number.
 */
export function pickupCardQr(input: {
  pulled: boolean;
  pullUrl?: string;
  shopifyUrl?: string | null;
  reservation: Pick<PickupReservation, "draftOrderName">;
}): PickupCardQr | null {
  const pullUrl = input.pullUrl?.trim();
  const shopifyUrl = input.shopifyUrl?.trim();

  if (!input.pulled && pullUrl) {
    return {
      url: pullUrl,
      caption: "Scan to pull",
      title: "Scan to open this order's cards on a phone",
    };
  }

  if (shopifyUrl) {
    return {
      url: shopifyUrl,
      payload: shopifyKioskScanText(input.reservation),
      caption: "Scan in Orders search",
      title: "Tap Orders on the Shopify kiosk, tap search, then scan to find this order",
    };
  }

  if (pullUrl) {
    return {
      url: pullUrl,
      caption: "Scan to pull",
      title: "Scan to open this order's cards on a phone",
    };
  }

  return null;
}
