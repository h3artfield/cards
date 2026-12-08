import { NextRequest, NextResponse } from "next/server";
import { jsonError, handleRouteError } from "@/lib/api-utils";
import { resolveStoreBySlug } from "@/lib/deck-builder/deck-builder-service";
import { buildWarTableShop } from "@/lib/war-table/shop";

export const maxDuration = 120;

/** The Lodge's shop floor for the war table: every Magic single in stock, in the case shelf or binder it really sits in. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const store = await resolveStoreBySlug(slug);
    if (!store) return jsonError("Store not found", 404);
    const shop = await buildWarTableShop({ storeId: store.id, storeSlug: slug });
    return NextResponse.json(shop, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (err) {
    return handleRouteError(err);
  }
}
