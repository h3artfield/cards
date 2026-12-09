import { NextRequest, NextResponse } from "next/server";
import { dataStore } from "@/lib/storage/data-store";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { addSnowflake, listSnowflakes } from "@/lib/lodge-snowflakes";

const MAX_IMAGE = 120_000;
const hits = new Map<string, number[]>();

function withCors(response: NextResponse) {
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type");
  return response;
}

function clientKey(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}

function allowed(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= 8) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}

export function OPTIONS() {
  return withCors(new NextResponse(null, { status: 204 }));
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const store = await dataStore.getStoreBySlug(slug);
    if (!store) return withCors(jsonError("Store not found", 404));
    const flakes = await listSnowflakes(store.id);
    return withCors(jsonOk({ flakes }));
  } catch (err) {
    return withCors(handleRouteError(err));
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const store = await dataStore.getStoreBySlug(slug);
    if (!store) return withCors(jsonError("Store not found", 404));
    if (!allowed(clientKey(request))) {
      return withCors(jsonError("Too many snowflakes from this browser. Wait a minute.", 429));
    }
    const body = (await request.json()) as { image?: unknown; maker?: unknown };
    const image = typeof body.image === "string" ? body.image : "";
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > MAX_IMAGE) {
      return withCors(jsonError("That snowflake could not be saved.", 400));
    }
    const given = typeof body.maker === "string" ? body.maker : "";
    const maker = /^[A-Za-z0-9_-]{8,80}$/.test(given) ? given : `ip:${clientKey(request)}`;
    try {
      const flake = await addSnowflake(store.id, image, maker);
      return withCors(jsonOk({ flake }));
    } catch (err) {
      if (err instanceof Error && err.message === "daily") {
        return withCors(jsonError("You've cut enough snowflakes for today.", 429));
      }
      throw err;
    }
  } catch (err) {
    return withCors(handleRouteError(err));
  }
}
