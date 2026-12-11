import { scryfallFetch } from "../processing/scryfall-client";

const CHUNK = 20;

function picture(raw: Record<string, unknown>): string | null {
  const faces = raw.card_faces as Array<{ image_uris?: Record<string, string> }> | undefined;
  const images = (raw.image_uris as Record<string, string> | undefined) ?? faces?.[0]?.image_uris;
  return images?.normal || images?.large || images?.small || null;
}

function productIds(raw: Record<string, unknown>): string[] {
  return [raw.tcgplayer_id, raw.tcgplayer_etched_id]
    .filter((id) => id != null)
    .map((id) => String(id));
}

/** Map each TCGplayer product id on the card to its picture. */
export function imagesFromScryfallCards(cards: Record<string, unknown>[]): Record<string, string> {
  const images: Record<string, string> = {};
  for (const card of cards) {
    const src = picture(card);
    if (!src) continue;
    for (const id of productIds(card)) images[id] = src;
  }
  return images;
}

async function searchChunk(ids: string[]): Promise<Record<string, string>> {
  const q = ids.map((id) => `tcgplayer_id:${id}`).join(" or ");
  const res = await scryfallFetch(
    `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=prints`,
  );
  if (!res.ok) return {};
  const body = (await res.json()) as { data?: Record<string, unknown>[] };
  return imagesFromScryfallCards(body.data ?? []);
}

async function oneCard(id: string): Promise<Record<string, string>> {
  const res = await scryfallFetch(`https://api.scryfall.com/cards/tcgplayer/${encodeURIComponent(id)}`);
  if (!res.ok) return {};
  const card = (await res.json()) as Record<string, unknown>;
  const found = imagesFromScryfallCards([card]);
  const src = picture(card);
  return src ? { ...found, [id]: src } : found;
}

/** Pictures for a review batch, keyed by the TCGplayer id on each row. */
export async function intakeCardImages(ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter((id) => /^\d+$/.test(id)))].slice(0, 80);
  const images: Record<string, string> = {};
  for (let i = 0; i < unique.length; i += CHUNK) {
    Object.assign(images, await searchChunk(unique.slice(i, i + CHUNK)));
  }
  for (const id of unique) {
    if (images[id]) continue;
    Object.assign(images, await oneCard(id));
  }
  return images;
}
