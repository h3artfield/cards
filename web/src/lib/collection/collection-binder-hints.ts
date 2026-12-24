import { imagePrintingId } from "../deck-builder/artist-credit";
import { printingArtist } from "../deck-builder/printing-artists-server";
import { resolveCatalogRows } from "../deck-builder/resolve-catalog-rows";
import { deckBuilderStore } from "../deck-builder/deck-builder-store";
import {
  getCommanderSearchCatalogRuntime,
  isPaperEligibleCommanderNameFast,
} from "../deck-synthesis/professor-commander-search-catalog-v1";
import type { CollectionCard } from "../types";

/** Attach type line + commander hint so the binder can highlight and start decks. */
export async function withBinderDeckHints(cards: CollectionCard[]): Promise<CollectionCard[]> {
  if (cards.length === 0) return cards;

  const ids = [
    ...new Set(cards.map((card) => card.scryfallId?.trim()).filter((id): id is string => Boolean(id))),
  ];
  const [catalogCards, commanderCatalog] = await Promise.all([
    ids.length ? deckBuilderStore.getCatalogCards(ids) : Promise.resolve([]),
    getCommanderSearchCatalogRuntime(),
  ]);
  const byId = new Map(catalogCards.map((card) => [card.id, card]));

  // Older imports may only carry an Oracle ID. Resolve those cards in
  // batches, leaving unresolved printings visible if the catalog is offline.
  const missing = cards
    .filter(
      (card) =>
        (card.category ?? "magic") === "magic" &&
        !card.needsReview &&
        !card.typeLine?.trim() &&
        !byId.get(card.scryfallId?.trim() ?? "")?.typeLine,
    )
    .map((card) => ({ name: card.displayName, oracleId: card.oracleId ?? null }));
  const fallback = missing.length ? await resolveCatalogRows(missing).catch(() => null) : null;

  return cards.map((card) => {
    const cat = card.scryfallId ? byId.get(card.scryfallId.trim()) : undefined;
    const category = card.category ?? "magic";
    const typeLine =
      card.typeLine?.trim() ||
      cat?.typeLine ||
      (category === "magic" && !card.needsReview
        ? fallback?.({ name: card.displayName, oracleId: card.oracleId ?? null })?.typeLine
        : undefined);
    // Same list the deck editor uses — not catalog.isCommander or type-line guesses.
    const canBeCommander =
      !card.needsReview &&
      category === "magic" &&
      isPaperEligibleCommanderNameFast(commanderCatalog, card.displayName);
    return {
      ...card,
      typeLine,
      canBeCommander,
      artist: category === "magic"
        ? cat?.artist ?? printingArtist(card.scryfallId ||
            (card.catalogSource === "scryfall" && card.catalogId) || imagePrintingId(card.frontImageUrl)) ?? card.artist
        : card.artist,
      ...(cat
        ? {
            colors: cat.colors ?? [],
            colorIdentity: cat.colorIdentity ?? [],
            rarity: cat.rarity,
            cmc: cat.cmc,
            manaCost: cat.manaCost,
            oracleText: cat.oracleText,
            legalities: cat.legalities,
          }
        : {}),
    };
  });
}

export async function withBinderDeckHint(card: CollectionCard): Promise<CollectionCard> {
  const [next] = await withBinderDeckHints([card]);
  return next ?? card;
}
