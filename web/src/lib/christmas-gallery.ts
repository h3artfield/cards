export const CHRISTMAS_GALLERY_ORIGIN = "https://thegamelodge.store";

export type ChristmasGalleryCard = {
  id: string;
  name: string;
  setName: string;
  image: string;
  thumb: string | null;
  createdAt: string;
  hidden: boolean;
};

/** No limit means every visible card. There is no maximum. */
export function parseGalleryLimit(raw: string | null): number | null {
  if (raw == null || raw.trim() === "") return null;
  if (!/^\d+$/.test(raw.trim())) throw new Error("Limit has to be a whole number");
  const limit = Number(raw.trim());
  if (limit < 1) throw new Error("Limit has to be a whole number");
  return limit;
}

/** Newest first, hidden cards left out, then the requested count if one was given. */
export function cardsForGallery<T extends { hidden: boolean }>(cards: T[], limit: number | null): T[] {
  const visible = cards.filter((card) => !card.hidden);
  return limit == null ? visible : visible.slice(0, limit);
}

export function publicChristmasCard(card: ChristmasGalleryCard) {
  return {
    id: card.id,
    name: card.name,
    setName: card.setName,
    image: card.image,
    thumb: card.thumb,
    createdAt: card.createdAt,
  };
}
