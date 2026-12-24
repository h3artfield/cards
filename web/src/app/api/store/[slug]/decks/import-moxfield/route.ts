import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { getDeckResolutionCatalogRuntime } from "@/lib/deck-synthesis/professor-brew-catalog-runtime-v1";
import { previewProfessorImportedDeckV111 } from "@/lib/deck-synthesis/professor-imported-deck-hydrate-v1-1-1";
import {
  fetchMoxfieldDeckV1,
  listPublicMoxfieldDecksForUserV1,
  parseMoxfieldDeckPublicIdV1,
  parseMoxfieldUsernameV1,
} from "@/lib/professor-deck-editor/moxfield-import-v1";
import {
  createEditableDeckFromScratchV1,
  handDeckIdV1,
} from "@/lib/professor-deck-editor/from-scratch-v1";
import { resolveHandDeckCommanderV1 } from "@/lib/professor-deck-editor/hand-deck-commander-v1";
import { handDeckImportOpsV1 } from "@/lib/professor-deck-editor/import-ops-v1";
import { retainImportPrints } from "@/lib/professor-deck-editor/repair-identities-server";
import { applyDeckEditOpsV1 } from "@/lib/professor-deck-editor/ops-v1";
import { createEditableDeckIfAbsentV1 } from "@/lib/professor-deck-editor/store-v1";
import type { EditableDeckCommanderV1 } from "@/lib/professor-deck-editor/types-v1";
import { lookupGoldenByName } from "../../../../../../../scripts/lib/load-golden-catalog-index";
import { authorizeDeckEditorV1 } from "../../professor/deck-editor/authorize";

export const maxDuration = 300;

const MAX_IMPORT = 10;

/**
 * Import public Commander decks from Moxfield into this customer's My decks.
 *
 * action "list" — look up a username's public commander decks.
 * action "import" — fetch one or more public deck ids/urls and save them.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const auth = await authorizeDeckEditorV1(req, slug);
    if (auth.error) return auth.error;

    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      username?: string;
      decks?: string[];
    };
    const action = body.action?.trim() || "list";

    if (action === "list") {
      const username = parseMoxfieldUsernameV1(body.username ?? "");
      if (!username) return jsonError("Enter a Moxfield username.", 400);
      try {
        const decks = await listPublicMoxfieldDecksForUserV1({ username });
        return jsonOk({ username, decks });
      } catch (err) {
        return jsonError(err instanceof Error ? err.message : "Could not reach Moxfield.", 502);
      }
    }

    if (action === "import") {
      const raw = Array.isArray(body.decks) ? body.decks : [];
      const ids = [
        ...new Set(
          raw
            .map((value) => parseMoxfieldDeckPublicIdV1(String(value ?? "")))
            .filter((id): id is string => Boolean(id)),
        ),
      ].slice(0, MAX_IMPORT);
      if (!ids.length) {
        return jsonError("Pick at least one public Moxfield deck to import.", 400);
      }

      const catalog = await getDeckResolutionCatalogRuntime();
      const imported: Array<{ deckId: string; name: string; publicId: string }> = [];
      const failed: Array<{ publicId: string; error: string }> = [];

      for (const [index, publicId] of ids.entries()) {
        if (index > 0) await new Promise((r) => setTimeout(r, 400));
        try {
          const mx = await fetchMoxfieldDeckV1(publicId);
          const commanderName = mx.commanderNames[0]!;
          const resolved = await resolveHandDeckCommanderV1(commanderName);
          if (!resolved.ok) {
            failed.push({ publicId, error: resolved.message });
            continue;
          }

          const preview = previewProfessorImportedDeckV111({
            decklist: mx.decklist,
            selectedCommanderName: commanderName,
            catalog,
          });

          let partner: EditableDeckCommanderV1 | null = null;
          const partnerName = preview.partnerName ?? mx.commanderNames[1] ?? null;
          if (partnerName) {
            const card = lookupGoldenByName(catalog, partnerName);
            if (card) {
              partner = {
                oracleId: card.oracleId,
                name: card.canonicalName,
                colorIdentity: [...(card.colorIdentity ?? [])],
              };
            }
          }

          const now = new Date().toISOString();
          let deck = createEditableDeckFromScratchV1({
            deckId: handDeckIdV1({ customerId: auth.customerId!, handle: randomUUID() }),
            customerId: auth.customerId!,
            storeId: auth.storeId!,
            storeSlug: slug,
            commander: resolved.commander,
            partner,
            deckName: mx.name,
            now,
          });

          const ops = handDeckImportOpsV1({ cards: preview.cards });
          if (ops.length > 0) {
            deck = applyDeckEditOpsV1({ deck, ops, now }).deck;
          }

          const stored = await createEditableDeckIfAbsentV1(retainImportPrints(deck,mx.decklist));
          imported.push({ deckId: stored.deckId, name: stored.deckName, publicId });
        } catch (err) {
          failed.push({
            publicId,
            error: err instanceof Error ? err.message : "Import failed.",
          });
        }
      }

      return jsonOk({
        imported,
        failed,
        truncated: raw.length > MAX_IMPORT,
        maxImport: MAX_IMPORT,
      });
    }

    return jsonError('action must be "list" or "import"', 400);
  } catch (err) {
    return handleRouteError(err);
  }
}
