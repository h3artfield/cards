import { NextRequest, NextResponse } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { requireCustomerAtStore } from "@/lib/auth/customer-store-binding";
import { CollectionPrintingNotFoundError } from "@/lib/collection/collection-intake";
import { withBinderDeckHint } from "@/lib/collection/collection-binder-hints";
import { applyPrintingToCollectionCard } from "@/lib/collection/collection-import";
import { dataStore } from "@/lib/storage/data-store";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; cardId: string }> },
) {
  try {
    const { slug, cardId } = await params;
    const context = await requireCustomerAtStore(req, slug);
    if (context instanceof NextResponse) return context;

    const card = await dataStore.getCollectionCard(cardId);
    if (
      !card ||
      card.storeId !== context.store.id ||
      card.customerId !== context.customer.id
    ) {
      return jsonError("Card not found", 404);
    }
    if (card.status !== "owned") {
      return jsonError(
        "This card is already on a buyback order and can't be removed",
        409,
      );
    }

    await dataStore.deleteCollectionCard(cardId);
    return jsonOk({ removed: cardId });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; cardId: string }> },
) {
  try {
    const { slug, cardId } = await params;
    const context = await requireCustomerAtStore(req, slug);
    if (context instanceof NextResponse) return context;

    const card = await dataStore.getCollectionCard(cardId);
    if (
      !card ||
      card.storeId !== context.store.id ||
      card.customerId !== context.customer.id
    ) {
      return jsonError("Card not found", 404);
    }
    if (card.status !== "owned") {
      return jsonError(
        "This card is already on a buyback order and can't be changed",
        409,
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      scryfallId?: string;
      quantity?: number;
      expectedQuantity?:number;
      expectedUpdatedAt?:string;
      finish?: string;
      condition?: string;
    };
    if ((body.expectedUpdatedAt!=null&&card.updatedAt!==body.expectedUpdatedAt)||(body.expectedQuantity!=null&&(card.quantity??1)!==body.expectedQuantity)) return jsonError("Collection changed. Refresh before removing copies.",409);
    const conditions = new Set(["NM", "LP", "MP", "HP", "DMG"]);
    const finishes = new Set(["nonfoil", "foil", "etched"]);
    if (body.quantity != null || body.condition != null || (body.finish != null && !body.scryfallId?.trim())) {
      let quantity = card.quantity;
      if (body.quantity != null) {
        quantity = Math.floor(Number(body.quantity));
        if (!Number.isFinite(quantity) || quantity < 0) {
          return jsonError("Quantity must be a whole number");
        }
        if (quantity === 0) {
          await dataStore.deleteCollectionCard(cardId);
          return jsonOk({ removed: cardId });
        }
      }
      let conditionEstimate = card.conditionEstimate;
      if (body.condition != null) {
        if (!conditions.has(body.condition)) return jsonError("Pick a condition");
        conditionEstimate = body.condition as typeof conditionEstimate;
      }
      let finish = card.finish;
      if (body.finish != null) {
        if (!finishes.has(body.finish)) return jsonError("Pick a finish");
        finish = body.finish as typeof finish;
      }
      const updated = await dataStore.saveCollectionCard({
        ...card,
        quantity,
        conditionEstimate,
        finish,
        detailsChosen: body.condition != null || body.finish != null ? true : card.detailsChosen,
        updatedAt: new Date().toISOString(),
      });
      return jsonOk({ card: await withBinderDeckHint(updated) });
    }

    const scryfallId = body.scryfallId?.trim();
    if (!scryfallId) return jsonError("Pick a printing");

    try {
      const resolved = await applyPrintingToCollectionCard({
        card,
        scryfallId,
        finish: body.finish === "foil" || body.finish === "etched" ? body.finish : "nonfoil",
      });
      const hinted = await Promise.race([
        withBinderDeckHint(resolved),
        new Promise<typeof resolved>((resolve) => {
          setTimeout(() => resolve(resolved), 1500);
        }),
      ]);
      return jsonOk({ card: hinted });
    } catch (err) {
      if (err instanceof CollectionPrintingNotFoundError) {
        return jsonError(err.message, 404);
      }
      throw err;
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
