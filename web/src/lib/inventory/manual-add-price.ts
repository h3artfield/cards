/**
 * Shelf price for a hand-added card: JustTCG market → store shelf rules.
 */
import {
  justTcgBatchV1,
  justTcgConfiguredV1,
  justTcgPriceNoteV1,
  justTcgVariantPriceV1,
  nearestJustTcgVariantV1,
} from "../pricing/justtcg-client";
import { shelfPriceFromMarketV1 } from "./shelf-price";

export type ManualAddPriceQuoteV1 = {
  market: number;
  shelfPrice: number;
  note: string;
};

/** Looks up one TCGplayer product and returns the store's shelf price for that condition. */
export async function quoteManualAddShelfPriceV1(input: {
  tcgplayerProductId: string;
  /** TCGplayer-style condition, e.g. "Near Mint Foil". */
  conditionText: string;
}): Promise<ManualAddPriceQuoteV1 | null> {
  const id = input.tcgplayerProductId.trim();
  if (!/^\d{1,12}$/.test(id) || !justTcgConfiguredV1()) return null;

  const { cards } = await justTcgBatchV1([{ tcgplayerId: id }]);
  const card = cards.find((c) => String(c.tcgplayerId ?? "") === id) ?? cards[0];
  if (!card) return null;

  const variant = nearestJustTcgVariantV1(card, input.conditionText);
  const market = variant ? justTcgVariantPriceV1(variant) : null;
  if (market == null || !variant) return null;

  const shelfPrice = shelfPriceFromMarketV1(market);
  if (shelfPrice == null) return null;

  return {
    market,
    shelfPrice,
    note: justTcgPriceNoteV1(variant, input.conditionText),
  };
}
