/** Credit belongs to the depicted printing, never to the Oracle identity. */
export function artistCredit(raw: Record<string, unknown>): string | undefined {
  const text = (s: unknown) => typeof s === "string" ? s.trim() : "";
  const artist = text(raw.artist);
  if (artist) return artist;
  if (!Array.isArray(raw.card_faces)) return undefined;
  const faces = raw.card_faces.map(face => text(face?.artist)).filter(Boolean);
  return [...new Set(faces)].join(" & ") || undefined;
}

export const UNKNOWN_ARTIST = "Artist unavailable";
export const PRINT_UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

// Scryfall's CDN URLs and exact image redirect both carry a printing UUID.
// /cards/named and Oracle IDs are deliberately excluded.
export function imagePrintingId(url?: string): string | undefined {
  if (!url) return;
  const match = url.match(/^https:\/\/(?:cards\.scryfall\.io\/(?:small|normal|large|png|art_crop|border_crop)\/(?:front|back)\/[a-f0-9]\/[a-f0-9]\/|api\.scryfall\.com\/cards\/)([a-f0-9-]{36})(?:\.(?:jpg|png))?(?:[?#]|$)/i);
  if (match && PRINT_UUID.test(match[1])) return match[1].toLowerCase();
}

const collator = new Intl.Collator("en", { sensitivity:"base", numeric:true });
export function compareArtists(left?: string, right?: string) {
  const a = left === UNKNOWN_ARTIST ? "" : left?.trim() || "";
  const b = right === UNKNOWN_ARTIST ? "" : right?.trim() || "";
  return Number(!a) - Number(!b) || collator.compare(a, b);
}
export function searchCredit(artist: string | undefined, query: string) {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  return !!artist && fold(artist).includes(fold(query));
}
