import { NextRequest, NextResponse } from "next/server";
import { jsonOk, handleRouteError } from "@/lib/api-utils";
import { requireCustomerAtStore } from "@/lib/auth/customer-store-binding";
import { loadCollectionValue } from "@/lib/collection/collection-card-price";
import { parseCollectionGame } from "@/lib/collection/collection-game";
import { cardMatchesCollectionGame, isVerifiedBinderCard } from "@/lib/collection/collection-binder";
import { collectionCardQuantity } from "@/lib/collection/owned-index";
import type { CollectionCard } from "@/lib/types";
import type { CollectionGame } from "@/lib/collection/collection-game";
import type { CollectionValuePayload } from "@/lib/collection/collection-price";
import {
  binderValueFingerprint,
  readBinderValueCache,
  writeBinderValueCache,
} from "@/lib/collection/collection-value-cache";
import { dataStore } from "@/lib/storage/data-store";

/** A saved total this fresh is what the binder shows. A live check waits. */
const BINDER_VALUE_FRESH_MS = 6 * 60 * 60 * 1000;

const valueJobs = new Map<string, Promise<CollectionValuePayload>>();

/**
 * A failed market check used to erase a card's price and pull the binder total
 * down by hundreds of dollars, then the next check put it back. A card that
 * already has a price keeps it until a new check actually returns one.
 */
function keepLastKnownPrices(
  fresh: CollectionValuePayload,
  previous: CollectionValuePayload | null,
  cards: CollectionCard[],
  game: CollectionGame,
): CollectionValuePayload {
  const lines = new Map((fresh.lines ?? []).map((line) => [line.id, line.price]));
  for (const line of previous?.lines ?? []) {
    if (line.price > 0 && !lines.has(line.id)) lines.set(line.id, line.price);
  }
  let tcgLowTotal = 0;
  let pricedCards = 0;
  for (const card of cards) {
    if (!isVerifiedBinderCard(card) || !cardMatchesCollectionGame(card, game)) continue;
    const unit = lines.get(card.id);
    if (unit == null || !(unit > 0)) continue;
    tcgLowTotal += unit * collectionCardQuantity(card);
    pricedCards += 1;
  }
  return {
    ...fresh,
    tcgLowTotal: pricedCards > 0 ? Math.round(tcgLowTotal * 100) / 100 : undefined,
    pricedCards,
    lines: [...lines].map(([id, price]) => ({ id, price })),
  };
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const context = await requireCustomerAtStore(req, slug);
    if (context instanceof NextResponse) return context;

    const game = parseCollectionGame(req.nextUrl.searchParams.get("game"));
    const recheck = req.nextUrl.searchParams.get("recheck") === "1";
    const cards = await dataStore.getCollectionCards(
      context.store.id,
      context.customer.id,
    );
    const fingerprint = binderValueFingerprint(cards, game);
    const saved = await readBinderValueCache(context.store.id, context.customer.id, game);
    const savedAge = saved ? Date.now() - Date.parse(saved.checkedAt) : Number.POSITIVE_INFINITY;
    const savedFresh =
      saved?.fingerprint === fingerprint &&
      Number.isFinite(savedAge) &&
      savedAge >= 0 &&
      savedAge < BINDER_VALUE_FRESH_MS;
    if (saved && saved.fingerprint === fingerprint && (!recheck || savedFresh)) {
      return jsonOk({ ...saved.payload, cached: true, checkedAt: saved.checkedAt });
    }

    const jobKey = `${context.store.id}:${context.customer.id}:${game}:${fingerprint}`;
    let job = valueJobs.get(jobKey);
    if (!job) {
      job = loadCollectionValue({ cards, game }).finally(() => {
        valueJobs.delete(jobKey);
      });
      valueJobs.set(jobKey, job);
    }
    const fresh = await job;
    const previous =
      (await readBinderValueCache(context.store.id, context.customer.id, game))?.payload ?? null;
    const payload = keepLastKnownPrices(fresh, previous, cards, game);
    const checkedAt = new Date().toISOString();
    const latest = await dataStore.getCollectionCards(context.store.id, context.customer.id);
    if (binderValueFingerprint(latest, game) === fingerprint) {
      await writeBinderValueCache(context.store.id, context.customer.id, game, {
        fingerprint,
        checkedAt,
        payload,
      });
    }
    return jsonOk({ ...payload, cached: false, checkedAt });
  } catch (err) {
    return handleRouteError(err);
  }
}
