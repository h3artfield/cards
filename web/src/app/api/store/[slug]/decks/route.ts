import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { conversationScope } from "@/lib/professor-deck-editor/conversation-store";
import { jsonOk, handleRouteError } from "@/lib/api-utils";
import { listCustomerSavedDecks } from "@/lib/customer-saved-decks/customer-saved-deck-store";
import {
  attachDeckEventAssignmentsV1,
  mergeCustomerDeckListV1,
} from "@/lib/professor-deck-editor/deck-list-v1";
import { listEditableDecksV1 } from "@/lib/professor-deck-editor/store-v1";
import { deckEventAssignmentsByDeckIdV1 } from "@/lib/store-calendar/deck-event-assignments-v1";
import { loadCustomer } from "@/lib/auth/customer-auth";
import { authorizeDeckEditorV1 } from "../professor/deck-editor/authorize";

export const maxDuration = 120;

/**
 * Every deck this customer has at this store, however it was made.
 *
 * Merged server-side rather than in the page, because "which collection is this
 * deck in" is a storage detail and the answer differs per deck.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const auth = await authorizeDeckEditorV1(req, slug);
    if (auth.error) return auth.error;

    /**
     * Settled rather than all: these are two independent collections, and a
     * missing index on one of them used to take down the whole page. A customer
     * losing sight of decks they could see yesterday is far worse than a
     * customer seeing most of them with a note about the rest.
     */
    const [editable, saved] = await Promise.allSettled([
      listEditableDecksV1({ customerId: auth.customerId!, storeSlug: slug }),
      listCustomerSavedDecks({ customerId: auth.customerId!, storeSlug: slug }),
    ]);

    const partial: string[] = [];
    if (editable.status === "rejected") {
      console.error("[decks] editable deck query failed", editable.reason);
      partial.push("decks you started by hand");
    }
    if (saved.status === "rejected") {
      console.error("[decks] saved deck query failed", saved.reason);
      partial.push("decks the Professor built");
    }

    // Both gone means the failure is not partial, and pretending otherwise
    // would show an empty shelf as though the customer owned nothing.
    if (editable.status === "rejected" && saved.status === "rejected") {
      throw editable.reason;
    }

    const editableDecks = editable.status === "fulfilled" ? editable.value : [];
    /**
     * Do not score shelf COS here. Loading the full resolution catalog and
     * scoring every editable deck in one request OOMs Cloud Run
     * (heap limit → signal 6 → 503 on /decks). COS still runs on demand in
     * editor / report surfaces.
     */
    const cosByDeckId = new Map();

    const merged = mergeCustomerDeckListV1({
      editableDecks,
      savedDecks: saved.status === "fulfilled" ? saved.value : [],
      cosByDeckId,
    });

    const customer = await loadCustomer(auth.customerId!);
    const assignmentsByDeckId = await deckEventAssignmentsByDeckIdV1({
      storeId: auth.storeId!,
      customerId: auth.customerId!,
      email: customer?.email,
    });

    // Same account-scoped device key used by the editor, without fetching chat history.
    const scope=conversationScope(auth.storeId!,auth.customerId!);
    const response=jsonOk({
      decks: attachDeckEventAssignmentsV1(merged, assignmentsByDeckId).map(deck=>({
        ...deck,
        fitPreferenceKey:"professor:deck-fit:1:"+createHash("sha256").update(JSON.stringify([slug,scope,deck.deckId])).digest("hex"),
      })),
      partialFailure: partial.length ? `Could not load ${partial.join(" or ")}.` : null,
    });
    response.headers.set("Cache-Control","private, no-store");
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
