import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { deckBuilderStore } from "@/lib/deck-builder/deck-builder-store";
import { invalidateStoreInventoryCache } from "@/lib/deck-builder/store-inventory-cache";
import { computeInventoryAnalytics } from "@/lib/inventory/analytics";
import { backfillInventoryImagesRun } from "@/lib/inventory/image-backfill";
import { cardLinkBaseUrlV1 } from "@/lib/inventory/card-link-base";
import { combinedCsvV1 } from "@/lib/inventory/combined-list";
import { snapshotFromAnalytics } from "@/lib/inventory/import-snapshots";
import {
  claimIntakePublish,
  getIntakeJob,
  intakePublishBlock,
  intakeRowToCombined,
  listIntakeRows,
  markIntakeJobLive,
  releaseIntakePublish,
} from "@/lib/inventory/intake-jobs";
import { isCatalogImportItem, isInventoryAvailable } from "@/lib/inventory/status";
import { pushShopifyLevelsAfterImport } from "@/lib/shopify/sync-inventory-levels";
import { dataStore } from "@/lib/storage/data-store";
import { applyTcgplayerInventoryImport } from "@/lib/tcgplayer-inventory/apply-import";
import { TcgplayerImportWithdrawalBlockedError } from "@/lib/tcgplayer-inventory/import-guard";

export const maxDuration = 300;

/**
 * The only step that writes this batch onto the inventory sheet.
 * Shopify listings are created by the caller after this returns the new ids.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const auth = requireAdminSession(req);
  if (auth instanceof Response) return auth;
  const scope = requireStoreScope(auth, req);
  if (scope instanceof Response) return scope;
  const { jobId } = await params;
  let claimed = false;
  let live = false;

  try {
    const existing = await getIntakeJob(scope.storeId, jobId);
    if (!existing) return jsonError("That intake batch is gone.", 404);
    if (existing.status === "live") {
      return jsonOk({
        alreadyLive: true,
        inventoryIds: existing.inventoryIds,
        created: 0,
        unitsAdded: 0,
      });
    }

    const rows = await listIntakeRows(scope.storeId, jobId);
    const blocked = intakePublishBlock(rows);
    if (blocked) return jsonError(blocked, 400);

    const claim = await claimIntakePublish(scope.storeId, jobId);
    claimed = claim === "claimed";
    if (claim === "missing") return jsonError("That intake batch is gone.", 404);
    if (claim === "busy") return jsonError("This batch is already being added. Wait for it to finish.", 409);
    if (claim === "live") {
      const live = await getIntakeJob(scope.storeId, jobId);
      return jsonOk({ alreadyLive: true, inventoryIds: live?.inventoryIds ?? [], created: 0, unitsAdded: 0 });
    }

    const store = await dataStore.getStore(scope.storeId);
    const slug = store?.storeSlug?.trim();
    if (!slug) {
      await releaseIntakePublish(scope.storeId, jobId);
      return jsonError("This store has no public address for the card links.", 400);
    }

    const csv = combinedCsvV1(rows.map(intakeRowToCombined), cardLinkBaseUrlV1(), slug);
    const inventory = await dataStore.getInventory(scope.storeId);
    const result = applyTcgplayerInventoryImport({
      csvText: csv,
      storeId: scope.storeId,
      existingInventory: inventory,
      skipConflicts: true,
      confirmLargeWithdrawal: false,
      mode: "add",
    });

    const locked = new Set(
      rows
        .filter((row) => row.priceLocked)
        .map((row) => `${row.tcgplayerId}|${row.condition.trim().toLowerCase()}`),
    );
    for (const item of result.items) {
      const key = `${item.tcgplayerProductId ?? ""}|${(item.tcgplayerCondition ?? item.condition ?? "").trim().toLowerCase()}`;
      if (locked.has(key)) item.priceLocked = true;
      await dataStore.saveInventoryItem(item);
    }
    const inventoryIds = [...new Set(result.items.map((item) => item.id))];
    await markIntakeJobLive(scope.storeId, jobId, inventoryIds);
    live = true;
    invalidateStoreInventoryCache(scope.storeId);

    const shopifySync = { quantityPushed: 0, pricePushed: 0, failed: 0 };
    try {
      const updatedInventory = await dataStore.getInventory(scope.storeId);
      const catalog = updatedInventory.filter((item) => isCatalogImportItem(item) && item.status !== "sold");
      const crosswalks = await deckBuilderStore.listCrosswalks(scope.storeId);
      const imageCacheRun = await backfillInventoryImagesRun({
        storeId: scope.storeId,
        items: catalog,
        batchSize: 15,
        budgetMs: 50_000,
        crosswalkByItemId: new Map(crosswalks.map((cw) => [cw.inventoryItemId, cw])),
      });
      for (const item of imageCacheRun.updatedItems) {
        await dataStore.saveInventoryItem(item);
      }
      invalidateStoreInventoryCache(scope.storeId);

      const pushed = await pushShopifyLevelsAfterImport(scope.storeId, result.items);
      shopifySync.quantityPushed = pushed.quantityPushed;
      shopifySync.pricePushed = pushed.pricePushed;
      shopifySync.failed = pushed.failed;
      const analytics = computeInventoryAnalytics(
        (await dataStore.getInventory(scope.storeId)).filter(
          (item) => isCatalogImportItem(item) && isInventoryAvailable(item),
        ),
      );
      await dataStore.saveInventoryImportSnapshot(
        snapshotFromAnalytics({
          storeId: scope.storeId,
          analytics,
          listedShopifyRows: analytics.listedShopifyRows,
          importStats: {
            created: result.created,
            updated: result.updated,
            withdrawn: result.withdrawn,
            csvRowCount: result.csvRowCount,
            csvProductLines: result.csvProductLines,
            outOfScopeRows: result.outOfScopeRows,
          },
        }),
      );
      await dataStore.logAdminAction({
        action: "inventory_intake_publish",
        metadata: {
          jobId,
          created: result.created,
          updated: result.updated,
          unitsAdded: result.unitsAdded,
          shopifyQuantityPushed: shopifySync.quantityPushed,
          shopifySyncFailed: shopifySync.failed,
        },
      });
    } catch {
      // The cards are already on the sheet. Listing them on Shopify still proceeds.
    }

    return jsonOk({
      alreadyLive: false,
      inventoryIds,
      created: result.created,
      updated: result.updated,
      unitsAdded: result.unitsAdded,
      shopifySync,
    });
  } catch (err) {
    if (claimed && !live) await releaseIntakePublish(scope.storeId, jobId).catch(() => undefined);
    if (err instanceof TcgplayerImportWithdrawalBlockedError) {
      return jsonError(err.message, 409, { blocked: true, risk: err.risk });
    }
    return handleRouteError(err);
  }
}
