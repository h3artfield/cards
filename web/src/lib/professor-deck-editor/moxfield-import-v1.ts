/**
 * Pull public Moxfield decks into pasteable Commander lists.
 *
 * Moxfield has no official public API. These community endpoints work today
 * for public decks; private decks are not reachable without a login we do not
 * ask for.
 */

export const MOXFIELD_IMPORT_V1_VERSION = "moxfield-import-v1";

const MOXFIELD_UA =
  "CardScanner9000/1.0 (store deck import; +https://cardscanner9000.com)";

export type MoxfieldDeckSummaryV1 = {
  publicId: string;
  name: string;
  format: string;
  publicUrl: string;
  commanders: string[];
  mainboardCount: number;
  visibility: string;
};

type MoxfieldBoardCard = {
  quantity?: number;
  card?: { name?: string };
};

type MoxfieldBoard = {
  count?: number;
  cards?: Record<string, MoxfieldBoardCard>;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function moxfieldGet<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": MOXFIELD_UA,
    },
    cache: "no-store",
    next: { revalidate: 0 },
  });
  if (!res.ok) {
    throw new Error(
      res.status === 404
        ? "Moxfield could not find that."
        : `Moxfield returned ${res.status}. Try again in a moment.`,
    );
  }
  return (await res.json()) as T;
}

/** Accepts a full URL, a /decks/… path, or a bare public id. */
export function parseMoxfieldDeckPublicIdV1(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const fromUrl = text.match(/moxfield\.com\/decks\/([^/?#]+)/i);
  if (fromUrl?.[1]) return decodeURIComponent(fromUrl[1]);
  if (/^[A-Za-z0-9_-]{6,}$/.test(text) && !/\s/.test(text)) return text;
  return null;
}

export function parseMoxfieldUsernameV1(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const fromUrl = text.match(/moxfield\.com\/users\/([^/?#]+)/i);
  if (fromUrl?.[1]) return decodeURIComponent(fromUrl[1]);
  if (/^[A-Za-z0-9_-]{2,40}$/.test(text)) return text;
  return null;
}

function boardCardLines(board: MoxfieldBoard | undefined): string[] {
  const lines: string[] = [];
  for (const entry of Object.values(board?.cards ?? {})) {
    const name = entry.card?.name?.trim();
    const qty = entry.quantity ?? 1;
    if (!name || !(qty > 0)) continue;
    lines.push(`${qty} ${name}`);
  }
  return lines;
}

function boardCardNames(board: MoxfieldBoard | undefined): string[] {
  return Object.values(board?.cards ?? {})
    .map((entry) => entry.card?.name?.trim())
    .filter((name): name is string => Boolean(name));
}

/** Moxfield JSON → the same sectioned paste format our deck import already reads. */
export function moxfieldDeckToImportTextV1(deck: {
  boards?: Record<string, MoxfieldBoard>;
}): string {
  const commanders = boardCardLines(deck.boards?.commanders ?? deck.boards?.commander);
  const mainboard = boardCardLines(deck.boards?.mainboard);
  const parts: string[] = [];
  if (commanders.length) {
    parts.push("Commanders", ...commanders, "");
  }
  parts.push("Mainboard", ...mainboard);
  return parts.join("\n").trim();
}

export function moxfieldDeckCommanderNamesV1(deck: {
  boards?: Record<string, MoxfieldBoard>;
}): string[] {
  return boardCardNames(deck.boards?.commanders ?? deck.boards?.commander);
}

export async function listPublicMoxfieldDecksForUserV1(input: {
  username: string;
  pageSize?: number;
  maxPages?: number;
}): Promise<MoxfieldDeckSummaryV1[]> {
  const username = parseMoxfieldUsernameV1(input.username);
  if (!username) throw new Error("Enter a Moxfield username.");

  const pageSize = Math.min(50, Math.max(1, input.pageSize ?? 50));
  const maxPages = Math.min(10, Math.max(1, input.maxPages ?? 4));
  const out: MoxfieldDeckSummaryV1[] = [];

  for (let page = 1; page <= maxPages; page += 1) {
    const url =
      `https://api2.moxfield.com/v2/decks/search` +
      `?pageNumber=${page}&pageSize=${pageSize}` +
      `&authorUserNames=${encodeURIComponent(username)}` +
      `&fmt=commander`;
    const data = await moxfieldGet<{
      totalPages?: number;
      data?: Array<{
        publicId?: string;
        name?: string;
        format?: string;
        publicUrl?: string;
        visibility?: string;
        mainboardCount?: number;
        commanders?: Array<{ name?: string }>;
      }>;
    }>(url);

    for (const row of data.data ?? []) {
      if (!row.publicId || !row.name) continue;
      if (row.visibility && row.visibility !== "public") continue;
      out.push({
        publicId: row.publicId,
        name: row.name,
        format: row.format ?? "commander",
        publicUrl: row.publicUrl ?? `https://moxfield.com/decks/${row.publicId}`,
        commanders: (row.commanders ?? [])
          .map((c) => c.name?.trim())
          .filter((n): n is string => Boolean(n)),
        mainboardCount: row.mainboardCount ?? 0,
        visibility: row.visibility ?? "public",
      });
    }

    const totalPages = data.totalPages ?? page;
    if (page >= totalPages) break;
    await sleep(350);
  }

  return out;
}

/** Every card on a public Moxfield deck, including lists that have no commander. */
export async function fetchMoxfieldDecklistTextV1(publicIdOrUrl: string): Promise<string> {
  const publicId = parseMoxfieldDeckPublicIdV1(publicIdOrUrl);
  if (!publicId) throw new Error("That does not look like a Moxfield deck link.");

  const deck = await moxfieldGet<{
    visibility?: string;
    boards?: Record<string, MoxfieldBoard>;
  }>(`https://api2.moxfield.com/v3/decks/all/${encodeURIComponent(publicId)}`);

  if (deck.visibility && deck.visibility !== "public") {
    throw new Error("That deck is not public on Moxfield, so we cannot import it.");
  }
  const text = moxfieldDeckToImportTextV1(deck);
  if (!text.trim()) throw new Error("That Moxfield deck has no cards.");
  return text;
}

export async function fetchMoxfieldDeckV1(publicIdOrUrl: string): Promise<{
  publicId: string;
  name: string;
  format: string;
  commanderNames: string[];
  decklist: string;
}> {
  const publicId = parseMoxfieldDeckPublicIdV1(publicIdOrUrl);
  if (!publicId) throw new Error("That does not look like a Moxfield deck link.");

  const deck = await moxfieldGet<{
    publicId?: string;
    name?: string;
    format?: string;
    visibility?: string;
    boards?: Record<string, MoxfieldBoard>;
  }>(`https://api2.moxfield.com/v3/decks/all/${encodeURIComponent(publicId)}`);

  if (deck.visibility && deck.visibility !== "public") {
    throw new Error("That deck is not public on Moxfield, so we cannot import it.");
  }

  const commanderNames = moxfieldDeckCommanderNamesV1(deck);
  if (!commanderNames.length) {
    throw new Error("That Moxfield deck has no commander listed.");
  }

  return {
    publicId: deck.publicId ?? publicId,
    name: deck.name?.trim() || "Imported deck",
    format: deck.format ?? "commander",
    commanderNames,
    decklist: moxfieldDeckToImportTextV1(deck),
  };
}
