import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { invalidateStoreInventoryCache } from "@/lib/deck-builder/store-inventory-cache";
import { getScryfallBulkIndex } from "@/lib/deck-builder/scryfall-bulk-index";
import { inventoryChangeAuthor } from "@/lib/inventory/change-author";
import { releaseStockClaim } from "@/lib/inventory/new-stock-commit";
import { createSaleRecordStore } from "@/lib/inventory/sale-records";
import { applyShelfEdit, planShelfRemoval, proposeShelfLocation, shelfProposalNeedsCatalog } from "@/lib/inventory/sheet-bulk";
import {
  noteStaffShopifyQuantity,
  SHELF_FINISHES,
  type ShelfFinish,
  type ShelfRowEdit,
} from "@/lib/inventory/shelf-row-edit";
import { inventoryEffectiveQuantity, inventoryOnlineQuantity } from "@/lib/inventory/status";
import { deleteInventoryShopifyProduct } from "@/lib/shopify/delete-listing";
import { pushShopifyLevelsAfterImport } from "@/lib/shopify/sync-inventory-levels";
import { dataStore } from "@/lib/storage/data-store";
import type { InventoryItem } from "@/lib/types";

export const maxDuration = 120;

const MAX_IDS = 400;

function readEdit(body: Record<string, unknown>): ShelfRowEdit | { error: string } {
  const edit: ShelfRowEdit = {};
  if ("condition" in body) edit.condition = String(body.condition ?? "");
  if ("finish" in body) {
    const finish = String(body.finish ?? "");
    if (!(SHELF_FINISHES as readonly string[]).includes(finish)) return { error: "Pick a finish" };
    edit.finish = finish as ShelfFinish;
  }
  if ("shelfLocation" in body) edit.shelfLocation = String(body.shelfLocation ?? "");
  if ("staffNote" in body) edit.staffNote = String(body.staffNote ?? "");
  if (Object.keys(edit).length === 0) return { error: "Nothing to change" };
  return edit;
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const body = (await req.json().catch(() => null)) as {
      action?: unknown;
      ids?: unknown;
      edit?: Record<string, unknown>;
    } | null;
    const action = body?.action;
    const ids = Array.isArray(body?.ids)
      ? [...new Set(body.ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0))]
      : [];
    if (!ids.length) return jsonError("Pick at least one card");
    if (ids.length > MAX_IDS) return jsonError(`Choose at most ${MAX_IDS} cards at a time`);

    const wanted = new Set(ids);
    const inventory = (await dataStore.getInventory(scope.storeId)).filter(
      (item) => item.storeId === scope.storeId && wanted.has(item.id) && item.status !== "sold",
    );
    if (!inventory.length) return jsonError("None of those cards are still on the shelf", 404);

    const by = await inventoryChangeAuthor(req, scope.storeId, auth);
    const now = new Date().toISOString();

    if (action === "suggest") {
      let catalog = null;
      if (inventory.some(shelfProposalNeedsCatalog)) {
        try {
          catalog = await getScryfallBulkIndex();
        } catch {
          catalog = null;
        }
      }
      const proposals = inventory.map((item) => proposeShelfLocation(item, catalog));
      return jsonOk({
        proposals: proposals.filter((row) => row.to && row.to !== row.from),
        unchanged: proposals.filter((row) => row.to && row.to === row.from).length,
        unknown: proposals.filter((row) => !row.to).length,
      });
    }

    if (action === "remove") {
      const sales = createSaleRecordStore();
      const errors: { id: string; error: string }[] = [];
      let removed = 0;
      for (const item of inventory) {
        try {
          await deleteInventoryShopifyProduct(scope.storeId, item);
          const records = await sales.listForItem(scope.storeId, item.id);
          const plan = planShelfRemoval(item, records, now, by);
          if (plan.action === "delete") await dataStore.deleteInventoryItem(item.id);
          else await dataStore.replaceInventoryItem(plan.item);
          if (item.cardLinkKey) await releaseStockClaim(scope.storeId, item.cardLinkKey, item.id);
          removed += 1;
        } catch (err) {
          errors.push({ id: item.id, error: err instanceof Error ? err.message : "Could not remove this card" });
        }
      }
      invalidateStoreInventoryCache(scope.storeId);
      return jsonOk({ saved: removed, errors });
    }

    if (action === "assign") {
      const assignments = new Map<string, string>();
      const raw = (body as { assignments?: unknown }).assignments;
      if (Array.isArray(raw)) {
        for (const row of raw) {
          if (!row || typeof row !== "object") continue;
          const id = String((row as { id?: unknown }).id ?? "");
          const shelfLocation = String((row as { shelfLocation?: unknown }).shelfLocation ?? "");
          if (id && shelfLocation.trim()) assignments.set(id, shelfLocation);
        }
      }
      return jsonOk(
        await saveAll(scope.storeId, inventory, (item) => {
          const shelfLocation = assignments.get(item.id);
          if (!shelfLocation) return { ok: false, error: "No location for this card" };
          return applyShelfEdit(item, { shelfLocation }, now, by);
        }),
      );
    }

    if (action === "apply") {
      const edit = readEdit(body?.edit ?? {});
      if ("error" in edit) return jsonError(edit.error);
      return jsonOk(await saveAll(scope.storeId, inventory, (item) => applyShelfEdit(item, edit, now, by)));
    }

    return jsonError("Unknown action");
  } catch (err) {
    return handleRouteError(err);
  }
}

async function saveAll(
  storeId: string,
  inventory: InventoryItem[],
  apply: (item: InventoryItem) => { ok: true; item: InventoryItem } | { ok: false; error: string },
) {
  const saved: InventoryItem[] = [];
  const errors: { id: string; error: string }[] = [];
  const shopify: InventoryItem[] = [];
  for (const item of inventory) {
    const result = apply(item);
    if (!result.ok) {
      errors.push({ id: item.id, error: result.error });
      continue;
    }
    const stockChanged =
      inventoryEffectiveQuantity(result.item) !== inventoryEffectiveQuantity(item) ||
      inventoryOnlineQuantity(result.item) !== inventoryOnlineQuantity(item);
    const next = stockChanged ? noteStaffShopifyQuantity(result.item, new Date().toISOString()) : result.item;
    await dataStore.replaceInventoryItem(next);
    saved.push(next);
    if (next.shopifyListing && stockChanged) shopify.push(next);
  }
  if (shopify.length) await pushShopifyLevelsAfterImport(storeId, shopify);
  invalidateStoreInventoryCache(storeId);
  return { saved: saved.length, errors };
}
