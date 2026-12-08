import { NextRequest, NextResponse } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { requireCustomerAtStore } from "@/lib/auth/customer-store-binding";
import { withBinderDeckHints } from "@/lib/collection/collection-binder-hints";
import { parseCollectionGame } from "@/lib/collection/collection-game";
import { importCollectionText } from "@/lib/collection/collection-import";
import { collectionListFromUrl } from "@/lib/collection/collection-url-import";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const context = await requireCustomerAtStore(req, slug);
    if (context instanceof NextResponse) return context;

    const body = (await req.json().catch(() => ({}))) as { url?: string; game?: string };
    const url = body.url?.trim() ?? "";
    if (!url) return jsonError("Paste a link");

    const text = await collectionListFromUrl(url);
    const summary = await importCollectionText({
      storeId: context.store.id,
      customerId: context.customer.id,
      text,
      game: parseCollectionGame(body.game),
    });

    return jsonOk({
      locked: summary.locked,
      needsReview: summary.needsReview,
      unmatched: summary.unmatched,
      cards: await withBinderDeckHints(summary.cards),
    });
  } catch (err) {
    if (err instanceof Error && err.message && !(err instanceof SyntaxError)) {
      return jsonError(err.message);
    }
    return handleRouteError(err);
  }
}
