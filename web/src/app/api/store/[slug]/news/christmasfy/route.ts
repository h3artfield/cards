import { execFile } from "node:child_process";
import { NextRequest } from "next/server";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { catalogCardFromScryfall } from "@/lib/deck-builder/scryfall-catalog";
import {
  autocompleteScryfallCardNames,
  listScryfallPrintingsByName,
} from "@/lib/deck-builder/scryfall-printing-search";
import { scryfallFetch } from "@/lib/processing/scryfall-client";
import { addChristmasCard, listChristmasCards } from "@/lib/lodge-christmas-cards";
import { dataStore } from "@/lib/storage/data-store";

export const maxDuration = 60;

const PROMPT = "Reimagine this Magic artwork as a Christmas alternate-art printing of the same card. Keep the subject immediately recognizable: same identity, silhouette, and the original painting's medium and level of detail. Rebuild the costume, magic, setting, and story so Christmas belongs to this world, drawn from what is already unique in the picture. Prefer one specific mood — folkloric, cozy, mischievous, majestic, or uncanny — over a generic holiday overlay. Outpaint to a full-bleed portrait in the card's 3:4 frame, with every new area continuing the same painting. Return only the finished artwork.";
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

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const store = await dataStore.getStoreBySlug(storeSlug(slug));
    if (!store) return jsonError("Store not found", 404);
    if (req.nextUrl.searchParams.get("gallery") === "1") {
      const cards = await listChristmasCards(store.id);
      return jsonOk({ cards });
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
    const generated = await fetch(MODEL, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: mime, data: bytes.toString("base64") } },
              { text: PROMPT },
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
