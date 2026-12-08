import { NextRequest } from "next/server";
import { jsonError, jsonOk, handleRouteError } from "@/lib/api-utils";
import { askProfessor } from "@/lib/war-table/professor";

export const maxDuration = 60;

/** Public table, paid model: past this a visitor gets the table's built-in rules. */
const PER_MINUTE = 12;
const recent = new Map<string, number[]>();

function overLimit(visitor: string): boolean {
  const now = Date.now();
  const hits = (recent.get(visitor) ?? []).filter((t) => now - t < 60_000);
  hits.push(now);
  recent.set(visitor, hits);
  if (recent.size > 5000) recent.clear();
  return hits.length > PER_MINUTE;
}

export async function POST(req: NextRequest) {
  try {
    const visitor =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
    if (overLimit(visitor)) return jsonError("Slow down a little", 429);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return jsonError("Bad request", 400);
    return jsonOk(await askProfessor(body as Record<string, unknown>));
  } catch (err) {
    return handleRouteError(err);
  }
}
