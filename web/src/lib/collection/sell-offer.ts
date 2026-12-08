import type { CollectionCard, ConditionEstimate } from "../types";
import { scryfallPost } from "../processing/scryfall-client";
import { loadCollectionValue } from "./collection-card-price";
import {
  justTcgBatchV1,
  justTcgConfiguredV1,
  justTcgVariantPriceV1,
  nearestJustTcgVariantV1,
  pickJustTcgVariantV1,
  splitTcgplayerConditionV1,
  JUSTTCG_BATCH_LIMIT,
  type JustTcgCardV1,
  type JustTcgVariantV1,
} from "../pricing/justtcg-client";

export const SELL_OFFER_CASH_RATE = 0.5;
export const SELL_OFFER_CREDIT_RATE = 0.7;

export const SELL_OFFER_NOTICE =
  "Prices are based on these cards and conditions and are subject to change based on the store's grading.";

/** Today's market is a spike when it sits this far above the last 30 days. */
export const SELL_SPIKE_RATIO = 1.3;

export const SELL_SPIKE_NOTICE =
  "A price that jumped far above recent sales was held to the typical price from the last 30 days.";

const CONDITION_TEXT: Record<ConditionEstimate, string> = {
  NM: "Near Mint",
  LP: "Lightly Played",
  MP: "Moderately Played",
  HP: "Heavily Played",
  DMG: "Damaged",
};

export type SellOfferLine = {
  market: number | null;
  quantity: number;
};

export type SellOfferQuote = {
  cash: number;
  credit: number;
  pricedCount: number;
  unpricedCount: number;
  notice: string;
  /** Lines whose market price was held down to the last 30 days. */
  steadiedCount: number;
};

export function sellConditionText(card: Pick<CollectionCard, "conditionEstimate" | "finish">): string {
  const base = CONDITION_TEXT[card.conditionEstimate ?? "NM"];
  if (card.finish === "foil") return `${base} Foil`;
  if (card.finish === "etched") return `${base} Etched`;
  return base;
}

/** Cash is half the market price. Store credit is 70%. Unpriced lines stay out of the total. */
export function totalSellOffer(lines: SellOfferLine[]): SellOfferQuote {
  let cashCents = 0;
  let creditCents = 0;
  let pricedCount = 0;
  let unpricedCount = 0;
  for (const line of lines) {
    const market = line.market;
    if (market == null || !Number.isFinite(market) || market <= 0) {
      unpricedCount += 1;
      continue;
    }
    const qty = Math.max(1, Math.floor(line.quantity) || 1);
    const valueCents = Math.round(market * 100) * qty;
    cashCents += Math.round(valueCents * SELL_OFFER_CASH_RATE);
    creditCents += Math.round(valueCents * SELL_OFFER_CREDIT_RATE);
    pricedCount += 1;
  }
  return {
    cash: cashCents / 100,
    credit: creditCents / 100,
    pricedCount,
    unpricedCount,
    notice: SELL_OFFER_NOTICE,
    steadiedCount: 0,
  };
}

/** Median of the daily market prices. Today's price is used when it has not jumped past that median. */
export function steadiedMarket(
  today: number | null,
  history: Array<{ p: number }> | null | undefined,
): number | null {
  if (today == null || !Number.isFinite(today) || today <= 0) return null;
  const prices = (history ?? [])
    .map((point) => point.p)
    .filter((price) => Number.isFinite(price) && price > 0)
    .sort((a, b) => a - b);
  if (prices.length < 3) return today;
  const mid = Math.floor(prices.length / 2);
  const median =
    prices.length % 2 === 1 ? prices[mid]! : (prices[mid - 1]! + prices[mid]!) / 2;
  if (!(median > 0) || today <= median * SELL_SPIKE_RATIO) return today;
  return Math.round(median * 100) / 100;
}

