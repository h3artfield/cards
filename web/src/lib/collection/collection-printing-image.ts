const SCRYFALL_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The catalog print, when we know the Scryfall id. Otherwise the stored image. */
export function collectionPrintingImage(card: {
  frontImageUrl: string;
  scryfallId?: string;
}): string {
  const id = card.scryfallId?.trim();
  if (id && SCRYFALL_ID.test(id)) {
    return `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`;
  }
  return card.frontImageUrl;
}
