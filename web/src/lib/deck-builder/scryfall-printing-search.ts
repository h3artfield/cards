import { catalogCardFromScryfall } from "./scryfall-catalog";
import type { CatalogCard } from "./types";
import { scryfallFetch } from "../processing/scryfall-client";

import { enrichSld } from "../inventory/sld-rainbow";

export interface ScryfallPrintingSearchHit {
  scryfallId: string;
  name: string;
  setName?: string;
  setCode: string;
  collectorNumber: string;
  rarity?: string;
  artist?: string;
  imageNormal?: string;
  language?: string;
  typeLine?: string;
  finishes?: Array<"nonfoil" | "foil" | "etched">;
  promoTypes?: string[];
  frameEffects?: string[];
  prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
  /** TCGplayer's product id for the non-foil and foil of this printing, when Scryfall has it. */
  tcgplayerId?: string;
  tcgplayerRainbowId?: string;
  /** TCGplayer's product id for the etched foil, which it lists as a product of its own. */
  tcgplayerEtchedId?: string;
}

/** A Scryfall row that was never printed on paper. */
export function isDigitalScryfallPrinting(raw: Record<string, unknown>): boolean {
  if (raw.digital === true) return true;
  const games = raw.games;
  return Array.isArray(games) && games.length > 0 && !games.includes("paper");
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
    artist: card.artist,
    imageNormal: card.imageNormal,
    language: typeof raw.lang === "string" ? raw.lang : undefined,
    typeLine: card.typeLine,
    finishes: card.finishes?.length ? card.finishes : ["nonfoil"],
    promoTypes: card.promoTypes,
    frameEffects: card.frameEffects,
    prices: raw.prices as ScryfallPrintingSearchHit["prices"],
    tcgplayerId: productId(raw.tcgplayer_id),
    tcgplayerEtchedId: productId(raw.tcgplayer_etched_id),
  };
}

