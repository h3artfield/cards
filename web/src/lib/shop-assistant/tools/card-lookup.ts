import type { InventoryItem } from "../../types";
import { plural, tidy } from "../format";
import type { ShopAnswer } from "../types";
import { findCards } from "./find-card";

/**
 * "Is there a Magic card that makes bananas?" A question about the cards themselves, which the
 * store's own stock cannot answer: the answer comes from Scryfall's card database, and then each
 * card is checked against what is on the shelves.
 *
 * Nothing about the store or its customers goes out: only the few search words below.
 */
export type CardLookupArgs = {
  /** A word or short phrase from the card's rules text. */
  says?: string;
  /** Part of the card's name. */
  name?: string;
  /** A word from the type line: "Monkey", "Artifact", "Legendary". */
  type?: string;
};

export const CARD_LOOKUP_MAX_ROWS = 6;
const WORD_MAX = 48;

export type CardLookupHit = {
  name: string;
  manaCost: string;
  typeLine: string;
  text: string;
  powerToughness: string;
  setName: string;
  year: string;
};

export type CardLookupResult = { ok: true; hits: CardLookupHit[]; total: number } | { ok: false; reason: "unavailable" };

/** Finds cards for the assistant. Left out, the assistant is not offered the tool. */
export type CardLookup = (query: string, signal?: AbortSignal) => Promise<CardLookupResult>;

/** Search words only: letters, digits, spaces and the few marks a card name or rule uses. No search operators. */
function words(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return tidy(raw.replace(/[^\p{L}\p{N} ',+/-]/gu, " ")).slice(0, WORD_MAX).trim();
}

export function readCardLookupArgs(raw: unknown): { ok: true; args: CardLookupArgs } | { ok: false; error: string } {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const args: CardLookupArgs = {};
  const says = words(r.says);
  const name = words(r.name);
  const type = words(r.type);
  if (says) args.says = says;
  if (name) args.name = name;
  if (type) args.type = type;
  if (!says && !name && !type) return { ok: false, error: "give says (words from the rules text), name or type" };
  return { ok: true, args };
}

/** "bananas" also finds "Banana": a plural's last s is dropped for the rules-text search. */
function singular(word: string): string {
  return /[^s]s$/i.test(word) && word.length > 3 ? word.slice(0, -1) : word;
}

/** The Scryfall search for these arguments. Every value is quoted, so nothing typed can act as an operator. */
export function cardLookupQuery(args: CardLookupArgs): string {
  const parts = ["game:paper"];
  if (args.says) {
    const phrase = args.says.split(" ").map(singular).join(" ");
    // In the rules text, or in the text of a token the card makes (a Banana token is named in the rules text).
    parts.push(`fo:"${phrase}"`);
  }
  if (args.name) parts.push(`name:"${args.name}"`);
  if (args.type) for (const word of args.type.split(" ")) parts.push(`t:"${word}"`);
  return parts.join(" ");
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? tidy(value).slice(0, max) : "";
}

/** Scryfall's list response, cut down to what an answer shows. Anything unexpected is skipped, not trusted. */
export function parseCardLookupResponse(body: unknown): { hits: CardLookupHit[]; total: number } {
  const r = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const data = Array.isArray(r.data) ? r.data : [];
  const hits: CardLookupHit[] = [];
  const seen = new Set<string>();
  for (const raw of data) {
    if (!raw || typeof raw !== "object") continue;
    const card = raw as Record<string, unknown>;
    const faces = Array.isArray(card.card_faces) ? (card.card_faces as Array<Record<string, unknown>>) : [];
    const face = faces[0] && typeof faces[0] === "object" ? faces[0] : {};
    const name = text(card.name, 120);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const power = text(card.power ?? face.power, 4);
    const toughness = text(card.toughness ?? face.toughness, 4);
    hits.push({
      name,
      manaCost: text(card.mana_cost ?? face.mana_cost, 40),
      typeLine: text(card.type_line ?? face.type_line, 90),
      text: text(card.oracle_text ?? face.oracle_text, 420),
      powerToughness: power || toughness ? `${power}/${toughness}` : "",
      setName: text(card.set_name, 60),
      year: text(card.released_at, 4),
    });
    if (hits.length >= CARD_LOOKUP_MAX_ROWS) break;
  }
  const total = typeof r.total_cards === "number" && Number.isFinite(r.total_cards) ? Math.max(hits.length, Math.floor(r.total_cards)) : hits.length;
  return { hits, total };
}

function asked(args: CardLookupArgs): string {
  return [args.says ? `text has "${args.says}"` : "", args.name ? `name has "${args.name}"` : "", args.type ? `type has "${args.type}"` : ""].filter(Boolean).join(", ");
}

/** How many sellable copies of exactly this card the store has, across printings. */
export function copiesInStock(inventory: InventoryItem[], cardName: string): number {
  const found = findCards(inventory, { name: cardName });
  return found.matches.filter((row) => row.rank === 4).reduce((sum, row) => sum + row.quantity, 0);
}

export function cardLookupAnswer(args: CardLookupArgs, result: { hits: CardLookupHit[]; total: number }, inventory: InventoryItem[], now: Date): ShopAnswer {
  const base = { title: `Magic cards: ${asked(args)}`, asOf: now.toISOString() };
  if (!result.hits.length) {
    return { ...base, lines: ["No Magic card matches that."], note: "Searched every Magic card on Scryfall, not only the store's stock." };
  }
  const more = result.total - result.hits.length;
  return {
    ...base,
    lines: [`${plural(result.total, "Magic card matches", "Magic cards match")}.${more > 0 ? ` Showing the ${result.hits.length} best known.` : ""}`],
    columns: ["Card", "Cost", "Type", "What it does", "In stock"],
    rows: result.hits.map((hit) => {
      const copies = copiesInStock(inventory, hit.name);
      return [
        hit.name,
        hit.manaCost || "—",
        hit.powerToughness ? `${hit.typeLine} (${hit.powerToughness})` : hit.typeLine,
        hit.text || "—",
        copies > 0 ? plural(copies, "copy", "copies") : "None",
      ];
    }),
    note: "Card details are from Scryfall's card database. In stock is this store's sellable copies of that exact card.",
    href: "/admin/reports?section=inventory",
    hrefLabel: "Open Inventory",
  };
}
