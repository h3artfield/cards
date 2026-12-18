import type { NextRequest } from "next/server";
import { randomUUID, createHash } from "node:crypto";
import { authorizeDeckEditorV1 } from "../authorize";
import { getDeckResolutionCatalogRuntime } from "@/lib/deck-synthesis/professor-brew-catalog-runtime-v1";
import {
  getCommanderSearchCatalogRuntime,
  isPaperEligibleCommanderNameFast,
} from "@/lib/deck-synthesis/professor-commander-search-catalog-v1";
import { lookupGoldenByName } from "../../../../../../../../scripts/lib/load-golden-catalog-index";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { searchDeckEditorCardsV1 } from "@/lib/professor-deck-editor/card-search-v1";
import { createEditableDeckFromScratchV1, handDeckIdV1 } from "@/lib/professor-deck-editor/from-scratch-v1";
import { createEditableDeckIfAbsentV1 } from "@/lib/professor-deck-editor/store-v1";
import {
  favorites,
  leaders,
  construct,
  DraftIssue,
  eligible,
} from "@/lib/professor-deck-editor/around-server";
import { professorBulletins } from "@/lib/professor-deck-editor/bulletins-server";
import { artworkIndex, artTag, type ArtPrint } from "@/lib/professor-deck-editor/artwork";
import { scryfallPost } from "@/lib/processing/scryfall-client";
import { checkRateLimit } from "@/lib/auth/rate-limit";
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params,
      auth = await authorizeDeckEditorV1(req, slug);
    if (auth.error) return auth.error;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return jsonError("Invalid draft", 400);
    const search = typeof body.q === "string";
    if (!checkRateLimit("around:" + auth.customerId + ":" + search, search ? 100 : 25, 60000))
      return jsonError("Please pause before trying again.", 429);
    let cat = await getDeckResolutionCatalogRuntime();
    if (search)
      return jsonOk({
        hits: searchDeckEditorCardsV1({
          catalog: cat,
          query: body.q.slice(0, 140),
          commanderColorIdentity: [],
          boardsByOracleId: new Map(),
        }).hits.slice(0, 9),
      });
    const desired = new Map<string, ArtPrint>();
    const printIds = new Map<string, string>();
    let ids = body.ids;
    if (Array.isArray(body.picks)) {
      if (!body.picks.length || body.picks.length > 30) return jsonError("Choose 1–30 different cards.", 400);
      const tag = artTag(body.tag);
      if (body.tag != null && !tag) return jsonError("Invalid artwork subject.", 400);
      const prints = tag ? (await artworkIndex(tag)).prints : [];
      ids = [];
      for (const pick of body.picks) {
        if (typeof pick?.name !== "string" || pick.name.length > 240)
          return jsonError("Invalid selection.", 400);
        const match = lookupGoldenByName(cat, pick.name);
        if (!match) return jsonError("I couldn’t resolve " + pick.name + " in the current catalog.", 422);
        if (tag) {
          const printing = prints.find((p) => p.id === pick.id && p.name === pick.name);
          if (!printing) return jsonError("I couldn’t recheck that artwork. Refresh the search.", 409);
          desired.set(match.oracleId, printing);
        } else if (pick.id) {
          if (typeof pick.id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(pick.id))
            return jsonError("I couldn't verify that printing. Refresh the list and try again.", 409);
          printIds.set(match.oracleId, pick.id);
        }
        ids.push(match.oracleId);
      }
    }
    if (!Array.isArray(ids) || !ids.every((s: unknown) => typeof s === "string"))
      return jsonError("Select cards first.", 400);
    if (printIds.size) {
      // A shop or binder result may use a specific printing without an art tag.
      // Verify only the public card IDs, never client supplied metadata or URLs.
      const prints = await scryfallPost("https://api.scryfall.com/cards/collection", {
        identifiers: [...printIds.values()].map((id) => ({ id })),
      })
        .then(async (res) => (res.ok ? (await res.json()).data : null))
        .catch(() => null);
      if (!Array.isArray(prints))
        return jsonError("I couldn't recheck the selected printings. Please retry.", 503);
      for (const [oracle, id] of printIds) {
        const row = prints.find(
          (p) => p?.id === id && p.oracle_id === oracle && p.games?.includes("paper") && !p.digital,
        );
        if (!row?.set || !row.collector_number || !row.lang)
          return jsonError("A printing no longer matches the chosen card. Refresh your list.", 409);
        desired.set(oracle, {
          id,
          name: row.name,
          set: row.set,
          number: row.collector_number,
          setName: row.set_name ?? row.set,
          language: row.lang,
          illustration: row.illustration_id ?? row.id,
          kind: row.type_line ?? "",
        });
      }
    }
    // New paper sets may postdate the eligibility ledger. Only fill absent
    // entries for exact printings confirmed by a paper-only artwork search
    // or by Scryfall's paper flag above. Never mutate the shared catalog,
    // override an existing ruling or bypass the normal legality review.
    const additions = [...desired.keys()].filter((id) => !cat.paperByOracleId.has(id));
    if (additions.length) {
      cat = { ...cat, paperByOracleId: new Map(cat.paperByOracleId) };
      for (const id of additions)
        cat.paperByOracleId.set(id, {
          paperEligible: true,
          paperPopulationFrame: "PAPER",
          hasPaperPrinting: true,
        });
    }
    const [cc, news] = await Promise.all([getCommanderSearchCatalogRuntime(), professorBulletins()]);
    const seeds = favorites(cat, ids, news.rows),
      can = (n: string) => isPaperEligibleCommanderNameFast(cc, n);
    if (!body.name) return jsonOk({ choices: leaders(cat, seeds, can, news.rows) });
    const c = typeof body.name === "string" && lookupGoldenByName(cat, body.name);
    if (!c || !can(c.canonicalName) || !eligible(cat, c, news.rows) || ![1, 2, 3, 4, 5].includes(body.target))
      return jsonError("Choose a legal commander and bracket.", 422);
    const deck = createEditableDeckFromScratchV1({
      deckId: handDeckIdV1({ customerId: auth.customerId!, handle: randomUUID() }),
      customerId: auth.customerId!,
      storeId: auth.storeId!,
      storeSlug: slug,
      commander: { name: c.canonicalName, oracleId: c.oracleId, colorIdentity: c.colorIdentity },
      now: new Date().toISOString(),
    });
    const draft = await construct(cat, deck, seeds, body.target, news.rows);
    for (const row of [deck.commander, ...deck.cards, ...(deck.baselineCards ?? [])]) {
      const p = row.oracleId && desired.get(row.oracleId);
      if (p)
        row.printing = {
          scryfallId: p.id,
          setCode: p.set,
          collectorNumber: p.number,
          setName: p.setName,
          language: p.language ?? "en",
          imageNormal:
            "https://cards.scryfall.io/normal/front/" + p.id[0] + "/" + p.id[1] + "/" + p.id + ".jpg",
        };
    }
    const hash = createHash("sha256")
      .update(JSON.stringify([deck.commander, deck.cards, deck.bracket]))
      .digest("hex");
    if (!body.save) return jsonOk({ draft, hash });
    if (body.save !== hash) return jsonError("The draft changed. Preview again before saving.", 409);
    // Retry of a confirmed preview must not create a second deck. Scope the
    // idempotency key to this customer, shop and the server-verified draft.
    if (body.requestId != null) {
      if (typeof body.requestId !== "string" || !/^[-a-f0-9]{36}$/i.test(body.requestId))
        return jsonError("Invalid save request.", 400);
      const handle = createHash("sha256")
        .update(JSON.stringify([auth.storeId, auth.customerId, hash, body.requestId]))
        .digest("hex")
        .slice(0, 32);
      deck.deckId = handDeckIdV1({ customerId: auth.customerId!, handle });
    }
    return jsonOk({ deckId: (await createEditableDeckIfAbsentV1(deck)).deckId });
  } catch (e) {
    return e instanceof DraftIssue ? jsonError(e.message, 422) : handleRouteError(e);
  }
}
