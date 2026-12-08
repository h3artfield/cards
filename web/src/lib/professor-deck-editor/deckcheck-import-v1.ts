/**
 * Pull public DeckCheck decks into pasteable Commander lists.
 *
 * Official read-only API: GET https://deckcheck.co/api/external/deck
 * (no key required for single-deck fetch; private decks return 403).
 */

export const DECKCHECK_IMPORT_V1_VERSION = "deckcheck-import-v1";

const DECKCHECK_UA =
  "CardScanner9000/1.0 (store deck import; +https://cardscanner9000.com)";

/** Formats we can land in My decks (command zone required). */
const COMMAND_ZONE_FORMATS = new Set([
  "commander",
  "brawl",
  "pauper_commander",
]);

export type DeckCheckDeckSummaryV1 = {
  publicId: string;
  name: string;
  format: string;
  publicUrl: string;
  commanders: string[];
  mainboardCount: number;
  visibility: string;
};

type DeckCheckBoardCard = {
  quantity?: number;
  card?: { name?: string };
};

type DeckCheckBoard = {
  count?: number;
  cards?: Record<string, DeckCheckBoardCard>;
};

type DeckCheckDeckPayload = {
  id?: string;
  publicId?: string;
  name?: string;
  format?: string;
  visibility?: string;
  publicUrl?: string;
  mainCommander?: { name?: string } | null;
  boards?: Record<string, DeckCheckBoard>;
  error?: string;
};

async function deckcheckGet(url: string): Promise<DeckCheckDeckPayload> {
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": DECKCHECK_UA,
    },
    cache: "no-store",
    next: { revalidate: 0 },
  });
  const body = (await res.json().catch(() => null)) as DeckCheckDeckPayload | null;
  if (!res.ok) {
    const msg = body?.error?.trim();
    if (res.status === 404) {
      throw new Error(msg || "DeckCheck could not find that deck.");
    }
    if (res.status === 403) {
      throw new Error(
        msg || "That deck is private on DeckCheck, so we cannot import it.",
      );
    }
    if (res.status === 429) {
      throw new Error("DeckCheck is rate-limiting us. Try again in a moment.");
    }
    throw new Error(msg || `DeckCheck returned ${res.status}. Try again in a moment.`);
  }
  return body ?? {};
}

/**
 * Accepts a full deckcheck.co URL (/app/decklist|deckview|builder/…),
 * or a bare share / deckview id.
 */
