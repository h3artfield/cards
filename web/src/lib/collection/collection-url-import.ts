import { fetchDeckCheckDecklistTextV1 } from "../professor-deck-editor/deckcheck-import-v1";
import { fetchMoxfieldDecklistTextV1 } from "../professor-deck-editor/moxfield-import-v1";

const ALLOWED_HOSTS = new Set([
  "moxfield.com",
  "www.moxfield.com",
  "archidekt.com",
  "www.archidekt.com",
  "mtggoldfish.com",
  "www.mtggoldfish.com",
  "deckcheck.co",
  "www.deckcheck.co",
  "cubecobra.com",
  "www.cubecobra.com",
]);

const FETCH_UA = "CardScanner9000/1.0 (collection import; +https://cardscanner9000.com)";

function httpsUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error("Paste a full https link.");
  }
  if (parsed.protocol !== "https:") throw new Error("Paste a full https link.");
  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(
      "That site can't be pulled by link. Moxfield, Archidekt, MTGGoldfish, DeckCheck, and CubeCobra links work. ManaBox, Deckbox, Delver Lens, and TCGPlayer collections upload as a CSV.",
    );
  }
  return parsed;
}

function linesFromNames(rows: Array<{ name?: string; quantity?: number }>): string {
  return rows
    .map((row) => {
      const name = row.name?.trim();
      const qty = row.quantity && row.quantity > 0 ? row.quantity : 1;
      return name ? `${qty} ${name}` : "";
    })
    .filter(Boolean)
    .join("\n");
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { Accept: "application/json, text/plain, */*", "User-Agent": FETCH_UA },
    cache: "no-store",
  });
  if (!res.ok) throw new Error("That link could not be read.");
  return res.text();
}

async function archidektList(page: URL): Promise<string> {
  const id = page.pathname.match(/\/decks\/(\d+)/)?.[1];
  if (!id) throw new Error("That does not look like an Archidekt deck link.");
  const body = await fetchText(`https://archidekt.com/api/decks/${id}/`);
  const data = JSON.parse(body) as {
    cards?: Array<{
      quantity?: number;
      card?: { oracleCard?: { name?: string }; name?: string };
    }>;
  };
  const text = linesFromNames(
    (data.cards ?? []).map((row) => ({
      quantity: row.quantity,
      name: row.card?.oracleCard?.name ?? row.card?.name,
    })),
  );
  if (!text) throw new Error("That Archidekt deck has no cards.");
  return text;
}

async function goldfishList(page: URL): Promise<string> {
  const id = page.pathname.match(/\/deck(?:\/download)?\/(\d+)/)?.[1];
  if (!id) throw new Error("That does not look like an MTGGoldfish deck link.");
  const text = await fetchText(`https://www.mtggoldfish.com/deck/download/${id}`);
  if (!text.trim() || text.trim().startsWith("<")) {
    throw new Error("MTGGoldfish did not return a deck list.");
  }
  return text;
}

async function cubeList(page: URL): Promise<string> {
  const id = page.pathname.split("/").filter(Boolean).pop();
  if (!id || id === "cubecobra.com") throw new Error("That does not look like a CubeCobra link.");
  const body = await fetchText(`https://cubecobra.com/cube/api/cubeJSON/${encodeURIComponent(id)}`);
  const data = JSON.parse(body) as {
    cards?:
      | Array<{ name?: string; details?: { name?: string } }>
      | { cards?: Array<{ name?: string; details?: { name?: string } }> };
  };
  const rows = Array.isArray(data.cards) ? data.cards : data.cards?.cards ?? [];
  const text = linesFromNames(rows.map((row) => ({ name: row.details?.name ?? row.name })));
  if (!text) throw new Error("That cube has no cards.");
  return text;
}

/** Turn a public deck or cube link into the text the binder importer already reads. */
export async function collectionListFromUrl(raw: string): Promise<string> {
  const page = httpsUrl(raw);
  const host = page.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "moxfield.com") return fetchMoxfieldDecklistTextV1(page.toString());
  if (host === "archidekt.com") return archidektList(page);
  if (host === "mtggoldfish.com") return goldfishList(page);
  if (host === "deckcheck.co") return fetchDeckCheckDecklistTextV1(page.toString());
  return cubeList(page);
}
