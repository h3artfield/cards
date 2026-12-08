import { NextRequest } from "next/server";
import { jsonError, jsonOk, handleRouteError } from "@/lib/api-utils";
import { resolveStoreBySlug } from "@/lib/deck-builder/deck-builder-service";
import { buildWarTablePool } from "@/lib/war-table/pool";

export const maxDuration = 120;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const store = await resolveStoreBySlug(slug);
    if (!store) return jsonError("Store not found", 404);
    const commander = req.nextUrl.searchParams.get("commander")?.trim().slice(0, 140) ?? "";
    if (!commander) return jsonError("commander is required", 400);
    const pool = await buildWarTablePool({ storeSlug: slug, commanderName: commander });
    if ("error" in pool) return jsonError(pool.error, 404);
    return jsonOk(pool);
  } catch (err) {
    return handleRouteError(err);
  }
}
