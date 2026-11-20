import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { invalidateStoreInventoryCache } from "@/lib/deck-builder/store-inventory-cache";
import { lookupScryfallPrintingById } from "@/lib/deck-builder/scryfall-printing-search";
import { linkInventoryRowToPrinting } from "@/lib/inventory/link-printing";
import {
  buildManualInventoryItem,
  findManualMergeTarget,
  ManualAddError,
  manualConditionText,
  manualMergeNotice,
  mergeManualAdd,
  resolveManualPrinting,
  type ManualFinish,
} from "@/lib/inventory/manual-add";
import { quoteManualAddShelfPriceV1 } from "@/lib/inventory/manual-add-price";
import { dataStore } from "@/lib/storage/data-store";
import type { CardCategory, ConditionEstimate } from "@/lib/types";

/**
 * Add stock a clerk entered by hand. Linking the Scryfall printing is a second
 * step on purpose: if the catalog lookup fails, the cards are still counted as
 * inventory and can be matched later from the catalog match queue.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const body = (await req.json().catch(() => ({}))) as {
      displayName?: string;
      setName?: string;
      cardNumber?: string;
      category?: CardCategory;
      condition?: ConditionEstimate;
      quantity?: number;
      price?: number;
      unitCost?: number;
      scryfallId?: string;
      imageUrl?: string;
      finish?: ManualFinish;
    };

    // The printing's finishes and TCGplayer id are read here, from the catalog, not taken from the
    // browser: the id decides the card's QR code and which existing row its copies join.
    const scryfallId = body.scryfallId?.trim();
    const printing = scryfallId ? await lookupScryfallPrintingById(scryfallId) : null;
    const resolved = resolveManualPrinting(body.finish, printing);
    const condition = body.condition ?? "NM";

    let price = Number(body.price ?? 0);
    let marketPrice: number | undefined;
    // Empty / zero price: price from JustTCG the same way combined import does.
    if (!Number.isFinite(price) || price <= 0) {
      const productId = resolved.tcgplayerProductId;
      if (!productId) {
        return jsonError(
          "No TCGplayer id on this printing — enter a price by hand.",
          400,
          { field: "price" },
        );
      }
      const quote = await quoteManualAddShelfPriceV1({
        tcgplayerProductId: productId,
        conditionText: manualConditionText(condition, resolved.finish),
      });
      if (!quote) {
        return jsonError(
          "Could not look up a market price for this card — enter a price by hand.",
          400,
          { field: "price" },
        );
      }
      price = quote.shelfPrice;
      marketPrice = quote.market;
    }

    const item = buildManualInventoryItem({
      storeId: scope.storeId,
      displayName: body.displayName ?? "",
      setName: body.setName,
      cardNumber: body.cardNumber,
      category: body.category,
      condition,
      finish: resolved.finish,
      tcgplayerProductId: resolved.tcgplayerProductId,
      rarity: resolved.rarity,
      quantity: Number(body.quantity ?? 1),
      price,
      marketPrice,
      unitCost: body.unitCost == null ? undefined : Number(body.unitCost),
      imageUrl: body.imageUrl,
      addedBy: auth.email,
    });

    // The same card already on file (same QR code): its count goes up; no second row, no second barcode.
    const target = findManualMergeTarget(await dataStore.getInventory(scope.storeId), item);
    if (target) {
      const merged = mergeManualAdd(target, item);
      await dataStore.saveInventoryItem(merged);
      invalidateStoreInventoryCache(scope.storeId);
      await dataStore.logAdminAction({
        action: "inventory_manual_add",
        metadata: {
          inventoryItemId: merged.id,
          displayName: merged.displayName,
          setName: merged.setName ?? null,
          quantity: item.quantity ?? 0,
          price: merged.listPrice ?? 0,
          condition: item.condition ?? null,
          finish: resolved.finish,
          mergedIntoExisting: true,
          linkedScryfallId: scryfallId ?? null,
        },
      });
      return jsonOk({ item: merged, added: item.quantity ?? 0, merged: true, notice: manualMergeNotice(target, item) });
    }

    await dataStore.saveInventoryItem(item);

    const catalogWarning = scryfallId
      ? await linkInventoryRowToPrinting(scope.storeId, item.id, scryfallId, "manual-add")
      : undefined;

    invalidateStoreInventoryCache(scope.storeId);

    await dataStore.logAdminAction({
      action: "inventory_manual_add",
      metadata: {
        inventoryItemId: item.id,
        displayName: item.displayName,
        setName: item.setName ?? null,
        quantity: item.quantity ?? 0,
        price: item.listPrice ?? 0,
        condition: item.condition ?? null,
        finish: resolved.finish,
        linkedScryfallId: scryfallId ?? null,
        catalogLinked: Boolean(scryfallId) && !catalogWarning,
      },
    });

    const saved = (await dataStore.getInventoryItem(item.id)) ?? item;
    return jsonOk({ item: saved, added: item.quantity ?? 0, merged: false, catalogWarning });
  } catch (err) {
    if (err instanceof ManualAddError) {
      return jsonError(err.message, 400, { field: err.field });
    }
    return handleRouteError(err);
  }
}
