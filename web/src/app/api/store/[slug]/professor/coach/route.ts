import { deckIntent } from "@/lib/professor-deck-editor/deck-intent";
import type { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { getEditableDeckV1 } from "@/lib/professor-deck-editor/store-v1";
import { authorizeDeckEditorV1 } from "../deck-editor/authorize";
import { coach, coachContext, parseQuestion, generalAssistant } from "./advice";
import { coachLimits, lookupCoach, previewLabel } from "@/lib/professor-deck-editor/coach-lookup";

function answer(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

// Only advice. Edits, rule checks and persistence stay in the existing editor.
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const auth = await authorizeDeckEditorV1(req, slug);
    if (auth.error) return auth.error;
    if (!checkRateLimit(`coach:${auth.storeId}:${auth.customerId}`, 20, 60000))
      return answer({ error: "Take a short break and ask again in a minute." }, 429);
    if (Number(req.headers.get("content-length")) > 65536)
      return answer({ error: "Please shorten the conversation." }, 413);
    const body = await req.json().catch(() => null);
    if (body?.memoryScope !== undefined) {
      const { conversationScope } = await import("@/lib/professor-deck-editor/conversation-store");
      if (body.memoryScope !== conversationScope(auth.storeId,auth.customerId))
        return answer({ memoryChanged:true, error:"Your account changed. Refresh the conversation." },409);
    }
    const request = parseQuestion(body);
    if (!request) return answer({ error: "Choose a saved deck and ask a short question." }, 400);

    if(request.assistant&&request.surface)return answer(await generalAssistant(auth.storeId,request,undefined,slug));
    const deck = await getEditableDeckV1(request.deckId);
    if (
      !deck ||
      deck.customerId !== auth.customerId ||
      deck.storeId !== auth.storeId ||
      deck.storeSlug !== slug
    ) {
      return answer({ error: "Deck not found" }, 404);
    }
    if (request.revision !== undefined && request.revision !== deck.revision) {
      return answer({ error: "Your deck changed. Refresh the editor and ask again." }, 409);
    }
    if(body?.deckMemoryScope!==undefined){
      const {conversationScope}=await import("@/lib/professor-deck-editor/conversation-store");
      if(body.deckMemoryScope!==conversationScope(auth.storeId,auth.customerId,request.deckId))
        return answer({memoryChanged:true,error:"Your deck conversation changed. Refresh and try again."},409);
    }
    const context = coachContext(deck, request);
    request.locked = context.locked;
    request.limits = await coachLimits(deck, request, context.rules);
    if (request.assistant) return answer(await coach(deck,request));
    const direct = await lookupCoach(deck, request);
    if (direct?.interaction) {
      // A rules explanation can use public Oracle text. Ownership, store stock
      // and financial answers are always rendered directly, outside the model.
      const explanation = await coach(deck, {
        ...request,
        cardReference: direct.reply.slice(0, 3600),
        proposals: [],
      }).catch(() => null);
      if (explanation?.mode === "model")
        return answer({
          reply: explanation.reply,
          mode: "model",
          intent: "ask",
          sources: direct.sources,
          grounded: true,
        });
    }
    if (direct) return answer({ ...direct, intent: "ask" });
    const reply = await coach(deck, request);
    const pair = reply.proposalIndex === undefined ? undefined : request.proposals[reply.proposalIndex];
    const preview = pair && !request.explainResult ? previewLabel(request, pair) : undefined;
    return answer({
      ...reply,
      ...(preview ? { reply: preview, mode: "local" } : {}),
      intent: deckIntent(request.messages.at(-1)!.content, reply.intent),
      ...(pair && !request.explainResult
        ? {
            action: {
              type: "swap",
              cards: [pair.out, pair.in],
              proposalIndex: reply.proposalIndex,
              revision: deck.revision,
            },
          }
        : {}),
    });
  } catch {
    return answer({ error: "I couldn’t read your saved deck. Please try again." }, 500);
  }
}
