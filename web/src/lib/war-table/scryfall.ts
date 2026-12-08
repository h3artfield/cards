/** Small Scryfall client for the War Table: card objects, cached, spaced as Scryfall asks. */

const USER_AGENT =
  process.env.SCRYFALL_USER_AGENT ?? "CardScanner9000/1.0 (https://cardscanner9000.com)";

export type ScryCard = {
  name: string;
  cmc?: number;
  mana_cost?: string;
  type_line?: string;
  oracle_text?: string;
  flavor_text?: string;
  power?: string;
  toughness?: string;
  keywords?: string[];
  produced_mana?: string[];
  color_identity?: string[];
  legalities?: Record<string, string>;
  game_changer?: boolean;
  edhrec_rank?: number;
  rarity?: string;
  frame?: string;
  frame_effects?: string[];
  border_color?: string;
  full_art?: boolean;
  prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
  image_uris?: { normal?: string; large?: string };
  card_faces?: Array<{
    oracle_text?: string;
    mana_cost?: string;
    flavor_text?: string;
    power?: string;
    toughness?: string;
    image_uris?: { normal?: string; large?: string };
  }>;
};

/**
 * Scryfall's hard limits: 2 per second for /cards/search, /cards/named and
 * /cards/collection (in practice shared between them), 10 per second for the rest.
 * A 429 locks us out for 30 seconds, so after one we stop asking until it has passed.
 */
const GAP_MS: Record<string, number> = { slow: 540, other: 110 };
const nextSlot = new Map<string, number>();
let lockedUntil = 0;
let failures = 0;

/** Count of requests that failed for a reason other than "no such card", so callers can avoid caching a partial result. */
export function scryFailures(): number {
  return failures;
}

function bucketOf(url: string): string {
  return /api\.scryfall\.com\/cards\/(search|named|collection)\b/.test(url) ? "slow" : "other";
}

async function spaced<T>(bucket: string, work: () => Promise<T>): Promise<T> {
  const at = Math.max(Date.now(), nextSlot.get(bucket) ?? 0);
  nextSlot.set(bucket, at + GAP_MS[bucket]!);
  const wait = at - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return work();
}

async function getJson(url: string, init?: RequestInit): Promise<unknown | null> {
  return spaced(bucketOf(url), async () => {
    if (Date.now() < lockedUntil) {
      failures++;
      return null;
    }
    try {
      const res = await fetch(url, {
        ...init,
        headers: { Accept: "application/json", "User-Agent": USER_AGENT, ...(init?.headers ?? {}) },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 429) lockedUntil = Date.now() + 31_000;
      if (!res.ok) {
        if (res.status !== 404) failures++;
        return null;
      }
      return await res.json();
    } catch {
      failures++;
      return null;
    }
  });
}

export function frontName(card: ScryCard): string {
  return card.name.split(" // ")[0]!;
}

export function oracleOf(card: ScryCard): string {
  return card.oracle_text ?? (card.card_faces ?? []).map((f) => f.oracle_text ?? "").join("\n");
}

export function imageOf(card: ScryCard): string | undefined {
  return card.image_uris?.normal ?? card.card_faces?.[0]?.image_uris?.normal;
}

export async function scryNamed(name: string): Promise<ScryCard | null> {
  const exact = (await getJson(
    `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`,
  )) as ScryCard | null;
  if (exact?.name) return exact;
  const fuzzy = (await getJson(
    `https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(name)}`,
  )) as ScryCard | null;
  return fuzzy?.name ? fuzzy : null;
}

/** First page of a search ordered by EDHREC popularity. */
export async function scrySearch(query: string): Promise<ScryCard[]> {
  const body = (await getJson(
    `https://api.scryfall.com/cards/search?order=edhrec&unique=cards&q=${encodeURIComponent(query)}`,
  )) as { data?: ScryCard[] } | null;
  return body?.data ?? [];
}

/** Card objects for up to a few hundred names, 75 per request; the requests run side by side, still spaced. */
export async function scryCollection(names: string[]): Promise<ScryCard[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < names.length; i += 75) chunks.push(names.slice(i, i + 75));
  const bodies = await Promise.all(
    chunks.map(
      (chunk) =>
        getJson("https://api.scryfall.com/cards/collection", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifiers: chunk.map((name) => ({ name })) }),
        }) as Promise<{ data?: ScryCard[] } | null>,
    ),
  );
  return bodies.flatMap((body) => body?.data ?? []);
}

/** Lowest known USD price for a card, or null when Scryfall has none. */
export function usdOf(card: ScryCard): number | null {
  const prices = [card.prices?.usd, card.prices?.usd_foil, card.prices?.usd_etched]
    .map((p) => (p == null ? NaN : Number(p)))
    .filter((p) => Number.isFinite(p));
  return prices.length ? Math.min(...prices) : null;
}

/**
 * A printing of the card in a plain modern frame, so the parts of the card
 * (cost, type line, rules text, power and toughness) sit where expected.
 */
export async function scryPlainPrint(card: ScryCard): Promise<ScryCard | null> {
  const isPlain = (c: ScryCard) =>
    (c.frame === "2015" || c.frame === "2003") &&
    !c.full_art &&
    c.border_color !== "borderless" &&
    !(c.frame_effects ?? []).some((e) => /showcase|extendedart|etched|inverted|colorshifted/.test(e)) &&
    Boolean(c.image_uris?.large);
  if (isPlain(card)) return card;
  if (card.card_faces?.length) return null;
  const body = (await getJson(
    `https://api.scryfall.com/cards/search?unique=prints&order=released&dir=desc&q=${encodeURIComponent(
      `!"${card.name}" (frame:2015 or frame:2003) -is:showcase -is:extendedart -is:borderless -is:fullart -is:etched game:paper`,
    )}`,
  )) as { data?: ScryCard[] } | null;
  return body?.data?.find(isPlain) ?? null;
}

export function legalIn(card: ScryCard, identity: string): boolean {
  return (
    card.legalities?.commander === "legal" &&
    (card.color_identity ?? []).every((c) => identity.includes(c))
  );
}
