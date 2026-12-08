import { NextRequest, NextResponse } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { requireCustomerAtStore } from "@/lib/auth/customer-store-binding";
import {
  autocompleteScryfallCardNames,
  listScryfallPrintingsByName,
  lookupScryfallPrintingById,
} from "@/lib/deck-builder/scryfall-printing-search";
import { scryfallFetch } from "@/lib/processing/scryfall-client";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const context = await requireCustomerAtStore(req, slug);
    if (context instanceof NextResponse) return context;

    const q = req.nextUrl.searchParams.get("q")?.trim();
    if (!q) return jsonError("q is required");

    const lookup = (attempts: number) => (url: string) =>
      scryfallFetch(url, { signal: req.signal, attempts });

    if (req.nextUrl.searchParams.get("suggest") === "1") {
      const names = await autocompleteScryfallCardNames(q.slice(0, 80), lookup(1));
      return jsonOk({ names });
    }

    const uuidLike =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q);
    if (uuidLike) {
      const hit = await lookupScryfallPrintingById(q);
      return jsonOk({ results: hit ? [hit] : [], total: hit ? 1 : 0 });
    }

    const name = q.replace(/^!\s*"?|"$/g, "").replace(/["\\]/g, "").replace(/\s+/g, " ").trim();
    const found = await listScryfallPrintingsByName({ name, fetcher: lookup(2) });
    return jsonOk({
      results: found.printings,
      total: found.total,
      failed: found.failed && found.printings.length === 0,
    });
  } catch (err) {
    if (req.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
      return new Response(null, { status: 499 });
    }
    return handleRouteError(err);
  }
}
