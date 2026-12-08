import { createHash } from "node:crypto";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { forFirestore } from "@/lib/firebase/for-firestore";
import type { CollectionCard } from "@/lib/types";
import { cardMatchesCollectionGame, isVerifiedBinderCard } from "./collection-binder";
import type { CollectionGame } from "./collection-game";
import type { CollectionValuePayload } from "./collection-price";
import { collectionCardQuantity } from "./owned-index";

export type BinderValueCacheRecord = {
  fingerprint: string;
  checkedAt: string;
  payload: CollectionValuePayload;
};

const memory = new Map<string, BinderValueCacheRecord>();

function cacheKey(storeId: string, customerId: string, game: CollectionGame): string {
  return `${storeId}\n${customerId}\n${game}`;
}

function docId(storeId: string, customerId: string, game: CollectionGame): string {
  return createHash("sha256").update(cacheKey(storeId, customerId, game)).digest("hex");
}

/**
 * Same binder contents always hash the same, in any card order.
 * A new copy, printing, condition, or finish is a different binder.
 */
export function binderValueFingerprint(
  cards: readonly CollectionCard[],
  game: CollectionGame,
): string {
  const rows = cards
    .filter((card) => isVerifiedBinderCard(card) && cardMatchesCollectionGame(card, game))
    .map((card) =>
      [
        card.id,
        collectionCardQuantity(card),
        card.conditionEstimate ?? "",
        card.finish ?? "",
        card.scryfallId ?? "",
        card.oracleId ?? "",
        card.displayName,
      ].join("\t"),
    )
    .sort();
  return createHash("sha256").update(rows.join("\n")).digest("hex");
}

export async function readBinderValueCache(
  storeId: string,
  customerId: string,
  game: CollectionGame,
): Promise<BinderValueCacheRecord | null> {
  const key = cacheKey(storeId, customerId, game);
  try {
    const db = getAdminFirestore();
    if (!db) return memory.get(key) ?? null;
    const snap = await db.collection(COLLECTIONS.collectionValueCache).doc(docId(storeId, customerId, game)).get();
    if (!snap.exists) return null;
    const data = snap.data() as BinderValueCacheRecord | undefined;
    if (!data?.fingerprint || !data.payload) return null;
    return data;
  } catch {
    return memory.get(key) ?? null;
  }
}

export async function writeBinderValueCache(
  storeId: string,
  customerId: string,
  game: CollectionGame,
  record: BinderValueCacheRecord,
): Promise<void> {
  const key = cacheKey(storeId, customerId, game);
  memory.set(key, record);
  try {
    const db = getAdminFirestore();
    if (!db) return;
    await db
      .collection(COLLECTIONS.collectionValueCache)
      .doc(docId(storeId, customerId, game))
      .set(forFirestore(record));
  } catch {
    /* The live total still returns. The next visit just prices again. */
  }
}
