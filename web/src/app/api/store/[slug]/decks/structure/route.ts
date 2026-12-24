import { resolveCatalogRows } from "@/lib/deck-builder/resolve-catalog-rows";
import { getCommanderSearchCatalogRuntime, isPaperEligibleCommanderNameFast } from "@/lib/deck-synthesis/professor-commander-search-catalog-v1";
import type { NextRequest } from "next/server";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { getCustomerSavedDeck } from "@/lib/customer-saved-decks/customer-saved-deck-store";
import { getSolDirectedBuildJobV111 } from "@/lib/deck-synthesis/professor-sol-directed-build-job-store-v1-1-1";
import { rosterFromEditableDeck } from "@/lib/professor-deck-editor/deck-list-v1";
import { createEditableDeckFromBuildV1, editableDeckIdV1 } from "@/lib/professor-deck-editor/from-build-v1";
import { getEditableDeckV1 } from "@/lib/professor-deck-editor/store-v1";
import { parseBrief } from "@/lib/professor-deck-editor/deck-fit";
import { deckScores } from "@/lib/professor-deck-editor/structure-server";
import { mainboardLibraryCountV1 } from "@/lib/professor-deck-editor/types-v1";
import { authorizeDeckEditorV1 } from "../../professor/deck-editor/authorize";

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const auth = await authorizeDeckEditorV1(req, slug);
    if (auth.error) return auth.error;
    const { customerId, storeId } = auth;
    const deckId = req.nextUrl.searchParams.get("deckId");
    const source = req.nextUrl.searchParams.get("source");
    if (
      !deckId ||
      deckId.length > 512 ||
      deckId.includes("/") ||
      /^\.{1,2}$/.test(deckId) ||
      (source !== "professor" && source !== "hand")
    )
      return jsonError("Invalid deck or source", 400);
    const missing = () => jsonError("Deck not found", 404);
    const owned = (row: { customerId: string; storeSlug: string; storeId: string }) =>
      row.customerId === customerId && row.storeSlug === slug && row.storeId === storeId;
    let deck = await getEditableDeckV1(deckId);
    const unopened = !deck;
    let colorIdentity: string[] | undefined;
    if (!deck) {
      if (source !== "professor") return missing();
      const saved = await getCustomerSavedDeck(deckId);
      if (!saved || !owned(saved) || saved.id !== deckId || editableDeckIdV1(saved) !== deckId)
        return missing();
      const view = await getSolDirectedBuildJobV111(saved.buildId);
      if (
        !view ||
        view.job.userId !== customerId ||
        view.job.storeId !== storeId ||
        view.job.storeSlug !== slug ||
        view.job.buildId !== saved.buildId
      )
        return missing();
      if (!view.result) return jsonOk({ score: null });
      // Pure conversion. Opening the shelf must never create a working copy.
      const created = createEditableDeckFromBuildV1({
        job: view.job,
        result: view.result,
        now: saved.updatedAt,
      });
      if (!created.ok) return jsonOk({ score: null });
      deck = created.deck;
      if (Array.isArray(view.result.commander?.colorIdentity)) colorIdentity = deck.commander.colorIdentity;
    }
    if (deck.deckId !== deckId || !owned(deck) || Boolean(deck.buildId) !== (source === "professor"))
      return missing();
    if (req.nextUrl.searchParams.get("binder") === "types") {
      const rows = rosterFromEditableDeck(deck);
      const [lookup, catalog] = await Promise.all([
        resolveCatalogRows(rows).catch(() => null),
        getCommanderSearchCatalogRuntime().catch(() => null),
      ]);
      const response = jsonOk({
        roster: rows.map((row) => ({
          ...row,
          typeLine: lookup?.(row)?.typeLine,
          canBeCommander: catalog ? isPaperEligibleCommanderNameFast(catalog, row.name) : undefined,
        })),
      });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    const preference=req.headers.get("X-Deck-Fit");
    let brief=null;
    if(preference){
      try{brief=parseBrief(decodeURIComponent(preference))}catch{ /* Invalid header */ }
      if(!brief)return jsonError("Choose a valid deck theme.",400);
    }
    const result=await deckScores(deck,brief);
    const response = jsonOk({
      score:result?.score??null,
      fit:result?.fit??null,
      ...(unopened
        ? { roster: rosterFromEditableDeck(deck), colorIdentity, libraryCount: mainboardLibraryCountV1(deck) }
        : {}),
    });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
