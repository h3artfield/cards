import type { NextRequest } from "next/server";
import { readConversationMemory } from "@/lib/professor-deck-editor/conversation-memory";
import { accessConversation } from "@/lib/professor-deck-editor/conversation-store";
import { authorizeDeckEditorV1 } from "../deck-editor/authorize";

type Context = { params: Promise<{ slug: string }> };
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization, Origin" };
const failure = (status: number, error: string) => Response.json({ error }, { status, headers });
const conflict = () => failure(409, "The account or conversation changed. Reload before continuing.");
const requestLimit = 128 * 1024;

function allowedOrigin(req: NextRequest) {
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return false;
  const origin = req.headers.get("origin");
  if (origin === null) {
    return (
      req.method === "GET" ||
      site === "same-origin" ||
      (!req.headers.has("cookie") && /^Bearer /i.test(req.headers.get("authorization") ?? ""))
    );
  }
  // A reverse proxy can supply the public HTTPS protocol. Do not allow an
  // arbitrary forwarded host or a sibling shop on the same parent domain.
  const url = new URL(req.url);
  const host = req.headers.get("host") || url.host;
  const protocol =
    req.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https" ? "https:" : url.protocol;
  return origin === protocol + "//" + host;
}

// Also bound requests with no Content-Length, including chunked transfers.
async function body(req: NextRequest): Promise<unknown> {
  if (Number(req.headers.get("content-length")) > requestLimit) throw new RangeError();
  const reader = req.body?.getReader();
  if (!reader) return;
  let bytes = 0;
  const parts: Uint8Array[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > requestLimit) {
      await reader.cancel();
      throw new RangeError();
    }
    parts.push(value);
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts)));
}

async function respond(req: NextRequest, { params }: Context) {
  try {
    if (!allowedOrigin(req)) return failure(403, "Open the Professor in the store where you signed in.");
    const auth = await authorizeDeckEditorV1(req, (await params).slug);
    if (auth.error) {
      for (const [key, value] of Object.entries(headers)) auth.error.headers.set(key, value);
      return auth.error;
    }
    const { storeId, customerId } = auth;
    const deckId=new URL(req.url).searchParams.get("deck")??undefined;
    if(deckId!==undefined){
      if(!/^[-a-zA-Z0-9_.:]{1,250}$/.test(deckId)||/^\.{1,2}$/.test(deckId))return failure(400,"Invalid deck.");
      const {getEditableDeckV1}=await import("@/lib/professor-deck-editor/store-v1");
      const deck=await getEditableDeckV1(deckId);
      if(!deck||deck.storeId!==storeId||deck.customerId!==customerId||deck.storeSlug!==(await params).slug)
        return failure(404,"Deck not found.");
    }
    if (req.method === "GET") {
      return Response.json(await accessConversation(storeId, customerId,undefined,deckId), { headers });
    }
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
      return failure(415, "Send the conversation as JSON.");
    let raw: unknown;
    try {
      raw = await body(req);
    } catch (e) {
      return e instanceof RangeError
        ? failure(413, "Please shorten the conversation.")
        : failure(400, "Invalid JSON.");
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      return failure(400, "Invalid conversation request.");
    const { scope, revision, memory: input } = raw as Record<string, unknown>;
    const forget = req.method === "DELETE";
    const fields = forget ? ["scope", "revision"] : ["scope", "revision", "memory"];
    if (
      Object.keys(raw).some((key) => !fields.includes(key)) ||
      typeof scope !== "string" ||
      !scope ||
      typeof revision !== "number" ||
      !Number.isSafeInteger(revision) ||
      revision < 0
    )
      return failure(400, "Check the conversation scope and revision.");
    const memory = forget ? null : readConversationMemory(input);
    if (memory === undefined) return failure(400, "Invalid conversation. Please shorten it and try again.");
    const result = await accessConversation(storeId, customerId, { scope, revision, memory },deckId);
    return result ? Response.json(result, { headers }) : conflict();
  } catch {
    return failure(503, "The Professor’s memory is temporarily unavailable. Please try again.");
  }
}

export { respond as GET, respond as PUT, respond as DELETE };
