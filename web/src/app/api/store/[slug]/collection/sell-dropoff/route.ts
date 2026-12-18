import { NextRequest, NextResponse } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { customerCanSubmit } from "@/lib/auth/customer-auth";
import { requireCustomerAtStore } from "@/lib/auth/customer-store-binding";
import { UNIDENTIFIED_COLLECTION_CARD_NAME } from "@/lib/collection/collection-intake";
import { parseDropOffDate, sellArrivalNote } from "@/lib/collection/sell-dropoff-date";
import {
  quoteCollectionSellOffer,
  sellOfferSummary,
  type SellOfferQuote,
} from "@/lib/collection/sell-offer";
import { sendSellDropOffEmails } from "@/lib/collection/sell-dropoff-email";
import {
  selectSendableCollectionCards,
  submitCollectionSellOrder,
} from "@/lib/collection/send-to-buyback";
import { resolveStoreCustomerSettings } from "@/lib/customer-auth-config";
import { dataStore } from "@/lib/storage/data-store";
import type { CollectionCard } from "@/lib/types";

function stillNeedsPrinting(card: CollectionCard): boolean {
  return (
    Boolean(card.needsReview) || card.displayName === UNIDENTIFIED_COLLECTION_CARD_NAME
  );
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const context = await requireCustomerAtStore(req, slug);
    if (context instanceof NextResponse) return context;

    const settings = resolveStoreCustomerSettings(context.store);
    if (!customerCanSubmit(context.customer, settings.emailVerificationMode)) {
      return jsonError("Verify your email before sending cards to the store", 403);
    }

    const body = (await req.json().catch(() => ({}))) as {
      cardIds?: unknown;
      date?: unknown;
    };
    const cardIds = Array.isArray(body.cardIds)
      ? body.cardIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : [];
    if (!cardIds.length) return jsonError("Select at least one card");
    if (cardIds.length > 200) return jsonError("Sell up to 200 cards at a time");

    const when = parseDropOffDate(typeof body.date === "string" ? body.date : "");
    if (!when.ok) return jsonError(when.message);

    const cards = await dataStore.getCollectionCards(context.store.id, context.customer.id);
    const { sendable, skipped } = selectSendableCollectionCards(cards, cardIds, {
      storeId: context.store.id,
      customerId: context.customer.id,
    });
    if (!sendable.length) {
      return jsonError("Those cards are not in your binder anymore.");
    }
    if (sendable.some(stillNeedsPrinting)) {
      return jsonError("Pick a printing for every card, or remove the ones we couldn't match.");
    }

    let quote: SellOfferQuote | null = null;
    try {
      quote = await quoteCollectionSellOffer(sendable);
    } catch (err) {
      console.error("[sell-dropoff] price estimate failed:", err);
    }
    const arrival = quote
      ? `${sellArrivalNote(when.label)} ${sellOfferSummary(quote)}`
      : sellArrivalNote(when.label);

    const result = await submitCollectionSellOrder({
      store: context.store,
      customer: context.customer,
      cardIds: sendable.map((card) => card.id),
      dropOffDate: when.iso,
      arrivalNote: arrival,
    });

    let customerSent = false;
    let storeSent = false;
    try {
      const mailed = await sendSellDropOffEmails({
        storeId: context.store.id,
        storeName: context.store.storeName,
        ownerEmail: context.store.ownerEmail,
        customer: context.customer,
        whenLabel: when.label,
        cards: sendable,
        ...(quote ? { quote } : {}),
      });
      customerSent = mailed.customerSent;
      storeSent = mailed.storeSent;
    } catch (err) {
      console.error("[sell-dropoff] order saved but email failed:", err);
    }

    return jsonOk(
      {
        order: result.order,
        date: when.iso,
        label: when.label,
        cardCount: sendable.length,
        skipped: skipped.length,
        customerSent,
        storeSent,
      },
      201,
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
