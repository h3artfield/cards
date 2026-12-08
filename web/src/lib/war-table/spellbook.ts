import { createHash } from "node:crypto";

/**
 * Commander Spellbook, asked from our server: the browser cannot call it from our domain.
 * One decklist goes to find-my-combos and estimate-bracket together; the answer is cached by the sorted card list.
 * Field meanings: https://backend.commanderspellbook.com/schema/swagger/
 */
const BASE = "https://backend.commanderspellbook.com";
const TIMEOUT_MS = 8000;
const TTL_MS = 15 * 60 * 1000;
const MAX_CACHED = 400;
const ALMOST_SHOWN = 10;

/**
 * Spellbook's bracket tags, numbered the way Spellbook numbers them: the `bracket` field generated from `bracket_tag`
 * in backend/spellbook/models/variant.py. Banned has no bracket.
 */
export const SPELLBOOK_BRACKETS: Record<string, { label: string; bracket: number | null }> = {
  R: { label: "Ruthless", bracket: 4 },
  S: { label: "Spicy", bracket: 3 },
  P: { label: "Powerful", bracket: 3 },
  O: { label: "Oddball", bracket: 2 },
  C: { label: "Core", bracket: 2 },
  E: { label: "Exhibition", bracket: 1 },
  B: { label: "Banned", bracket: null },
};

export type SpellbookCombo = {
  id: string;
  cards: string[];
  produces: string[];
  bracketTag: string | null;
  popularity: number;
  /** For a combo one card away: the card the deck lacks. */
  missing?: string;
  url: string;
};

export type SpellbookReport = {
  identity: string;
  included: SpellbookCombo[];
  almost: SpellbookCombo[];
  almostTotal: number;
  measured: {
    tag: string;
    label: string;
    bracket: number | null;
    gameChangers: string[];
    /** Combos Spellbook counts against the bracket: two cards, fast, and relevant to winning. */
    twoCardCombos: string[];
  } | null;
};

type SbCard = { name?: string };
type SbVariant = {
  id?: string;
  uses?: Array<{ card?: SbCard }>;
  produces?: Array<{ feature?: { name?: string } }>;
  bracketTag?: string;
  popularity?: number | null;
};
type SbFindResponse = { results?: { identity?: string; included?: SbVariant[]; almostIncluded?: SbVariant[] } };
type SbEstimate = {
  bracketTag?: string;
  cards?: Array<{ card?: SbCard; gameChanger?: boolean }>;
  combos?: Array<{ combo?: SbVariant; definitelyTwoCard?: boolean; relevant?: boolean }>;
};

const front = (name: string) => name.split(" // ")[0]!.trim();
const key = (name: string) => front(name).toLowerCase();

function comboOf(v: SbVariant, inDeck?: Set<string>): SpellbookCombo {
  const cards = (v.uses ?? []).map((u) => front(u.card?.name ?? "")).filter(Boolean);
  const id = String(v.id ?? cards.join("+"));
  const missing = inDeck ? cards.filter((c) => !inDeck.has(key(c))) : [];
  return {
    id,
    cards,
    produces: (v.produces ?? []).map((p) => p.feature?.name ?? "").filter(Boolean),
    bracketTag: v.bracketTag ?? null,
    popularity: v.popularity ?? 0,
    ...(inDeck && missing.length === 1 ? { missing: missing[0] } : {}),
    url: `https://commanderspellbook.com/combo/${encodeURIComponent(id)}/`,
  };
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Commander Spellbook ${path} answered ${res.status}`);
  return (await res.json()) as T;
}

const cache = new Map<string, { at: number; report: SpellbookReport }>();
const inFlight = new Map<string, Promise<SpellbookReport>>();

export function deckKey(commander: string, cards: string[]): string {
  const names = [...new Set(cards.map(front))].sort();
  return createHash("sha1").update(front(commander) + "\n" + names.join("\n")).digest("hex");
}

export async function spellbookReport(commander: string, cards: string[]): Promise<SpellbookReport> {
  const k = deckKey(commander, cards);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.report;
  const running = inFlight.get(k);
  if (running) return running;

  const job = (async () => {
    const main = [...new Set(cards.map(front))].filter((c) => key(c) !== key(commander));
    const body = { commanders: [{ card: front(commander), quantity: 1 }], main: main.map((card) => ({ card, quantity: 1 })) };
    const [found, estimate] = await Promise.all([
      post<SbFindResponse>("/find-my-combos", body),
      post<SbEstimate>("/estimate-bracket", body).catch(() => null),
    ]);
    const inDeck = new Set([commander, ...main].map(key));
    const results = found.results ?? {};
    const almostAll = (results.almostIncluded ?? [])
      .map((v) => comboOf(v, inDeck))
      .filter((c) => c.missing)
      .sort((a, b) => b.popularity - a.popularity);
    const tag = estimate?.bracketTag ?? "";
    const report: SpellbookReport = {
      identity: results.identity ?? "",
      included: (results.included ?? []).map((v) => comboOf(v)).sort((a, b) => b.popularity - a.popularity),
      almost: almostAll.slice(0, ALMOST_SHOWN),
      almostTotal: almostAll.length,
      measured: tag
        ? {
            tag,
            label: SPELLBOOK_BRACKETS[tag]?.label ?? tag,
            bracket: SPELLBOOK_BRACKETS[tag]?.bracket ?? null,
            gameChangers: (estimate?.cards ?? []).filter((c) => c.gameChanger).map((c) => front(c.card?.name ?? "")).filter(Boolean),
            twoCardCombos: (estimate?.combos ?? [])
              .filter((c) => c.definitelyTwoCard && c.relevant && c.combo)
              .map((c) => comboOf(c.combo!).cards.join(" + ")),
          }
        : null,
    };
    cache.set(k, { at: Date.now(), report });
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
    return report;
  })();
  inFlight.set(k, job);
  try {
    return await job;
  } finally {
    inFlight.delete(k);
  }
}