export function parseDeckCheckDeckIdV1(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const fromUrl = text.match(
    /deckcheck\.co\/app\/(?:decklist|deckview|builder)\/([^/?#]+)/i,
  );
  if (fromUrl?.[1]) return decodeURIComponent(fromUrl[1]);
  // Builder share ids often look like sBid_…; deckview ids are hex / short tokens.
  if (/^[A-Za-z0-9_-]{6,64}$/.test(text) && !/\s/.test(text)) return text;
  return null;
}

/** Pull every deckcheck.co deck link or bare id out of pasted text (one per line or mixed). */
export function parseDeckCheckDeckRefsV1(raw: string): string[] {
  const text = raw.trim();
  if (!text) return [];
  const found: string[] = [];
  const seen = new Set<string>();
  const urlRe =
    /https?:\/\/(?:www\.)?deckcheck\.co\/app\/(?:decklist|deckview|builder)\/([^/?#\s]+)/gi;
  for (const match of text.matchAll(urlRe)) {
    const id = decodeURIComponent(match[1] ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    found.push(id);
  }
  for (const line of text.split(/\r?\n/)) {
    const id = parseDeckCheckDeckIdV1(line);
    if (!id || seen.has(id)) continue;
    // Skip lines that look like prose once we already took URLs from the blob.
    if (/\s/.test(line.trim())) continue;
    seen.add(id);
    found.push(id);
  }
  return found;
}

function boardCardLines(board: DeckCheckBoard | undefined): string[] {
  const lines: string[] = [];
  for (const entry of Object.values(board?.cards ?? {})) {
    const name = entry.card?.name?.trim();
    const qty = entry.quantity ?? 1;
    if (!name || !(qty > 0)) continue;
    lines.push(`${qty} ${name}`);
  }
  return lines;
}

function boardCardNames(board: DeckCheckBoard | undefined): string[] {
  return Object.values(board?.cards ?? {})
    .map((entry) => entry.card?.name?.trim())
    .filter((name): name is string => Boolean(name));
}

/** DeckCheck JSON → the same sectioned paste format our deck import already reads. */
export function deckcheckDeckToImportTextV1(deck: {
  boards?: Record<string, DeckCheckBoard>;
  mainCommander?: { name?: string } | null;
}): string {
  const commanders = boardCardLines(deck.boards?.commanders);
  const mainName = deck.mainCommander?.name?.trim();
  if (
    mainName &&
    !commanders.some((line) => line.toLowerCase().includes(mainName.toLowerCase()))
  ) {
    commanders.unshift(`1 ${mainName}`);
  }
  const mainboard = boardCardLines(deck.boards?.mainboard);
  const parts: string[] = [];
  if (commanders.length) {
    parts.push("Commanders", ...commanders, "");
  }
  parts.push("Mainboard", ...mainboard);
  return parts.join("\n").trim();
}

export function deckcheckDeckCommanderNamesV1(deck: {
  boards?: Record<string, DeckCheckBoard>;
  mainCommander?: { name?: string } | null;
}): string[] {
  const fromBoard = boardCardNames(deck.boards?.commanders);
  if (fromBoard.length) return fromBoard;
  const main = deck.mainCommander?.name?.trim();
  return main ? [main] : [];
}

/** Every card on a public DeckCheck list, including formats that are not Commander. */
export async function fetchDeckCheckDecklistTextV1(publicIdOrUrl: string): Promise<string> {
  const publicId = parseDeckCheckDeckIdV1(publicIdOrUrl);
  if (!publicId) throw new Error("That does not look like a DeckCheck deck link.");

  const looksLikeUrl = /deckcheck\.co/i.test(publicIdOrUrl);
  const qs = looksLikeUrl
    ? `deck_url=${encodeURIComponent(publicIdOrUrl.trim())}`
    : `deck_id=${encodeURIComponent(publicId)}`;
  const deck = await deckcheckGet(`https://deckcheck.co/api/external/deck?${qs}`);
  const visibility = (deck.visibility ?? "public").toLowerCase();
  if (visibility === "private") {
    throw new Error("That deck is private on DeckCheck, so we cannot import it.");
  }
  const text = deckcheckDeckToImportTextV1(deck);
  if (!text.trim()) throw new Error("That DeckCheck deck has no cards.");
  return text;
}

export async function fetchDeckCheckDeckV1(publicIdOrUrl: string): Promise<{
  publicId: string;
  name: string;
  format: string;
  commanderNames: string[];
  decklist: string;
  publicUrl: string;
  visibility: string;
}> {
  const publicId = parseDeckCheckDeckIdV1(publicIdOrUrl);
  if (!publicId) {
    throw new Error("That does not look like a DeckCheck deck link.");
  }

  const looksLikeUrl = /deckcheck\.co/i.test(publicIdOrUrl);
  const qs = looksLikeUrl
    ? `deck_url=${encodeURIComponent(publicIdOrUrl.trim())}`
    : `deck_id=${encodeURIComponent(publicId)}`;

  const deck = await deckcheckGet(
    `https://deckcheck.co/api/external/deck?${qs}`,
  );

  const visibility = (deck.visibility ?? "public").toLowerCase();
  if (visibility === "private") {
    throw new Error("That deck is private on DeckCheck, so we cannot import it.");
  }

  const format = (deck.format ?? "commander").toLowerCase();
  if (!COMMAND_ZONE_FORMATS.has(format)) {
    throw new Error(
      `That DeckCheck deck is ${deck.format ?? "not Commander"} — we only import Commander (and Brawl / Pauper Commander) lists.`,
    );
  }

  const commanderNames = deckcheckDeckCommanderNamesV1(deck);
  if (!commanderNames.length) {
    throw new Error("That DeckCheck deck has no commander listed.");
  }

  const id = deck.publicId ?? deck.id ?? publicId;
  return {
    publicId: id,
    name: deck.name?.trim() || "Imported deck",
    format,
    commanderNames,
    decklist: deckcheckDeckToImportTextV1(deck),
    publicUrl: deck.publicUrl ?? `https://deckcheck.co/app/decklist/${id}`,
    visibility,
  };
}
