import { countOrderCardsProcessed } from "@/lib/order-processing-progress";
import type { StoredOpenOrder } from "@/lib/shop-assistant/load";
import { dataStore } from "@/lib/storage/data-store";

const CLOSED = new Set(["paid", "cancelled"]);
/** More open buybacks than this at once is not a real store; it keeps one question from reading cards without end. */
const MAX_OPEN_ORDERS = 200;

/**
 * This store's open buyback orders with their card counts, for "what's stuck?". Read only. `storeId` comes from
 * the signed-in session's store scope; the loader then keeps only the few fields the lookup may read.
 */
export async function openOrdersFor(storeId: string): Promise<StoredOpenOrder[]> {
  const open = (await dataStore.getOrders(storeId)).filter((order) => !CLOSED.has(order.status)).slice(0, MAX_OPEN_ORDERS);
  return Promise.all(
    open.map(async (order) => {
      const cards = await dataStore.getCardsByOrder(order.id);
      return { ...order, cardCount: cards.length, cardsProcessedCount: countOrderCardsProcessed(cards) } as unknown as StoredOpenOrder;
    }),
  );
}
