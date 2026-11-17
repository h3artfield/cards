import { NextRequest } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import {
  listScryfallPrintingsByName,
  lookupScryfallPrintingById,
  searchScryfallCardNames,
  searchScryfallPrintings,
} from "@/lib/deck-builder/scryfall-printing-search";

/**
 * Card search for the admin.
 *  - `?q=…` (and `limit`): printings, as the catalog match picker uses it.
 *  - `?q=…&names=1`: every card with those words in its name, one per name.
 *  - `?name=…`: every printing of that exact card.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;

    const params = req.nextUrl.searchParams;

    // Add cards, step two: every printing of one exact card name, newest first.
    const name = params.get("name")?.trim();
    if (name) return jsonOk(await listScryfallPrintingsByName({ name }));

    const q = params.get("q")?.trim();
    if (!q) return jsonError("q is required");

    // Add cards, step one: every card with the typed words in its name, one row per name.
    if (params.get("names") === "1") return jsonOk(await searchScryfallCardNames({ query: q.slice(0, 120) }));

    const limit = Math.min(24, Math.max(1, Number(params.get("limit") ?? 12)));

    const uuidLike =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q);
    if (uuidLike) {
      const hit = await lookupScryfallPrintingById(q);
      return jsonOk({ results: hit ? [hit] : [] });
    }

    const results = await searchScryfallPrintings({ query: q, limit });
    return jsonOk({ results });
  } catch (err) {
    return handleRouteError(err);
  }
}
