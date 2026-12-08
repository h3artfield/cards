import { cancelBuybackSale } from "../processing/complete-buyback";
import { dataStore } from "../storage/data-store";
import type { BuybackOrder, CollectionCard } from "../types";
import { customerCanCancelOrder } from "./customer-can-cancel";

/** Put binder cards from this order back to owned, then mark the order cancelled. */
export async function cancelCustomerOrder(order: BuybackOrder): Promise<BuybackOrder> {
  if (!customerCanCancelOrder(order.status)) {
    throw new Error("This order can no longer be cancelled. Ask the shop.");
  }

  const storeId = order.storeId?.trim();
  if (storeId) {
    const cards = await dataStore.getCollectionCards(storeId, order.customerId);
    const now = new Date().toISOString();
    for (const card of cards) {
      if (card.buybackOrderId !== order.id || card.status !== "sent_to_buyback") continue;
      await dataStore.saveCollectionCard(ownedAgain(card, now));
    }
  }

  const result = await cancelBuybackSale(order, storeId ?? "");
  return result.order;
}

function ownedAgain(card: CollectionCard, now: string): CollectionCard {
  const next: CollectionCard = { ...card, status: "owned", updatedAt: now };
  delete next.buybackOrderId;
  delete next.buybackCardId;
  delete next.sentToBuybackAt;
  return next;
}
