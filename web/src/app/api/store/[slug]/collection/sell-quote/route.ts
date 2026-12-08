import { NextRequest, NextResponse } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { requireCustomerAtStore } from "@/lib/auth/customer-store-binding";
import { quoteCollectionSellOffer } from "@/lib/collection/sell-offer";
import { readBinderValueCache } from "@/lib/collection/collection-value-cache";
import { selectSendableCollectionCards } from "@/lib/collection/send-to-buyback";
import { dataStore } from "@/lib/storage/data-store";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const context = await requireCustomerAtStore(req, slug);
    if (context instanceof NextResponse) return context;

    const body = (await req.json().catch(() => ({}))) as { cardIds?: unknown };
    const cardIds = Array.isArray(body.cardIds)
      ? body.cardIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : [];
    if (!cardIds.length) return jsonError("Select at least one card");
    if (cardIds.length > 200) return jsonError("Price up to 200 cards at a time");

    const cards = await dataStore.getCollectionCards(context.store.id, context.customer.id);
    const { sendable } = selectSendableCollectionCards(cards, cardIds, {
      storeId: context.store.id,
      customerId: context.customer.id,
    });
    const saved = await readBinderValueCache(context.store.id, context.customer.id, "magic");
    const known = new Map<string, number>();
    for (const line of saved?.payload.lines ?? []) {
      if (line.price > 0) known.set(line.id, line.price);
    }
    const quote = await quoteCollectionSellOffer(sendable, known);
    return jsonOk({ quote });
  } catch (err) {
    return handleRouteError(err);
  }
}