export function formatSellMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function sellOfferSummary(quote: SellOfferQuote): string {
  const money =
    quote.pricedCount > 0
      ? `Estimated offer: ${formatSellMoney(quote.cash)} cash or ${formatSellMoney(quote.credit)} store credit.`
      : "No market price yet for these cards.";
  const missing =
    quote.unpricedCount > 0 && quote.pricedCount > 0
      ? ` ${quote.unpricedCount} card${quote.unpricedCount === 1 ? "" : "s"} had no market price and ${quote.unpricedCount === 1 ? "is" : "are"} not in that estimate.`
      : "";
  const steadied =
    quote.steadiedCount > 0 ? ` ${SELL_SPIKE_NOTICE}` : "";
  return `${money}${missing} ${quote.notice}${steadied}`;
}

type PrintingIds = { normal?: string; etched?: string };

function productId(value: unknown): string | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? String(value) : undefined;
}

async function tcgIdsByScryfall(ids: string[]): Promise<Map<string, PrintingIds>> {
  const out = new Map<string, PrintingIds>();
  for (let i = 0; i < ids.length; i += 75) {
    const chunk = ids.slice(i, i + 75);
    const res = await scryfallPost("https://api.scryfall.com/cards/collection", {
      identifiers: chunk.map((id) => ({ id })),
    });
    if (!res.ok) continue;
    const body = (await res.json()) as { data?: Record<string, unknown>[] };
    for (const raw of body.data ?? []) {
      const id = typeof raw.id === "string" ? raw.id : "";
      if (!id) continue;
      out.set(id, {
        normal: productId(raw.tcgplayer_id),
        etched: productId(raw.tcgplayer_etched_id),
      });
    }
  }
  return out;
}

function cardForProduct(cards: JustTcgCardV1[], productId: string): JustTcgCardV1 | undefined {
  return cards.find((card) => String(card.tcgplayerId ?? "") === productId);
}

const CONDITION_LADDER: ConditionEstimate[] = ["NM", "LP", "MP", "HP", "DMG"];

function samePrinting(got: string, want: string): boolean {
  return got.trim().toLowerCase() === want.trim().toLowerCase();
}

function variantMarket(variant: JustTcgVariantV1 | null | undefined, steady: boolean): number | null {
  if (!variant) return null;
  const today = justTcgVariantPriceV1(variant);
  return steady ? steadiedMarket(today, variant.priceHistory) : today;
}

/** Price for this exact condition and finish. A stand-in from another condition does not count. */
function exactConditionMarket(card: JustTcgCardV1, conditionText: string, steady: boolean): number | null {
  const exact = pickJustTcgVariantV1(card, conditionText);
  const exactPrice = variantMarket(exact, steady);
  if (exactPrice != null) return exactPrice;
  const nearest = nearestJustTcgVariantV1(card, conditionText);
  if (!nearest) return null;
  const want = splitTcgplayerConditionV1(conditionText);
  if (nearest.condition.toLowerCase() !== want.condition.toLowerCase()) return null;
  if (!samePrinting(nearest.printing, want.printing)) return null;
  return variantMarket(nearest, steady);
}

/**
 * Market price for the condition the customer picked. A worse condition is
 * never priced above a better one on the same printing: Damaged cannot come
 * out higher than Near Mint when Near Mint has a price.
 */
export function cappedSellMarket(
  card: JustTcgCardV1,
  selected: ConditionEstimate,
  finish?: CollectionCard["finish"],
  steady = true,
): number | null {
  let ceiling: number | null = null;
  let chosen: number | null = null;
  for (const condition of CONDITION_LADDER) {
    const raw = exactConditionMarket(card, sellConditionText({ conditionEstimate: condition, finish }), steady);
    let price = raw;
    if (price != null && ceiling != null && price > ceiling) price = ceiling;
    if (price != null) ceiling = price;
    if (condition === selected) chosen = price ?? ceiling;
  }
  return chosen;
}

async function binderMarkets(cards: CollectionCard[]): Promise<Map<string, number>> {
  if (!cards.length) return new Map();
  const value = await loadCollectionValue({ cards });
  return new Map((value.lines ?? []).map((line) => [line.id, line.price]));
}

