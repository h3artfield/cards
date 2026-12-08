import { NextRequest } from "next/server";
import { jsonError, jsonOk, handleRouteError } from "@/lib/api-utils";
import { resolveStoreBySlug } from "@/lib/deck-builder/deck-builder-service";
import {
  fallbackInterpretation,
  interpretInventoryQuery,
} from "@/lib/store-inventory/interpret-inventory-query";

export const maxDuration = 15;

/** Public box, paid model: past this a visitor gets the keyword parser instead. */
const PER_MINUTE = 30;
const recent = new Map<string, number[]>();

function overLimit(visitor: string): boolean {
  const now = Date.now();
  const hits = (recent.get(visitor) ?? []).filter((t) => now - t < 60_000);
  hits.push(now);
  recent.set(visitor, hits);
  if (recent.size > 5000) recent.clear();
  return hits.length > PER_MINUTE;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const store = await resolveStoreBySlug(slug);
    if (!store) return jsonError("Store not found", 404);

    const body = (await req.json().catch(() => ({}))) as { message?: unknown };
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) return jsonError("message is required", 400);

    const visitor =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "unknown";
    const result = overLimit(visitor)
      ? fallbackInterpretation(message)
      : await interpretInventoryQuery(message);
    return jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
