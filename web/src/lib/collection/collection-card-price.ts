import { fetchTcgplayerProductDetails } from "../card-flow-v2/tcgplayer-japan-catalog";
import { fetchTcgplayerLowestListingPrice } from "../card-flow-v2/market/tcgplayer-condition-lows";
import { deckBuilderStore } from "../deck-builder/deck-builder-store";
import { fetchScryfallCardById } from "../deck-builder/scryfall-catalog";
import { buildCardPriceHistoryResponse } from "../prices/price-history";
import { describePriceHistoryEmptyReason } from "../prices/price-identity-aliases";
import { priceWarehouseStore } from "../prices/price-warehouse-store";
import type { CollectionCard } from "../types";
import { binderPriceGap } from "./collection-finish";
import { collectionCardQuantity, normalizeCardName } from "./owned-index";
import { scryfallPost } from "../processing/scryfall-client";
import {
  parseCollectionGame,
  type CollectionGame,
} from "./collection-game";
import {
  cardMatchesCollectionGame,
  isVerifiedBinderCard,
} from "./collection-binder";
import { fetchScryfallTcgMarketFallback } from "./collection-scryfall-tcg";
import {
  chooseTcgplayerUnitPrice,
  resolveTcgplayerProductIdBySearch,
} from "./collection-tcgplayer";
import {
  collectionCardFromPreview,
  resolveCollectionPriceLookup,
  type CollectionCardPricePayload,
  type CollectionCardTcgLow,
  type CollectionPriceCatalogHint,
  type CollectionPricePreviewInput,
  type CollectionValuePayload,
} from "./collection-price";

export type { CollectionCardPricePayload, CollectionCardTcgLow, CollectionValuePayload };

async function tcgLowForProduct(productId: string): Promise<CollectionCardTcgLow> {
  const [listing, details] = await Promise.all([
    fetchTcgplayerLowestListingPrice({
      productId,
      condition: "NM",
    }),
    fetchTcgplayerProductDetails(productId),
  ]);
  const productLow = details?.lowestPrice ?? details?.marketPrice;
  const price = chooseTcgplayerUnitPrice(listing, productLow ?? undefined);
  if (price != null) {
    return {
      price,
      fetchedAt: new Date().toISOString(),
      source:
        listing != null && listing > 0 && price === listing
          ? "tcgplayer_lowest_listing"
          : "tcgplayer_product",
      note: "Lowest Near Mint TCGPlayer listing today.",
    };
  }

  return {
    source: "unavailable",
    note: "No TCGPlayer listing price for this printing right now.",
  };
}

async function catalogHintForCard(
  card: CollectionCard,
): Promise<CollectionPriceCatalogHint | null> {
  if (!card.scryfallId) return null;
  const stored = await deckBuilderStore.getCatalogCard(card.scryfallId);
  if (stored) return stored;
  return fetchScryfallCardById(card.scryfallId);
}

function marketTcgLow(price: number): CollectionCardTcgLow {
  return {
    price,
    fetchedAt: new Date().toISOString(),
    source: "tcgplayer_market",
    note: "TCGPlayer market for this card. This printing has no listings yet.",
  };
}

async function tcgLowForCard(
  card: CollectionCard,
  productId?: string,
  oracleId?: string,
): Promise<CollectionCardTcgLow> {
  if (productId) {
    const live = await tcgLowForProduct(productId);
    if (live.price != null) return live;
  }

  const fallback = await fetchScryfallTcgMarketFallback({
    name: card.displayName,
    oracleId: oracleId ?? card.oracleId,
  });
  if (fallback) return marketTcgLow(fallback.price);

  return {
    source: "unavailable",
    note: "Could not find this card on TCGPlayer yet.",
  };
}

export type { CollectionPricePreviewInput };

export async function loadCollectionPricePreview(
  input: CollectionPricePreviewInput,
): Promise<Pick<CollectionCardPricePayload, "cardName" | "tcgLow">> {
  const priced = await loadCollectionCardPrice(collectionCardFromPreview(input));
  return { cardName: priced.cardName, tcgLow: priced.tcgLow };
}

export async function loadCollectionCardPrice(
  card: CollectionCard,
): Promise<CollectionCardPricePayload> {
  const catalog = await catalogHintForCard(card);
  const lookup = resolveCollectionPriceLookup(card, catalog);
  const tcgplayerProductId =
    lookup.tcgplayerProductId ??
    (await resolveTcgplayerProductIdBySearch(card));

  if (!lookup.identityKey && lookup.lookupKeys.length === 0) {
    return {
      cardName: lookup.cardName,
      history: {
        identityKey: "",
        requestedIdentityKey: undefined,
        lookupKeys: [],
        matchedKeys: [],
        emptyReason: "no_identity",
        cardName: lookup.cardName,
        series: [],
        trend: { sampleCount: 0 },
        sourceNote: "Lock a printing (set and number) to see daily price history.",
        reason: "no_identity",
      },
      tcgLow: await tcgLowForCard(
        card,
        tcgplayerProductId,
        card.oracleId ?? catalog?.oracleId,
      ),
    };
  }

  const snapshots = await priceWarehouseStore.listSnapshotsByIdentityKeys(
    lookup.lookupKeys,
  );
  const matchedKeys = [...new Set(snapshots.map((row) => row.identityKey))];
  const displayKey =
    lookup.identityKey ?? lookup.lookupKeys[0] ?? matchedKeys[0] ?? "";
  const emptyReason =
    snapshots.length === 0
      ? describePriceHistoryEmptyReason({
          requestedIdentityKey: lookup.identityKey,
          lookupKeys: lookup.lookupKeys,
          matchedKeys,
        })
      : undefined;

  const history = buildCardPriceHistoryResponse({
    identityKey: displayKey,
    requestedIdentityKey: lookup.identityKey ?? undefined,
    lookupKeys: lookup.lookupKeys,
    matchedKeys,
    emptyReason,
    cardName: lookup.cardName,
    snapshots,
  });

  const tcgLow = await tcgLowForCard(
    card,
    tcgplayerProductId,
    card.oracleId ?? catalog?.oracleId,
  );

  return { cardName: lookup.cardName, history, tcgLow };
}