function offerFromMarkets(
  cards: CollectionCard[],
  markets: Map<string, number>,
  steadiedCount = 0,
): SellOfferQuote {
  return {
    ...totalSellOffer(
      cards.map((card) => ({ market: markets.get(card.id) ?? null, quantity: card.quantity ?? 1 })),
    ),
    steadiedCount,
  };
}

/**
 * Market price for each card's condition and finish, then 50% cash and 70% store credit.
 * Prices already on the binder are used immediately. A live check is only for cards
 * the binder has not priced, and it gives up after a few seconds.
 */
export async function quoteCollectionSellOffer(
  cards: CollectionCard[],
  known?: Map<string, number>,
): Promise<SellOfferQuote> {
  const ready = cards.filter((card) => card.status === "owned" || card.status === undefined);
  if (!ready.length) return totalSellOffer([]);
  const seeded = new Map<string, number>();
  for (const [id, price] of known ?? []) {
    if (price > 0) seeded.set(id, price);
  }
  const missing = ready.filter((card) => !seeded.has(card.id));
  if (!missing.length) return offerFromMarkets(ready, seeded);
  if (!justTcgConfiguredV1()) {
    try {
      const markets = await binderMarkets(missing);
      for (const [id, price] of markets) seeded.set(id, price);
      return offerFromMarkets(ready, seeded);
    } catch (err) {
      console.warn("[sell-offer] binder price fallback failed:", err);
      return offerFromMarkets(ready, seeded);
    }
  }

  const scryfallIds = [...new Set(ready.map((card) => card.scryfallId).filter((id): id is string => Boolean(id)))];
  let ids = new Map<string, PrintingIds>();
  try {
    ids = await tcgIdsByScryfall(scryfallIds);
  } catch (err) {
    console.warn("[sell-offer] printing lookup failed:", err);
  }

  const wanted = new Map<string, string>();
  for (const card of ready) {
    const printing = card.scryfallId ? ids.get(card.scryfallId) : undefined;
    const product = card.finish === "etched" ? printing?.etched ?? printing?.normal : printing?.normal;
    if (product) wanted.set(card.id, product);
  }

  const products = [...new Set(wanted.values())];
  const byProduct = new Map<string, JustTcgCardV1>();
  try {
    for (let i = 0; i < products.length; i += JUSTTCG_BATCH_LIMIT) {
      const chunk = products.slice(i, i + JUSTTCG_BATCH_LIMIT);
      const { cards: priced } = await justTcgBatchV1(
        chunk.map((tcgplayerId) => ({ tcgplayerId })),
        { timeoutMs: 4_000, retries: 0 },
      );
      for (const row of priced) {
        const id = String(row.tcgplayerId ?? "");
        if (id) byProduct.set(id, row);
      }
    }
  } catch (err) {
    console.warn("[sell-offer] price lookup failed:", err);
  }

  let steadiedCount = 0;
  const lines = ready.map((card) => {
    const product = wanted.get(card.id);
    const priced = product ? cardForProduct([...byProduct.values()], product) ?? byProduct.get(product) : undefined;
    const condition = card.conditionEstimate ?? "NM";
    const market = priced ? cappedSellMarket(priced, condition, card.finish, true) : null;
    const raw = priced ? cappedSellMarket(priced, condition, card.finish, false) : null;
    if (market != null && raw != null && market < raw - 0.009) steadiedCount += 1;
    return { market, quantity: card.quantity ?? 1 };
  });

  const unpriced = ready.filter((card, index) => lines[index]?.market == null && !seeded.has(card.id));
  if (unpriced.length) {
    try {
      const markets = await binderMarkets(unpriced);
      for (const [id, price] of markets) seeded.set(id, price);
    } catch (err) {
      console.warn("[sell-offer] binder price fallback failed:", err);
    }
  }

  const merged = new Map(seeded);
  ready.forEach((card, index) => {
    const market = lines[index]?.market;
    if (market != null) merged.set(card.id, market);
  });
  return offerFromMarkets(ready, merged, steadiedCount);
}
