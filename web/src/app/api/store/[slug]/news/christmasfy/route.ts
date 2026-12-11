import { execFile } from "node:child_process";
import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import {
  CHRISTMAS_GALLERY_ORIGIN,
  parseGalleryLimit,
  publicChristmasCard,
} from "@/lib/christmas-gallery";
import { catalogCardFromScryfall } from "@/lib/deck-builder/scryfall-catalog";
import {
  autocompleteScryfallCardNames,
  listScryfallPrintingsByName,
} from "@/lib/deck-builder/scryfall-printing-search";
import { scryfallFetch } from "@/lib/processing/scryfall-client";
import { CHRISTMAS_PLAN, paintingBrief } from "@/lib/christmasfy-brief";
import { addChristmasCard, listChristmasCards } from "@/lib/lodge-christmas-cards";
import { dataStore } from "@/lib/storage/data-store";

export const maxDuration = 90;

const PROMPT = "Paint a new Magic card illustration of this same creature as a Christmas myth. Keep the creature immediately recognizable. Invent one bold idea that could only belong to this animal, and compose the whole painting around that idea. Carry the season in the light, the color, and a change in the creature's own magic or body. Choose one mood and commit to it. Paint a finished illustration with designed shapes, a single focal point, and the richness of oil or gouache. Full-bleed portrait, 3:4, edge to edge. Return only the painting.";
const MODEL =
  "https://aiplatform.googleapis.com/v1/projects/trading-card-buyback-dev/locations/global/publishers/google/models/gemini-nano-banana-3:generateContent";
const HOUR_MS = 60 * 60 * 1000;
const HOUR_CAP = 12;
const recent = new Map<string, number[]>();

function storeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function caller(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}

function allowed(ip: string): boolean {
  const now = Date.now();
  const stamps = (recent.get(ip) ?? []).filter((at) => now - at < HOUR_MS);
  if (stamps.length >= HOUR_CAP) {
    recent.set(ip, stamps);
    return false;
  }
  stamps.push(now);
  recent.set(ip, stamps);
  return true;
}

function gcloudToken(): Promise<string> {
  const bin =
    process.platform === "win32"
      ? "C:\\Users\\h3art\\AppData\\Local\\Google\\Cloud SDK\\google-cloud-sdk\\bin\\gcloud.cmd"
      : "gcloud";
  const command = process.platform === "win32" ? "powershell.exe" : bin;
  const args =
    process.platform === "win32"
      ? ["-NoProfile", "-Command", `& '${bin}' auth print-access-token`]
      : ["auth", "print-access-token"];
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 20_000, windowsHide: true }, (err, stdout) => {
      const token = String(stdout ?? "").trim();
      if (err || !token) reject(err ?? new Error("no token"));
      else resolve(token);
    });
  });
}

async function vertexToken(): Promise<string> {
  try {
    const res = await fetch(
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
      { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(1500) },
    );
    if (res.ok) {
      const body = (await res.json()) as { access_token?: string };
      if (body.access_token) return body.access_token;
    }
  } catch {
    /* This machine is not Cloud Run. */
  }
  return gcloudToken();
}

function plannerText(body: unknown): string | null {
  const content = (body as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const text = content
    .map((part) => (part && typeof part === "object" && "text" in part ? String((part as { text?: unknown }).text ?? "") : ""))
    .join(" ");
  return text.trim() || null;
}

/** Look at the card and write the brief the painter will follow. A miss falls back to the standing prompt. */
async function planChristmasPrompt(bytes: Buffer, mime: string): Promise<string | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;
  const model = process.env.MAGIC_NEWS_MODEL?.trim() || "gpt-5.4-mini";
  const request: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: "You write one painting brief. Return only the brief." },
      {
        role: "user",
        content: [
          { type: "text", text: CHRISTMAS_PLAN },
          { type: "image_url", image_url: { url: `data:${mime};base64,${bytes.toString("base64")}`, detail: "high" } },
        ],
      },
    ],
  };
  if (/^(gpt-5|gpt-6)/i.test(model)) {
    request.reasoning_effort = "none";
    request.max_completion_tokens = 400;
  } else {
    request.max_tokens = 400;
  }
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return null;
  const text = plannerText(await res.json());
  return text ? paintingBrief(text) : null;
}

function artAddress(raw: Record<string, unknown>): string | null {
  const card = catalogCardFromScryfall(raw);
  const url = card?.imageArtCrop || card?.imageNormal;
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    if (host !== "cards.scryfall.io" && host !== "api.scryfall.com") return null;
    return url;
  } catch {
    return null;
  }
}

function withGalleryCors(response: NextResponse, cache: boolean) {
  response.headers.set("Access-Control-Allow-Origin", CHRISTMAS_GALLERY_ORIGIN);
  response.headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type");
  response.headers.set("Vary", "Origin");
  if (cache) response.headers.set("Cache-Control", "public, max-age=300");
  return response;
}

