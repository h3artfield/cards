export const CHRISTMAS_GALLERY_ORIGIN = "https://thegamelodge.store";

export type ChristmasGalleryCard = {
  id: string;
  name: string;
  setName: string;
  image: string;
  thumb: string | null;
  createdAt: string;
  hidden: boolean;
  ownerKey?: string | null;
};

/** No limit means every visible card. There is no maximum. */
export function parseGalleryLimit(raw: string | null): number | null {
  if (raw == null || raw.trim() === "") return null;
  if (!/^\d+$/.test(raw.trim())) throw new Error("Limit has to be a whole number");
  const limit = Number(raw.trim());
  if (limit < 1) throw new Error("Limit has to be a whole number");
  return limit;
}

/** Click a picture again to take it back out of the delete selection. */
export function toggleGallerySelection(ids: string[], id: string): string[] {
  if (!id) return ids;
  return ids.includes(id) ? ids.filter((row) => row !== id) : [...ids, id];
}

/** Newest first, hidden cards left out, then the requested count if one was given. */
export function cardsForGallery<T extends { hidden: boolean }>(cards: T[], limit: number | null): T[] {
  const visible = cards.filter((card) => !card.hidden);
  return limit == null ? visible : visible.slice(0, limit);
}

/** Storage objects for one painting, including the homepage thumb. */
export function christmasStoragePaths(input: {
  storagePath?: string | null;
  image?: string | null;
  thumb?: string | null;
}): string[] {
  const paths = new Set<string>();
  const add = (value: string | null | undefined) => {
    if (!value) return;
    const path = value.startsWith("https://") ? pathFromStoredUrl(value) : value;
    if (path && !path.includes("..")) paths.add(path);
  };
  add(input.storagePath);
  add(input.image);
  add(input.thumb);
  for (const path of [...paths]) {
    if (/-thumb\./i.test(path)) continue;
    const thumb = path.replace(/(\.[a-z0-9]+)$/i, "-thumb.jpg");
    if (thumb !== path) paths.add(thumb);
  }
  return [...paths];
}

function pathFromStoredUrl(url: string): string | null {
  try {
    const match = new URL(url).pathname.match(/\/o\/(.+)$/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

/** True when this browser's key matches the one saved with the painting. */
export function pictureIsMine(storedKey: string | null | undefined, viewerKey: string | null): boolean {
  if (!storedKey || !viewerKey || storedKey.length !== viewerKey.length) return false;
  let mismatch = 0;
  for (let i = 0; i < storedKey.length; i += 1) mismatch |= storedKey.charCodeAt(i) ^ viewerKey.charCodeAt(i);
  return mismatch === 0;
}

export function publicChristmasCard(card: ChristmasGalleryCard, viewerKey: string | null = null) {
  return {
    id: card.id,
    name: card.name,
    setName: card.setName,
    image: card.image,
    thumb: card.thumb,
    createdAt: card.createdAt,
    mine: pictureIsMine(card.ownerKey, viewerKey),
  };
}
