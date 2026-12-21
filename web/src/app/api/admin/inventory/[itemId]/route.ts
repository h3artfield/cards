import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { invalidateStoreInventoryCache } from "@/lib/deck-builder/store-inventory-cache";
import { inventoryChangeAuthor } from "@/lib/inventory/change-author";
import { quoteManualAddShelfPriceV1 } from "@/lib/inventory/manual-add-price";
import { inventoryEffectiveQuantity, inventoryOnlineQuantity } from "@/lib/inventory/status";
import { applyShelfRowEdit, noteStaffShopifyQuantity, SHELF_FINISHES, shelfConditionLabel, type ShelfFinish, type ShelfRowEdit } from "@/lib/inventory/shelf-row-edit";
import { pushShopifyLevelsAfterImport } from "@/lib/shopify/sync-inventory-levels";
import { dataStore } from "@/lib/storage/data-store";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ itemId: string }> },
) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const { itemId } = await params;
    const item = await dataStore.getInventoryItem(itemId);
    if (!item || item.storeId !== scope.storeId) return jsonError("Item not found", 404);

    const body = (await req.json().catch(() => null)) as ShelfRowEdit | null;
    if (!body || typeof body !== "object") return jsonError("Nothing to save");

    const edit: ShelfRowEdit = {};
    if ("displayName" in body) edit.displayName = String(body.displayName ?? "");
    if ("condition" in body) edit.condition = String(body.condition ?? "");
    if ("finish" in body) {
      const finish = String(body.finish ?? "");
      if (!(SHELF_FINISHES as readonly string[]).includes(finish)) return jsonError("Pick a finish");
      edit.finish = finish as ShelfFinish;
    }
    if ("listPrice" in body) edit.listPrice = Number(body.listPrice);
    if ("priceLocked" in body) edit.priceLocked = body.priceLocked === true;
    if ("quantity" in body) edit.quantity = Number(body.quantity);
    if ("onlineQuantity" in body) edit.onlineQuantity = Number(body.onlineQuantity);
    if ("inStoreQuantity" in body) edit.inStoreQuantity = Number(body.inStoreQuantity);
    if ("shelfLocation" in body) edit.shelfLocation = String(body.shelfLocation ?? "");
    if ("staffNote" in body) edit.staffNote = String(body.staffNote ?? "");
    if (Object.values(edit).every((v) => v == null)) {
      return jsonError("Nothing to save");
    }

    const by = await inventoryChangeAuthor(req, scope.storeId, auth);
    const now = new Date().toISOString();
    // Finish and condition pick a different market price. Look it up before
    // saving so the sheet price matches the printing, unless a price was sent too.
    let marketPrice: number | undefined;
    if ((edit.finish != null || edit.condition != null) && edit.listPrice == null && !item.priceLocked && item.tcgplayerProductId) {
      const preview = applyShelfRowEdit(item, edit, now, by);
      if (preview.ok) {
        try {
          const quote = await quoteManualAddShelfPriceV1({
            tcgplayerProductId: item.tcgplayerProductId,
            conditionText: preview.item.tcgplayerCondition ?? shelfConditionLabel(preview.item),
          });
          if (quote) {
            edit.listPrice = quote.shelfPrice;
            marketPrice = quote.market;
          }
        } catch {
          // The finish still saves. The price stays until a lookup works.
        }
      }
    }

    const result = applyShelfRowEdit(item, edit, now, by);
    if (!result.ok) return jsonError(result.error);
    let saved =
      marketPrice != null && marketPrice > 0
        ? { ...result.item, tcgMarketPrice: marketPrice, marketPrice }
        : result.item;
    const stockChanged =
      inventoryEffectiveQuantity(saved) !== inventoryEffectiveQuantity(item) ||
      inventoryOnlineQuantity(saved) !== inventoryOnlineQuantity(item);
    if (stockChanged) saved = noteStaffShopifyQuantity(saved, now);

    await dataStore.replaceInventoryItem(saved);
    if (saved.shopifyListing && (stockChanged || saved.listPrice !== item.listPrice)) {
      await pushShopifyLevelsAfterImport(scope.storeId, [saved]);
    }
    invalidateStoreInventoryCache(scope.storeId);
    return jsonOk({ item: saved });
  } catch (err) {
    return handleRouteError(err);
  }
}
