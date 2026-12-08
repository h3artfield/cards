import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { getScryfallBulkIndex } from "@/lib/deck-builder/scryfall-bulk-index";
import { invalidateStoreInventoryCache } from "@/lib/deck-builder/store-inventory-cache";
import { cardLabelFromItemV1 } from "@/lib/inventory/card-label";
import { cardLinkBaseUrlV1 } from "@/lib/inventory/card-link-base";
import { cardLinkKeyV1, cardLinkUrlV1 } from "@/lib/inventory/card-link-key";
import { inventoryChangeAuthor } from "@/lib/inventory/change-author";
import { isBulkShelfV1, planRefileBulkV1, ruledShelfForItemV1 } from "@/lib/inventory/refile-bulk";
import { inventoryEffectiveQuantity, isCatalogImportItem, isInventoryAvailable } from "@/lib/inventory/status";
import { pushShopifyLevelsAfterImport } from "@/lib/shopify/sync-inventory-levels";
import { dataStore } from "@/lib/storage/data-store";
import type { InventoryItem } from "@/lib/types";

export const maxDuration = 300;

/**
 * Moves every in-stock Bulk card into the binder (or cabinet) the shelf rules
 * now give it, snaps its selling price, and returns sticker data for only
 * those cards. Cards the catalog cannot place stay in Bulk and are named.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const body = (await req.json().catch(() => ({}))) as { inStoreOnly?: unknown };
    const inStoreOnly = body.inStoreOnly !== false;
    const store = await dataStore.getStore(scope.storeId);
    if (!store) return jsonError("Store not found", 404);

    const bulk = (await dataStore.getInventory(scope.storeId)).filter(
      (item) => isCatalogImportItem(item) && isInventoryAvailable(item) && isBulkShelfV1(item.shelfLocation),
    );
    if (!bulk.length) return jsonOk({ labels: [], moved: 0, unplaced: [], noSticker: 0, shopifyFailed: 0 });

    const needCatalog = bulk.some((item) => /magic/i.test(item.productLine ?? "") && !item.catalogTypeLine?.trim());
    const catalog = needCatalog ? await getScryfallBulkIndex().catch(() => null) : null;
    const now = new Date().toISOString();
    const by = await inventoryChangeAuthor(req, scope.storeId, auth);
    const base = cardLinkBaseUrlV1();
    const labels = [];
    const unplaced: Array<{ name: string; reason: "no price" | "unplaced" }> = [];
    const repriced: InventoryItem[] = [];
    let moved = 0;
    let noSticker = 0;

    for (const item of bulk) {
      const plan = planRefileBulkV1(item, ruledShelfForItemV1(item, catalog), now, by);
      if (plan.item !== item) {
        await dataStore.saveInventoryItem(plan.item);
        if (Math.abs((item.listPrice ?? -1) - (plan.item.listPrice ?? -1)) >= 0.005) repriced.push(plan.item);
      }
      if (!plan.placed) {
        unplaced.push({ name: plan.item.productName || plan.item.displayName, reason: plan.reason ?? "unplaced" });
        continue;
      }
      moved += 1;
      let saved = plan.item;
      let key = saved.cardLinkKey;
      if (!key && saved.tcgplayerProductId) {
        key = cardLinkKeyV1(saved.tcgplayerProductId, saved.tcgplayerCondition ?? "Near Mint") ?? undefined;
        if (key) {
          saved = { ...saved, cardLinkKey: key };
          await dataStore.saveInventoryItem(saved);
        }
      }
      if (!key) {
        noSticker += 1;
        continue;
      }
      const label = cardLabelFromItemV1(saved, { url: cardLinkUrlV1(base, store.storeSlug, key) });
      if (inStoreOnly && saved.quantityInStore != null) {
        label.copies = Math.max(0, Math.min(Math.trunc(saved.quantityInStore), inventoryEffectiveQuantity(saved)));
      }
      if (inStoreOnly && label.copies === 0) continue;
      labels.push(label);
    }

    labels.sort(
      (a, b) =>
        a.location.localeCompare(b.location, undefined, { numeric: true }) ||
        a.setName.localeCompare(b.setName) ||
        a.name.localeCompare(b.name),
    );
    const shopify = repriced.length ? await pushShopifyLevelsAfterImport(scope.storeId, repriced) : { failed: 0 };
    invalidateStoreInventoryCache(scope.storeId);
    return jsonOk({ labels, moved, unplaced, noSticker, shopifyFailed: shopify.failed });
  } catch (err) {
    return handleRouteError(err);
  }
}
