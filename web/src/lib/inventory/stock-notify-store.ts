import { randomUUID } from "node:crypto";
import { COLLECTIONS } from "../firebase/collections";
import { getAdminFirestore } from "../firebase/admin";
import {
  stockNotifyRequestClosed,
  type StockNotifyCardState,
} from "./stock-notify-match";

export type StockNotifyRequest = {
  id: string;
  customerId: string;
  customerEmail: string;
  storeId: string;
  storeSlug: string;
  cardNames: string[];
  cards: StockNotifyCardState[];
  /** True once every card was emailed and none of those copies are still held. */
  closed: boolean;
  createdAt: string;
  updatedAt?: string;
};

const memoryRequests = new Map<string, StockNotifyRequest>();

function cardsFromNames(names: string[]): StockNotifyCardState[] {
  return names.map((name) => ({ name, holding: false }));
}

function hydrate(raw: Partial<StockNotifyRequest> & { id: string }): StockNotifyRequest {
  const cardNames = (raw.cardNames ?? raw.cards?.map((card) => card.name) ?? [])
    .map((name) => name.trim())
    .filter(Boolean);
  const cards =
    raw.cards && raw.cards.length > 0
      ? raw.cards.map((card) => ({
          name: card.name,
          notifiedAt: card.notifiedAt,
          holding: Boolean(card.holding),
        }))
      : cardsFromNames(cardNames);
  return {
    id: raw.id,
    customerId: raw.customerId ?? "",
    customerEmail: raw.customerEmail ?? "",
    storeId: raw.storeId ?? "",
    storeSlug: raw.storeSlug ?? "",
    cardNames,
    cards,
    closed: Boolean(raw.closed),
    createdAt: raw.createdAt ?? new Date(0).toISOString(),
    updatedAt: raw.updatedAt,
  };
}

export async function createStockNotifyRequest(args: {
  customerId: string;
  customerEmail: string;
  storeId: string;
  storeSlug: string;
  cardNames: string[];
}): Promise<StockNotifyRequest> {
  const uniqueNames = [...new Set(args.cardNames.map((name) => name.trim()).filter(Boolean))];
  const now = new Date().toISOString();
  const record: StockNotifyRequest = {
    id: randomUUID(),
    customerId: args.customerId,
    customerEmail: args.customerEmail,
    storeId: args.storeId,
    storeSlug: args.storeSlug,
    cardNames: uniqueNames,
    cards: cardsFromNames(uniqueNames),
    closed: false,
    createdAt: now,
  };
  memoryRequests.set(record.id, record);
  const db = getAdminFirestore();
  if (db) {
    await db.collection(COLLECTIONS.stockNotifyRequests).doc(record.id).set(record);
  }
  return record;
}

export async function listOpenStockNotifyRequests(): Promise<StockNotifyRequest[]> {
  const db = getAdminFirestore();
  if (!db) {
    return [...memoryRequests.values()].filter((request) => !request.closed);
  }
  const snap = await db.collection(COLLECTIONS.stockNotifyRequests).get();
  return snap.docs
    .map((doc) => hydrate({ id: doc.id, ...(doc.data() as Omit<StockNotifyRequest, "id">) }))
    .filter((request) => !request.closed);
}

export async function saveStockNotifyRequest(request: StockNotifyRequest): Promise<void> {
  const closed = stockNotifyRequestClosed(request.cards);
  const next: StockNotifyRequest = {
    ...request,
    closed,
    updatedAt: new Date().toISOString(),
  };
  memoryRequests.set(next.id, next);
  const db = getAdminFirestore();
  if (db) {
    await db.collection(COLLECTIONS.stockNotifyRequests).doc(next.id).set(next);
  }
}
