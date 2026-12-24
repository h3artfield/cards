import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { lookupScryfallPrintingById } from "@/lib/deck-builder/scryfall-printing-search";
import { invalidateStoreInventoryCache } from "@/lib/deck-builder/store-inventory-cache";
import { linkInventoryRowToPrinting } from "@/lib/inventory/link-printing";
import {
  ManualAddError,
  manualConditionText,
  resolveManualPrinting,
  inventoryPrintingName,
  type ManualFinish,
} from "@/lib/inventory/manual-add";
import { inventoryChangeAuthor } from "@/lib/inventory/change-author";
import { quoteManualAddShelfPriceV1 } from "@/lib/inventory/manual-add-price";
import { planCopyMove, priceForMovedPrinting } from "@/lib/inventory/move-copies";
import { hasShopifyListing } from "@/lib/shopify/inventory-listing";
import { pushShopifyLevelsAfterImport } from "@/lib/shopify/sync-inventory-levels";
import { dataStore } from "@/lib/storage/data-store";
import type { ConditionEstimate } from "@/lib/types";

/**
 * Copies entered as the wrong card: they come off this line and go to the
 * right card's line. The printing is read from the catalog here, not taken
 * from the browser, since its TCGplayer id decides the QR code and which line
 * the copies join.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ itemId: string }> },
) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const { itemId } = await params;
    const source = await dataStore.getInventoryItem(itemId);
    if (!source || source.storeId !== scope.storeId) return jsonError("Item not found", 404);

    const body = (await req.json().catch(() => ({}))) as {
      quantity?: number;
      scryfallId?: string;
      finish?: ManualFinish;
      condition?: ConditionEstimate;
      price?: number;
    };
    const scryfallId = body.scryfallId?.trim();
    if (!scryfallId) return jsonError("Pick the card the copies really are", 400, { field: "printing" });
    const printing = await lookupScryfallPrintingById(scryfallId);
    if (!printing) return jsonError("The card database didn't answer. Pick the card again.", 502, { field: "printing" });
    const resolved = resolveManualPrinting(body.finish, printing);
    const condition = body.condition ?? "NM";
    const typedPrice = body.price == null ? undefined : Number(body.price);
    let quotedShelf: number | null = null;
    let marketPrice: number | undefined;
    if (resolved.tcgplayerProductId) {
      const quote = await quoteManualAddShelfPriceV1({
        tcgplayerProductId: resolved.tcgplayerProductId,
        conditionText: manualConditionText(condition, resolved.finish),
      });
      if (quote) {
        quotedShelf = quote.shelfPrice;
        marketPrice = quote.market;
      }
    }

    const plan = planCopyMove({
      source,
      inventory: await dataStore.getInventory(scope.storeId),
      quantity: Number(body.quantity ?? 1),
      condition,
      price: priceForMovedPrinting({
        sourcePrice: source.listPrice,
        typedPrice,
        quotedShelfPrice: quotedShelf,
      }),
      marketPrice,
      movedBy: await inventoryChangeAuthor(req, scope.storeId, auth),
      printing: {
        name: inventoryPrintingName(printing.name, resolved.rainbow),
        setName: printing.setName ?? printing.setCode.toUpperCase(),
        cardNumber: printing.collectorNumber,
        finish: resolved.finish,
        tcgplayerProductId: resolved.tcgplayerProductId,
        rarity: resolved.rarity,
        imageUrl: printing.imageNormal,
        scryfallId,
      },
    });

    await dataStore.saveInventoryItem(plan.source);
    try {
      await dataStore.saveInventoryItem(plan.target);
    } catch (err) {
      // The copies would be on neither line: put the old line back as it was.
      await dataStore.saveInventoryItem(source);
      throw err;
    }

    const catalogWarning = plan.merged
      ? undefined
      : await linkInventoryRowToPrinting(scope.storeId, plan.target.id, scryfallId, "move-copies");
    const target = (await dataStore.getInventoryItem(plan.target.id)) ?? plan.target;
    invalidateStoreInventoryCache(scope.storeId);

    const shopify = await pushShopifyLevelsAfterImport(scope.storeId, [plan.source, target]);

    await dataStore.logAdminAction({
      action: "inventory_move_copies",
      metadata: {
        fromInventoryItemId: source.id,
        toInventoryItemId: target.id,
        quantity: plan.quantity,
        fromName: source.displayName,
        toName: target.displayName,
        mergedIntoExisting: plan.merged,
        linkedScryfallId: scryfallId,
        shopifyFailed: shopify.failed,
      },
    });

    return jsonOk({
      source: plan.source,
      target,
      moved: plan.quantity,
      merged: plan.merged,
      targetListed: hasShopifyListing(target),
      warning: [plan.warning, catalogWarning, shopify.failed ? "Shopify's counts could not be updated. Check both cards in Shopify." : null]
        .filter(Boolean)
        .join(" ") || undefined,
    });
  } catch (err) {
    if (err instanceof ManualAddError) return jsonError(err.message, 400, { field: err.field });
    return handleRouteError(err);
  }
}
