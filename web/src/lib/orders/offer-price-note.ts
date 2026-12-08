import { v4 as uuidv4 } from "uuid";
import type { OfferPriceNote, ScannedCard } from "../types";

export function offerMoneyChanged(before: number | undefined, after: unknown): boolean {
  if (typeof after !== "number" || !Number.isFinite(after)) return false;
  return Math.round((before ?? 0) * 100) !== Math.round(after * 100);
}

export function cardPriceChanged(
  card: ScannedCard,
  update: Partial<ScannedCard>,
): boolean {
  return (
    offerMoneyChanged(card.cashOffer, update.cashOffer) ||
    offerMoneyChanged(card.tradeOffer, update.tradeOffer) ||
    offerMoneyChanged(card.marketPrice, update.marketPrice)
  );
}

export function buildOfferPriceNote(input: {
  storeId: string;
  orderId: string;
  orderNumber: string;
  card?: Pick<ScannedCard, "id" | "cashOffer" | "tradeOffer"> & { name?: string };
  authorName: string;
  authorStaffId?: string;
  note: string;
  cash: number | null;
  credit: number | null;
  now?: string;
}): OfferPriceNote {
  const text = input.note.trim();
  return {
    id: uuidv4(),
    storeId: input.storeId,
    orderId: input.orderId,
    orderNumber: input.orderNumber,
    ...(input.card
      ? { cardId: input.card.id, ...(input.card.name ? { cardName: input.card.name } : {}) }
      : {}),
    authorName: input.authorName.trim(),
    ...(input.authorStaffId ? { authorStaffId: input.authorStaffId } : {}),
    createdAt: input.now ?? new Date().toISOString(),
    note: text,
    previousCash: input.card?.cashOffer ?? null,
    previousCredit: input.card?.tradeOffer ?? null,
    cash: input.cash,
    credit: input.credit,
  };
}
