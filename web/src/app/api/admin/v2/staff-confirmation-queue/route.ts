import { NextRequest } from "next/server";
import { dataStore } from "@/lib/storage/data-store";
import { requireAdminSession } from "@/lib/admin-auth";
import { jsonOk, handleRouteError } from "@/lib/api-utils";
import {
  buildStaffConfirmationQueue,
  buildStaffConfirmationQueueItem,
} from "@/lib/card-flow-v2/staff-confirmation-queue";
import type { ScannedCard } from "@/lib/types";

async function loadQueueCards(): Promise<{
  cards: ScannedCard[];
  orderNumbers: Record<string, string>;
}> {
  const orders = await dataStore.getOrders();
  const orderNumbers: Record<string, string> = {};
  const cards: ScannedCard[] = [];
  for (const order of orders) {
    orderNumbers[order.id] = order.orderNumber ?? order.id;
    const orderCards = await dataStore.getCardsByOrder(order.id);
    for (const card of orderCards) {
      if (card.cardFlowV2Identity?.suspects.length) {
        cards.push(card);
      }
    }
  }
  return { cards, orderNumbers };
}

export async function GET(req: NextRequest) {
  const auth = requireAdminSession(req);
  if (auth instanceof Response) return auth;

  try {
    const { cards, orderNumbers } = await loadQueueCards();
    const queue = buildStaffConfirmationQueue(cards, orderNumbers);
    return jsonOk({ queue, total: queue.length });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** Dismiss every card currently in the staff confirmation queue (e.g. clear test rows). */
export async function DELETE(req: NextRequest) {
  const auth = requireAdminSession(req);
  if (auth instanceof Response) return auth;

  try {
    const { cards, orderNumbers } = await loadQueueCards();
    const now = new Date().toISOString();
    let cleared = 0;
    for (const card of cards) {
      if (!buildStaffConfirmationQueueItem(card, orderNumbers[card.orderId])) continue;
      await dataStore.saveCard({
        ...card,
        staffConfirmationQueueDismissedAt: now,
      });
      cleared += 1;
    }
    return jsonOk({ cleared });
  } catch (err) {
    return handleRouteError(err);
  }
}
