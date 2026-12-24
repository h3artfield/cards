import { NextRequest } from "next/server";
import { jsonOk, handleRouteError } from "@/lib/api-utils";
import { listScryfallPrintingsByName } from "@/lib/deck-builder/scryfall-printing-search";

export const maxDuration = 60;

/** Every paper printing of one card, newest first, so the deck can show a chosen frame. */
export async function GET(req: NextRequest) {
  try {
    const name = req.nextUrl.searchParams.get("name")?.trim() ?? "";
    if (!name) return jsonOk({ printings: [] });
    const listed = await listScryfallPrintingsByName({ name });
    return jsonOk({
      printings: listed.printings.map((printing) => ({
        scryfallId: printing.scryfallId,
        setCode: printing.setCode,
        setName: printing.setName ?? "",
        collectorNumber: printing.collectorNumber,
        language: printing.language ?? "en",
        artist: printing.artist,
        imageNormal: printing.imageNormal ?? "",
      })),
      truncated: listed.truncated,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
