import { catalogCardFromScryfall } from "./scryfall-catalog";
import type { CatalogCard } from "./types";
import { scryfallFetch } from "../processing/scryfall-client";

export interface ScryfallPrintingSearchHit {
  scryfallId: string;
  name: string;
  setName?: string;
  setCode: string;
  collectorNumber: string;
  rarity?: string;
  imageNormal?: string;
  typeLine?: string;
  finishes?: Array<"nonfoil" | "foil" | "etched">;
  /** TCGplayer's product id for the non-foil and foil of this printing, when Scryfall has it. */
  tcgplayerId?: string;
  /** TCGplayer's product id for the etched foil, which it lists as a product of its own. */
  tcgplayerEtchedId?: string;
}

function productId(value: unknown): string | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? String(value) : undefined;
}

function toHit(card: CatalogCard, raw: Record<string, unknown>): ScryfallPrintingSearchHit {
  return {
    scryfallId: card.id,
    name: card.name,
    setName: card.setName,
    setCode: card.set,
    collectorNumber: card.collectorNumber,
    rarity: card.rarity,
    imageNormal: card.imageNormal,
    typeLine: card.typeLine,
    finishes: card.finishes?.length ? card.finishes : ["nonfoil"],
    tcgplayerId: productId(raw.tcgplayer_id),
    tcgplayerEtchedId: productId(raw.tcgplayer_etched_id),
  };
}

/** Search Scryfall for paper printings (admin manual match picker). */
export async function searchScryfallPrintings(input: {
  query: string;
  limit?: number;
}): Promise<ScryfallPrintingSearchHit[]> {
  const query = input.query.trim();
  if (!query) return [];

  const limit = Math.min(80, Math.max(1, input.limit ?? 12));

  try {
    // unique:prints is required: Scryfall defaults to one result per name.
    let url: string | null =
      `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`${query} game:paper unique:prints`)}`;
    const hits: ScryfallPrintingSearchHit[] = [];
    while (url && hits.length < limit) {
      const res = await scryfallFetch(url);
      if (!res.ok) break;
      const body = (await res.json()) as {
        data?: Record<string, unknown>[];
        has_more?: boolean;
        next_page?: string;
      };
      for (const raw of body.data ?? []) {
        const card = catalogCardFromScryfall(raw);
        if (!card) continue;
        hits.push(toHit(card, raw));
        if (hits.length >= limit) break;
      }
      url = body.has_more && body.next_page && hits.length < limit ? body.next_page : null;
    }
    return hits;
  } catch {
    return [];
  }
}

/** Resolve a single printing by UUID for search-by-ID paste. */
export async function lookupScryfallPrintingById(
  scryfallId: string,
): Promise<ScryfallPrintingSearchHit | null> {
  try {
    const res = await scryfallFetch(
      `https://api.scryfall.com/cards/${encodeURIComponent(scryfallId.trim())}`,
    );
    if (!res.ok) return null;
    const raw = (await res.json()) as Record<string, unknown>;
    const card = catalogCardFromScryfall(raw);
    return card ? toHit(card, raw) : null;
  } catch {
    return null;
  }
}