function listedUsd(raw?: string | null): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

async function scryfallNameMarkets(names: string[]) {
  const out = new Map<string, { usd?: number; foil?: number; etched?: number }>();
  for (let index = 0; index < names.length; index += 75) {
    const chunk = names.slice(index, index + 75);
    try {
      const res = await scryfallPost(
        "https://api.scryfall.com/cards/collection",
        { identifiers: chunk.map((name) => ({ name })) },
        { background: true },
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        data?: {
          name?: string;
          prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
        }[];
      };
      for (const card of json.data ?? []) {
        const key = normalizeCardName(card.name);
        if (!key) continue;
        out.set(key, {
          usd: listedUsd(card.prices?.usd),
          foil: listedUsd(card.prices?.usd_foil),
          etched: listedUsd(card.prices?.usd_etched),
        });
      }
    } catch {
      // These names stay out of the total.
    }
  }
  return out;
}

type ListedPrices = { usd?: number; foil?: number; etched?: number };

function finishPrice(
  hit: ListedPrices | undefined,
  finish: CollectionCard["finish"],
): number | undefined {
  if (!hit) return undefined;
  if (finish === "foil") return hit.foil ?? hit.usd;
  if (finish === "etched") return hit.etched ?? hit.usd;
  return hit.usd;
}

/** One or two collection calls for the whole binder. Waits behind a printing search. */
async function scryfallIdMarkets(ids: string[]): Promise<Map<string, ListedPrices>> {
  const out = new Map<string, ListedPrices>();
  for (let index = 0; index < ids.length; index += 75) {
    const chunk = ids.slice(index, index + 75);
    try {
      const res = await scryfallPost(
        "https://api.scryfall.com/cards/collection",
        { identifiers: chunk.map((id) => ({ id })) },
        { background: true },
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        data?: {
          id?: string;
          prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
        }[];
      };
      for (const card of json.data ?? []) {
        if (!card.id) continue;
        out.set(card.id, {
          usd: listedUsd(card.prices?.usd),
          foil: listedUsd(card.prices?.usd_foil),
          etched: listedUsd(card.prices?.usd_etched),
        });
      }
    } catch {
      // These printings stay on their last known price.
    }
  }
  return out;
}

export async function loadCollectionValue(args: {
  cards: CollectionCard[];
  game?: CollectionGame;
}): Promise<CollectionValuePayload> {
  const game = parseCollectionGame(args.game);
  const allCards = args.cards.filter(
    (card) => isVerifiedBinderCard(card) && cardMatchesCollectionGame(card, game),
  );
  const heldBack = allCards.filter((card) => binderPriceGap(card)).length;
  const scryfallIds = [
    ...new Set(
      allCards
        .map((card) => card.scryfallId?.trim())
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const byPrinting = scryfallIds.length ? await scryfallIdMarkets(scryfallIds) : new Map<string, ListedPrices>();
  const unitByCardId = new Map<string, number>();
  for (const card of allCards) {
    const printingId = card.scryfallId?.trim();
    const unit = printingId ? finishPrice(byPrinting.get(printingId), card.finish) : undefined;
    if (unit != null) unitByCardId.set(card.id, unit);
  }

  const stillMissing = allCards.filter(
    (card) => !unitByCardId.has(card.id) && card.displayName.trim(),
  );
  if (stillMissing.length) {
    const markets = await scryfallNameMarkets([
      ...new Set(stillMissing.map((card) => card.displayName.trim())),
    ]);
    for (const card of stillMissing) {
      const unit = finishPrice(markets.get(normalizeCardName(card.displayName)), card.finish);
      if (unit != null) unitByCardId.set(card.id, unit);
    }
  }

  let tcgLowTotal = 0;
  let pricedCards = 0;
  for (const card of allCards) {
    const unit = unitByCardId.get(card.id);
    if (unit == null) continue;
    tcgLowTotal += unit * collectionCardQuantity(card);
    pricedCards += 1;
  }

  return {
    tcgLowTotal: pricedCards > 0 ? Math.round(tcgLowTotal * 100) / 100 : undefined,
    pricedCards,
    cardCount: allCards.length,
    heldBack,
    lines: [...unitByCardId].map(([id, price]) => ({ id, price })),
  };
}
