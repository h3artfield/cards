import { inventoryEffectiveQuantity, isInventoryAvailable, isInventorySold } from "../inventory/status";
import type { InventoryItem } from "../types";

export type CartCheckoutRequestLine = {
  inventoryItemId: string;
  quantity: number;
  /** The displayed quote is only a precondition. The server always prices the order. */
  expectedPriceCents?: number;
};

// Keep this in sync with the pickup and draft readers’ lineItems(first: 100).
export const MAX_CHECKOUT_LINES = 100;
export const invalidCartMessage =
  "Check the quantities and submit at most " + MAX_CHECKOUT_LINES + " distinct cart lines.";

/** Accept a whole browser cart or reject it. Truncation can silently change an order. */
export function checkoutRequest(items: unknown): CartCheckoutRequestLine[] | null {
  if (!Array.isArray(items) || items.length > MAX_CHECKOUT_LINES) return null;
  const unique = new Set<string>();
  const lines: CartCheckoutRequestLine[] = [];
  for (const item of items) {
    const id = item?.inventoryItemId;
    const quantity = item?.quantity === undefined ? 1 : item.quantity;
    const cents = item?.expectedPriceCents;
    if (
      typeof id !== "string" ||
      !id.trim() ||
      id.includes("/") ||
      unique.has(id) ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 99 ||
      (cents !== undefined && (!Number.isSafeInteger(cents) || cents < 0))
    )
      return null;
    unique.add(id);
    lines.push({ inventoryItemId: id, quantity, expectedPriceCents: cents });
  }
  return lines;
}

export function cartChange(requested: CartCheckoutRequestLine[], validation: CartValidation): string | null {
  const rejected = validation.rejected[0];
  if (rejected)
    return [rejected.displayName, rejected.message, "Review your cart before trying again."]
      .filter(Boolean)
      .join(" · ");
  if (validation.lines.length !== requested.length)
    return "Your cart changed. Review it before trying again.";
  for (const line of validation.lines) {
    if (line.quantity !== line.requestedQuantity) {
      return (
        "Only " +
        line.quantity +
        " of " +
        line.displayName +
        " available. Adjust the quantity before trying again."
      );
    }
    const cents = requested.find((item) => item.inventoryItemId === line.inventoryItemId)?.expectedPriceCents;
    if (cents !== undefined && cents !== Math.round(line.unitPrice * 100)) {
      return (
        line.displayName +
        " is now $" +
        line.unitPrice.toFixed(2) +
        ". Remove it and add it again to accept the new price."
      );
    }
  }
  return null;
}

export type ValidatedCheckoutLine = {
  inventoryItemId: string;
  displayName: string;
  variantId: string;
  quantity: number;
  /** Requested units, when stock forced us to lower the line. */
  requestedQuantity: number;
  unitPrice: number;
};

export type RejectedCheckoutLine = {
  inventoryItemId: string;
  displayName?: string;
  reason: "not_found" | "sold" | "out_of_stock" | "not_listed" | "no_price";
  message: string;
};

export type CartValidation = {
  lines: ValidatedCheckoutLine[];
  rejected: RejectedCheckoutLine[];
  subtotal: number;
};

/**
 * Check a browser cart against live inventory. Rows that are not on Shopify
 * are rejected rather than silently dropped, so the shopper is told to ask
 * staff instead of losing the card at checkout.
 */
export function validateCartForCheckout(
  requested: CartCheckoutRequestLine[],
  inventory: InventoryItem[],
  /** Units already held for someone else's pickup. */
  reserved: Map<string, number> = new Map(),
): CartValidation {
  const byId = new Map(inventory.map((i) => [i.id, i]));
  const lines: ValidatedCheckoutLine[] = [];
  const rejected: RejectedCheckoutLine[] = [];
  const seen = new Set<string>();

  for (const line of requested) {
    const id = line.inventoryItemId;
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const item = byId.get(id);
    if (!item) {
      rejected.push({
        inventoryItemId: id,
        reason: "not_found",
        message: "No longer in this store's inventory.",
      });
      continue;
    }

    if (isInventorySold(item)) {
      rejected.push({
        inventoryItemId: id,
        displayName: item.displayName,
        reason: "sold",
        message: "Just sold.",
      });
      continue;
    }

    const held = reserved.get(id) ?? 0;
    const available = inventoryEffectiveQuantity(item) - held;
    if (!isInventoryAvailable(item) || !Number.isSafeInteger(available) || available <= 0) {
      rejected.push({
        inventoryItemId: id,
        displayName: item.displayName,
        reason: "out_of_stock",
        message: held > 0 ? "Held for another customer's pickup." : "Out of stock.",
      });
      continue;
    }

    const variantId = item.shopifyListing?.variantId;
    if (!variantId?.trim()) {
      rejected.push({
        inventoryItemId: id,
        displayName: item.displayName,
        reason: "not_listed",
        message: "Not available online yet — ask staff to ring it up in store.",
      });
      continue;
    }

    const unitPrice =
      item.shopifyListing?.exportPrice ?? item.listPrice ?? item.tcgMarketPrice ?? item.marketPrice ?? 0;
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      rejected.push({
        inventoryItemId: id,
        displayName: item.displayName,
        reason: "no_price",
        message: "No price on this card — ask staff.",
      });
      continue;
    }

    const requestedQuantity = Math.max(1, Math.trunc(line.quantity) || 1);
    lines.push({
      inventoryItemId: id,
      displayName: item.displayName,
      variantId,
      quantity: Math.min(requestedQuantity, available),
      requestedQuantity,
      unitPrice,
    });
  }

  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);

  return { lines, rejected, subtotal: Math.round(subtotal * 100) / 100 };
}
