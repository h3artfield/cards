import { NextRequest } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { getDeckResolutionCatalogRuntime } from "@/lib/deck-synthesis/professor-brew-catalog-runtime-v1";
import { getSolDirectedBuildJobV111 } from "@/lib/deck-synthesis/professor-sol-directed-build-job-store-v1-1-1";
import { prepareReviewSwap } from "@/lib/professor-deck-editor/review-swap-v1";
import { getEditableDeckV1, mutateEditableDeckV1 } from "@/lib/professor-deck-editor/store-v1";
import { authorizeDeckEditorV1 } from "../../deck-editor/authorize";

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const auth = await authorizeDeckEditorV1(req, slug);
    if (auth.error) return auth.error;
    const body = await req.json().catch(() => null);
    const clean = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const deckId = clean(body?.deckId),
      buildId = clean(body?.buildId),
      cut = clean(body?.cut),
      add = clean(body?.add);
    if (
      !deckId ||
      deckId.includes("/") ||
      !buildId ||
      !cut ||
      !add ||
      !Number.isSafeInteger(body.revision) ||
      !Number.isSafeInteger(body.reviewRevision)
    )
      return jsonError("Select a saved review and refresh the deck before applying this pair.", 400);
    const deck = await getEditableDeckV1(deckId);
    if (
      !deck ||
      deck.deckId !== deckId ||
      deck.customerId !== auth.customerId ||
      deck.storeSlug !== slug ||
      deck.storeId !== auth.storeId
    )
      return jsonError("Deck not found", 404);
    if (
      deck.professorReview?.buildId !== buildId ||
      deck.revision !== body.revision ||
      deck.professorReview.atRevision !== body.reviewRevision
    )
      return jsonError("The deck or review changed. Refresh this deck.", 409);
    const [view, catalog] = await Promise.all([
      getSolDirectedBuildJobV111(buildId),
      getDeckResolutionCatalogRuntime(),
    ]);
    const plan = prepareReviewSwap(
      deck,
      view,
      { cut, add, buildId, revision: body.revision, reviewRevision: body.reviewRevision },
      catalog,
    );
    if (plan.error !== undefined) return jsonError(plan.error, plan.status);
    const result = await mutateEditableDeckV1({
      deckId,
      customerId: auth.customerId,
      ...plan,
      atomic: true,
      expectedRevision: body.revision,
    });
    if (!result.ok) return jsonError(result.message, result.failure === "NOT_FOUND" ? 404 : 409);
    return jsonOk({ revision: result.deck.revision });
  } catch (err) {
    return handleRouteError(err);
  }
}