/** Search Scryfall for paper printings (admin manual match picker). */
export async function searchScryfallPrintings(input: {
  query: string;
  limit?: number;
  /** Newest paper printing first. Used when a list line has to guess a printing. */
  order?: "released";
}): Promise<ScryfallPrintingSearchHit[]> {
  const query = input.query.trim();
  if (!query) return [];

  const limit = Math.min(80, Math.max(1, input.limit ?? 12));
  const order = input.order === "released" ? "&order=released" : "";

  try {
    // unique:prints is required: Scryfall defaults to one result per name.
    let url: string | null =
      `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`${query} game:paper unique:prints`)}${order}`;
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

const ALL_PAPER_PRINTING_CAP = 800;

/** Every English-or-queried paper printing, past the short picker cap. */
export async function searchAllScryfallPaperPrintings(query: string): Promise<{
  hits: ScryfallPrintingSearchHit[];
  total: number;
}> {
  const q = query.trim();
  if (!q) return { hits: [], total: 0 };

  try {
    let url: string | null =
      `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`${q} game:paper unique:prints`)}`;
    const hits: ScryfallPrintingSearchHit[] = [];
    let total = 0;
    while (url && hits.length < ALL_PAPER_PRINTING_CAP) {
      const res = await scryfallFetch(url);
      if (!res.ok) break;
      const body = (await res.json()) as {
        data?: Record<string, unknown>[];
        has_more?: boolean;
        next_page?: string;
        total_cards?: number;
      };
      if (typeof body.total_cards === "number") total = body.total_cards;
      for (const raw of body.data ?? []) {
        if (isDigitalScryfallPrinting(raw)) continue;
        const card = catalogCardFromScryfall(raw);
        if (!card) continue;
        hits.push(toHit(card, raw));
        if (hits.length >= ALL_PAPER_PRINTING_CAP) break;
      }
      url =
        body.has_more && body.next_page && hits.length < ALL_PAPER_PRINTING_CAP
          ? body.next_page
          : null;
    }
    return { hits, total: total || hits.length };
  } catch {
    return { hits: [], total: 0 };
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
    return card ? await enrichSld(toHit(card, raw)) : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Finding a card by part of its name: every name first, then printings */
/* ------------------------------------------------------------------ */

type Fetcher = (url: string) => Promise<Response>;

/** Scryfall gives 175 cards a page. Three pages of names, two of printings: more than that, the clerk types more. */
export const CARD_NAME_PAGES = 3;
export const CARD_PRINTING_PAGES = 2;
export const CARD_NAME_MIN_CHARS = 2;

export interface CardNameHit {
  name: string;
  typeLine?: string;
  imageNormal?: string;
  /**
   * Why a card is in the list when its own name does not hold what was typed: Scryfall also matches the other
   * names a card has been printed under. `otherName` is that name when the card Scryfall sent carries it;
   * `viaOtherName` alone means it matched one but the printing sent does not say which.
   */
  otherName?: string;
  viaOtherName?: true;
}

const plainName = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** True when the card name contains the whole typed text, in order. */
export function cardNameHoldsPhrase(name: string, query: string): boolean {
  const typed = plainName(query).replace(/\s+/g, " ").trim();
  if (typed.length < CARD_NAME_MIN_CHARS) return false;
  return plainName(name).replace(/\s+/g, " ").includes(typed);
}

/** The other names a card Scryfall sent says it has been printed under (whole card and each face). */
function otherPrintedNames(raw: Record<string, unknown>): string[] {
  const out: string[] = [];
  const take = (from: unknown) => {
    if (!from || typeof from !== "object") return;
    const row = from as Record<string, unknown>;
    for (const key of ["flavor_name", "printed_name"]) {
      const value = row[key];
      if (typeof value === "string" && value.trim() && !out.includes(value.trim())) out.push(value.trim());
    }
  };
  take(raw);
  if (Array.isArray(raw.card_faces)) for (const face of raw.card_faces) take(face);
  return out;
}

/**
 * For a card whose own name lacks a typed word, the other name that explains the match, if the card carries one.
 * A card whose own name holds every typed word gets nothing: it needs no explaining.
 */
export function cardNameMatchNote(raw: Record<string, unknown>, query: string): Pick<CardNameHit, "otherName" | "viaOtherName"> {
  const name = typeof raw.name === "string" ? plainName(raw.name) : "";
  const missing = cardNameWords(query).map(plainName).filter((word) => !name.includes(word));
  if (!name || !missing.length) return {};
  const other = otherPrintedNames(raw).find((alt) => plainName(alt) !== name && missing.every((word) => plainName(alt).includes(word)));
  return other ? { otherName: other.slice(0, 140), viaOtherName: true } : { viaOtherName: true };
}

/** The words of a typed name, cut down to what a card name can hold, so nothing typed is read as search syntax. */
export function cardNameWords(query: string): string[] {
  return query
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}'’,.\- ]+/gu, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^[-.,]+|[-.,]+$/g, ""))
    .filter(Boolean)
    .slice(0, 8);
}

/** The Scryfall query for "every paper card whose name holds all of these words". Null when there is too little to search. */
export function cardNameQuery(query: string): string | null {
  const words = cardNameWords(query);
  if (!words.length || words.join("").length < CARD_NAME_MIN_CHARS) return null;
  // Each word in quotes: a quoted bare word is matched against the name, and is never read as "or", "and" or a filter.
  return `${words.map((word) => `"${word}"`).join(" ")} game:paper`;
}

/** Names that start with what was typed come first, then the rest; each group in name order. Accents are ignored, so "seance" puts Séance first. */
export function orderCardNames<T extends { name: string }>(hits: T[], query: string): T[] {
  const typed = plainName(cardNameWords(query).join(" "));
  const rank = (name: string) => (typed && plainName(name).startsWith(typed) ? 0 : 1);
  return [...hits].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

/**
 * Scryfall's typeahead. A quoted name search misses Séance when the clerk types "seance";
 * this catalog does not.
 */
export type CardNameSuggestion = { name: string; printedName?: string };

/**
 * Names for the add-card box as someone types. Official names come from
 * Scryfall's typeahead. A Secret Lair name that is only printed on the card,
 * such as Dogmeat for Yoshimaru, is added from the name search and listed
 * by that printed name.
 */
export async function suggestScryfallCardNames(query: string, fetcher?: Fetcher): Promise<CardNameSuggestion[]> {
  const official = await autocompleteScryfallCardNames(query, fetcher);
  const suggestions: CardNameSuggestion[] = official.map((name) => ({ name }));
  const q = cardNameQuery(query);
  if (!q) return suggestions;
  try {
    const res = await (fetcher ?? scryfallFetch)(
      `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=cards&order=name`,
    );
    if (res.status === 404 || !res.ok) return orderSuggestions(suggestions, query);
    const body = (await res.json()) as { data?: Record<string, unknown>[] };
    for (const raw of body.data ?? []) {
      const name = typeof raw.name === "string" ? raw.name.trim() : "";
      const note = cardNameMatchNote(raw, query);
      if (!name || !note.viaOtherName) continue;
      const existing = suggestions.find((row) => row.name === name);
      if (existing) {
        if (note.otherName && !existing.printedName) existing.printedName = note.otherName;
        continue;
      }
      suggestions.push({ name, printedName: note.otherName });
    }
  } catch {
    return orderSuggestions(suggestions, query);
  }
  return orderSuggestions(suggestions, query);
}

function orderSuggestions(suggestions: CardNameSuggestion[], query: string): CardNameSuggestion[] {
  const printed = (row: CardNameSuggestion) => (row.printedName && cardNameHoldsPhrase(row.printedName, query) ? 0 : 1);
  return [...suggestions].sort((a, b) => printed(a) - printed(b) || (a.printedName ?? a.name).localeCompare(b.printedName ?? b.name));
}

export async function autocompleteScryfallCardNames(query: string, fetcher?: Fetcher): Promise<string[]> {
  const q = query.trim();
  if (q.length < CARD_NAME_MIN_CHARS) return [];
  try {
    const res = await (fetcher ?? scryfallFetch)(
      `https://api.scryfall.com/cards/autocomplete?q=${encodeURIComponent(q.slice(0, 80))}`,
    );
    if (!res.ok) return [];
    const body = (await res.json()) as { data?: unknown };
    const data = Array.isArray(body.data) ? body.data : [];
    return data
      .filter((name): name is string => typeof name === "string" && name.trim().length > 0)
      .slice(0, 20);
  } catch {
    return [];
  }
}

type ScryfallPage = { data?: Record<string, unknown>[]; has_more?: boolean; next_page?: string; total_cards?: number };

async function readPages(first: string, pages: number, fetcher: Fetcher): Promise<{ cards: Record<string, unknown>[]; total: number; more: boolean; failed: boolean }> {
  const cards: Record<string, unknown>[] = [];
  let url: string | null = first;
  let total: number | null = null;
  let more = false;
  const count = () => total ?? cards.length;
  for (let page = 0; url && page < pages; page += 1) {
    const res = await fetcher(url);
    // Scryfall answers 404 for "no cards match". That is an empty answer, not a failure.
    if (res.status === 404) return { cards, total: cards.length, more: false, failed: false };
    if (!res.ok) return { cards, total: count(), more, failed: true };
    const body = (await res.json()) as ScryfallPage;
    cards.push(...(body.data ?? []));
    // Scryfall's own count of everything that matches, on every page.
    if (typeof body.total_cards === "number") total = body.total_cards;
    more = Boolean(body.has_more && body.next_page);
    // Only ever follow Scryfall's own next page.
    url = more && String(body.next_page).startsWith("https://api.scryfall.com/") ? String(body.next_page) : null;
  }
  return { cards, total: count(), more, failed: false };
}

export type CardNameSearch = {
  /** One entry per card name, best matches first. */
  names: CardNameHit[];
  /** How many cards have the words in their name, shown or not. */
  total: number;
  /** True when there were more than fit; the clerk should type more of the name. */
  truncated: boolean;
  /** True when Scryfall could not be read (part of the list may still be here). */
  failed: boolean;
};

/**
 * Every paper card with the typed words in its name, one entry per name.
 * Tokens and art cards are left out, as Scryfall leaves them out by default.
 */
export async function searchScryfallCardNames(input: { query: string; fetcher?: Fetcher }): Promise<CardNameSearch> {
  const q = cardNameQuery(input.query);
  if (!q) return { names: [], total: 0, truncated: false, failed: false };
  try {
    const url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=cards&order=name`;
    const read = await readPages(url, CARD_NAME_PAGES, input.fetcher ?? scryfallFetch);
    const seen = new Set<string>();
    const names: CardNameHit[] = [];
    for (const raw of read.cards) {
      const name = typeof raw.name === "string" ? raw.name.trim() : "";
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const card = catalogCardFromScryfall(raw);
      names.push({ name, typeLine: card?.typeLine ?? (typeof raw.type_line === "string" ? raw.type_line : undefined), imageNormal: card?.imageNormal, ...cardNameMatchNote(raw, input.query) });
    }
    // A search that 429s used to hide the name the typeahead had already returned.
    if (names.length === 0) {
      const hinted = await autocompleteScryfallCardNames(input.query, input.fetcher);
      if (hinted.length) {
        return {
          names: hinted.map((name) => ({ name })),
          total: hinted.length,
          truncated: false,
          failed: false,
        };
      }
    }
    return {
      names: orderCardNames(names, input.query),
      total: Math.max(read.total, names.length),
      truncated: read.more,
      failed: read.failed && names.length === 0,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    try {
      const hinted = await autocompleteScryfallCardNames(input.query, input.fetcher);
      if (hinted.length) {
        return { names: hinted.map((name) => ({ name })), total: hinted.length, truncated: false, failed: false };
      }
    } catch {
      /* the typeahead missed too */
    }
    return { names: [], total: 0, truncated: false, failed: true };
  }
}

export type CardPrintingList = { printings: Array<ScryfallPrintingSearchHit & { releasedAt?: string }>; total: number; truncated: boolean; failed: boolean };

/** Every paper printing of exactly this card, newest first. */
export async function listScryfallPrintingsByName(input: { name: string; fetcher?: Fetcher }): Promise<CardPrintingList> {
  const name = input.name.replace(/["\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!name) return { printings: [], total: 0, truncated: false, failed: false };
  try {
    const url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`!"${name}" game:paper`)}&unique=prints&order=released&dir=desc`;
    const read = await readPages(url, CARD_PRINTING_PAGES, input.fetcher ?? scryfallFetch);
    const printings = printingsFromCards(read.cards);
    if (printings.length === 0 && read.failed) {
      const one = await onePrintingFromExactName(name, input.fetcher ?? scryfallFetch);
      if (one) return one;
      return { printings: [], total: 0, truncated: false, failed: true };
    }
    if (printings.length === 0) {
      const named = await printingsFromExactName(name, input.fetcher ?? scryfallFetch);
      if (named) return named;
    }
    return {
      printings,
      total: Math.max(read.total, printings.length),
      truncated: read.more,
      failed: read.failed && printings.length === 0,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    try {
      const one = await onePrintingFromExactName(name, input.fetcher ?? scryfallFetch);
      if (one) return one;
    } catch (fallbackErr) {
      if (fallbackErr instanceof Error && fallbackErr.name === "AbortError") throw fallbackErr;
    }
    return { printings: [], total: 0, truncated: false, failed: true };
  }
}

function printingsFromCards(cards: Record<string, unknown>[]): CardPrintingList["printings"] {
  const printings: CardPrintingList["printings"] = [];
  for (const raw of cards) {
    const card = catalogCardFromScryfall(raw);
    if (card) printings.push({ ...toHit(card, raw), releasedAt: typeof raw.released_at === "string" ? raw.released_at : undefined });
  }
  return printings;
}

/** One printing, without a second search, when the full list was refused. */
async function onePrintingFromExactName(name: string, fetcher: Fetcher): Promise<CardPrintingList | null> {
  const res = await fetcher(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`);
  if (!res.ok) return null;
  const raw = (await res.json()) as Record<string, unknown>;
  if (isDigitalScryfallPrinting(raw)) return null;
  const card = catalogCardFromScryfall(raw);
  if (!card) return null;
  return {
    printings: [{ ...toHit(card, raw), releasedAt: typeof raw.released_at === "string" ? raw.released_at : undefined }],
    total: 1,
    truncated: false,
    failed: false,
  };
}

/** When the printing search is refused, one exact-name lookup still opens the card. */
async function printingsFromExactName(name: string, fetcher: Fetcher): Promise<CardPrintingList | null> {
  const res = await fetcher(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`);
  if (!res.ok) return null;
  const raw = (await res.json()) as Record<string, unknown>;
  const oracleId = typeof raw.oracle_id === "string" ? raw.oracle_id.trim() : "";
  if (oracleId) {
    const url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`oracleid:${oracleId} game:paper`)}&unique=prints&order=released&dir=desc`;
    const read = await readPages(url, CARD_PRINTING_PAGES, fetcher);
    const printings = printingsFromCards(read.cards);
    if (printings.length) {
      return { printings, total: Math.max(read.total, printings.length), truncated: read.more, failed: false };
    }
  }
  if (isDigitalScryfallPrinting(raw)) return null;
  const card = catalogCardFromScryfall(raw);
  if (!card) return null;
  return {
    printings: [{ ...toHit(card, raw), releasedAt: typeof raw.released_at === "string" ? raw.released_at : undefined }],
    total: 1,
    truncated: false,
    failed: false,
  };
}
