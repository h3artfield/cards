import { playableCopy } from "@/lib/collection/owned-index";
import {replayEvidence} from "@/lib/professor-deck-editor/replay-evidence";
import { planThemeChange, readTheme } from "@/lib/professor-deck-editor/retheme";
import { themeCatalog } from "@/lib/professor-deck-editor/theme-catalog-server";
import type { NextRequest } from "next/server";
import { authorizeDeckEditorV1 } from "../authorize";
import { deckIdFromRequestV1 } from "../deck-key";
import { getEditableDeckV1 } from "@/lib/professor-deck-editor/store-v1";
import { workshopEvidence } from "@/lib/professor-deck-editor/workshop-server";
import { getDeckResolutionCatalogRuntime } from "@/lib/deck-synthesis/professor-brew-catalog-runtime-v1";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const auth = await authorizeDeckEditorV1(req, slug);
    if (auth.error) return auth.error;
    const id = deckIdFromRequestV1(req, auth.customerId);
    const deck = id ? await getEditableDeckV1(id) : null;
    if (!deck || deck.customerId !== auth.customerId || deck.storeId !== auth.storeId||deck.storeSlug!==slug)
      return jsonError("Deck not found", 404);
    const query = req.nextUrl.searchParams.get("card")?.trim() ?? "";
    if (query.length > 150) return jsonError("Enter one card name.");
    const onlyOwned=req.nextUrl.searchParams.get("owned")==="1";
    const [catalog,collection]=await Promise.all([getDeckResolutionCatalogRuntime(),onlyOwned?import("@/lib/storage/data-store").then(m=>m.dataStore.getCollectionCards(deck.storeId,deck.customerId)):null])
    const owned=collection?{goal:req.nextUrl.searchParams.get("goal")??"Balance",cards:collection.filter(c=>playableCopy(c)&&c.storeId===deck.storeId&&c.customerId===deck.customerId).map(c=>({name:c.displayName,oracleId:c.oracleId??null}))}:undefined;
    const evidence = await workshopEvidence(deck,catalog,query,false,owned);
    const result = jsonOk({...evidence, replays:replayEvidence(evidence.cards)});
    result.headers.set("Cache-Control", "private, no-store");
    return result;
  } catch (error) {
    return handleRouteError(error);
  }
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const auth = await authorizeDeckEditorV1(req, slug);
    if (auth.error) return auth.error;
    const id = deckIdFromRequestV1(req, auth.customerId);
    const deck = id ? await getEditableDeckV1(id) : null;
    if (
      !deck ||
      deck.customerId !== auth.customerId ||
      deck.storeId !== auth.storeId ||
      deck.storeSlug !== slug
    )
      return jsonError("Deck not found", 404);
    const body = await req.json();
    if (body?.revision !== deck.revision)
      return jsonError("The deck changed. Refresh before redesigning.", 409);
    const goal =
      typeof body.prompt === "string" && body.prompt.length <= 1500 ? readTheme(body.prompt) : null;
    if (
      !goal ||
      !Array.isArray(body.locked) ||
      body.locked.length > 150 ||
      body.locked.some((n: unknown) => typeof n !== "string" || n.length > 240)
    )
      return jsonError("Specify the two creature types and the cards to protect.", 400);
    const rows = await themeCatalog();
    try {
      if (body.choice != null && body.choice !== "keep" && body.choice !== "switch")
        return jsonError("Choose a commander plan.", 400);
      const preview = planThemeChange(deck, rows, goal, body.locked, body.choice);
      const res = jsonOk(preview);
      res.headers.set("Cache-Control", "private, no-store");
      return res;
    } catch (err) {
      return jsonError(err instanceof Error ? err.message : "I could not verify that rebuild.", 422);
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