export function OPTIONS(req: NextRequest) {
  if (req.nextUrl.searchParams.get("gallery") !== "1") return new NextResponse(null, { status: 204 });
  return withGalleryCors(new NextResponse(null, { status: 204 }), false);
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const gallery = req.nextUrl.searchParams.get("gallery") === "1";
    const store = await dataStore.getStoreBySlug(storeSlug(slug));
    if (!store) {
      const missing = jsonError("Store not found", 404);
      return gallery ? withGalleryCors(missing, false) : missing;
    }
    if (gallery) {
      let limit: number | null;
      try {
        limit = parseGalleryLimit(req.nextUrl.searchParams.get("limit"));
      } catch (err) {
        return withGalleryCors(jsonError(err instanceof Error ? err.message : "Limit has to be a whole number"), false);
      }
      const cards = await listChristmasCards(store.id, { limit });
      return withGalleryCors(jsonOk({ cards: cards.map(publicChristmasCard) }), true);
    }
    const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
    if (q.length < 2) return jsonError("Type at least two letters");
    const lookup = (attempts: number) => (url: string) => scryfallFetch(url, { signal: req.signal, attempts });
    if (req.nextUrl.searchParams.get("suggest") === "1") {
      const names = await autocompleteScryfallCardNames(q.slice(0, 80), lookup(1));
      return jsonOk({ names });
    }
    const found = await listScryfallPrintingsByName({ name: q.slice(0, 200), fetcher: lookup(2) });
    return jsonOk({
      printings: found.printings.map((hit) => ({
        scryfallId: hit.scryfallId,
        name: hit.name,
        setName: hit.setName,
        setCode: hit.setCode,
        collectorNumber: hit.collectorNumber,
        image: hit.imageNormal,
      })),
      total: found.total,
      truncated: found.truncated,
      failed: found.failed && found.printings.length === 0,
    });
  } catch (err) {
    if (req.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
      return new Response(null, { status: 499 });
    }
    return handleRouteError(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const store = await dataStore.getStoreBySlug(storeSlug(slug));
    if (!store) return jsonError("Store not found", 404);
    const body = (await req.json()) as { scryfallId?: unknown };
    const id = typeof body.scryfallId === "string" ? body.scryfallId.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return jsonError("Pick a printing first");
    }
    if (!allowed(caller(req))) return jsonError("Christmasfy is resting. Try again in a little while.", 429);

    const cardRes = await scryfallFetch(`https://api.scryfall.com/cards/${encodeURIComponent(id)}`);
    if (!cardRes.ok) return jsonError("That printing could not be found", 404);
    const raw = (await cardRes.json()) as Record<string, unknown>;
    const art = artAddress(raw);
    if (!art) return jsonError("That printing has no picture", 404);

    const imageRes = await fetch(art, {
      headers: { "User-Agent": "CardBuyback/1.0 (+https://buyback-web-staging-rrogeqxyea-uc.a.run.app)" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!imageRes.ok) return jsonError("The card picture didn't load", 502);
    const bytes = Buffer.from(await imageRes.arrayBuffer());
    if (bytes.length < 32 || bytes.length > 4_000_000) return jsonError("The card picture didn't load", 502);
    const mime = imageRes.headers.get("content-type")?.split(";")[0]?.trim() || "image/jpeg";

    let token: string;
    try {
      token = await vertexToken();
    } catch {
      return jsonError("Christmasfy isn't available right now.", 503);
    }
    const planned = await planChristmasPrompt(bytes, mime).catch(() => null);
    if (!planned) console.error("[christmasfy] plan failed");
    const generated = await fetch(MODEL, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: mime, data: bytes.toString("base64") } },
              { text: planned ?? PROMPT },
            ],
          },
        ],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "3:4" } },
      }),
      signal: AbortSignal.timeout(50_000),
    });
    if (!generated.ok) return jsonError("Christmasfy didn't answer. Try again.", 502);
    const payload = (await generated.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string }; inline_data?: { mimeType?: string; mime_type?: string; data?: string } }> } }>;
    };
    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    const picture = parts
      .map((part) => part.inlineData ?? part.inline_data)
      .find((part) => part?.data);
    if (!picture?.data) return jsonError("Christmasfy didn't answer. Try again.", 502);
    const outMime = picture.mimeType || ("mime_type" in picture ? picture.mime_type : "") || "image/png";
    const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "Card";
    const setName = typeof raw.set_name === "string" ? raw.set_name.trim() : "";
    let card: Awaited<ReturnType<typeof addChristmasCard>> | null = null;
    try {
      card = await addChristmasCard({
        storeId: store.id,
        name,
        setName,
        mime: outMime,
        base64: picture.data,
      });
    } catch (err) {
      console.error("[christmasfy] save failed:", err instanceof Error ? err.message : "save failed");
    }
    return jsonOk({ image: `data:${outMime};base64,${picture.data}`, card });
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      return jsonError("Christmasfy didn't answer. Try again.", 504);
    }
    return handleRouteError(err);
  }
}
