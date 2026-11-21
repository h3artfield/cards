import { parseCardLookupResponse, type CardLookup } from "@/lib/shop-assistant/tools/card-lookup";

const SCRYFALL_USER_AGENT = process.env.SCRYFALL_USER_AGENT ?? "CardScanner9000/1.0 (https://cardscanner9000.com)";
const TIMEOUT_MS = 6000;

/**
 * Asks Scryfall which Magic cards match. Only the search words go out; the reply is cut down to
 * names, costs, type lines and rules text before anything else sees it. A failure is reported as
 * "unavailable", never as "no such card".
 */
export const lookupCards: CardLookup = async (query, signal) => {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const res = await fetch(`https://api.scryfall.com/cards/search?unique=cards&order=edhrec&q=${encodeURIComponent(query)}`, {
      headers: { Accept: "application/json", "User-Agent": SCRYFALL_USER_AGENT },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      cache: "no-store",
    });
    // Scryfall answers 404 when nothing matches.
    if (res.status === 404) return { ok: true, hits: [], total: 0 };
    if (!res.ok) return { ok: false, reason: "unavailable" };
    return { ok: true, ...parseCardLookupResponse(await res.json()) };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
};
