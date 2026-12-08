import type { OrderStatus } from "../types";

/** The customer can cancel until the shop starts working the order. */
const CANCELLABLE = new Set<OrderStatus>(["draft", "scanning", "submitted", "under_review"]);

export function customerCanCancelOrder(status: OrderStatus): boolean {
  return CANCELLABLE.has(status);
}
