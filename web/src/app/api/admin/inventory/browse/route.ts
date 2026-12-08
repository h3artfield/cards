import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonOk, handleRouteError } from "@/lib/api-utils";
import {
  browseInventoryItems,
  parseInventorySort,
  type InventoryListedFilter,
  type InventoryStockFilter,
} from "@/lib/inventory/search";
import { parseInventoryFinishFilter } from "@/lib/inventory/inventory-finish-v1";
import {
  inventoryItemCanRetryImageCache,
  inventoryItemNeedsImageCache,
} from "@/lib/inventory/image-backfill";
import { inventoryItemNeedsTcgLowPrice } from "@/lib/inventory/tcg-low-price";
import {
  inventoryItemMatchesChannelFilter,
  isCatalogImportItem,
  parseInventoryChannelFilter,
} from "@/lib/inventory/status";
import { dataStore } from "@/lib/storage/data-store";

export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;

    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const params = req.nextUrl.searchParams;
    const q = params.get("q") ?? undefined;
    const stock = (params.get("stock") ?? "all") as InventoryStockFilter;
    const listed = (params.get("listed") ?? "all") as InventoryListedFilter;
    const finish = parseInventoryFinishFilter(params.get("finish"));
    const location = params.get("location") ?? undefined;
    const page = Number(params.get("page") ?? "1");
    const limit = Number(params.get("limit") ?? "48");
    const sort = parseInventorySort(params.get("sort")) ?? "qty";
    const dir = params.get("dir") === "asc" ? "asc" : params.get("dir") === "desc" ? "desc" : undefined;

    // The register sells buyback singles too; the catalog browser does not.
    const includeAllSources = params.get("source") === "all";
    const all = await dataStore.getInventory(scope.storeId);
    const channel = parseInventoryChannelFilter(params.get("channel"));
    const active = all.filter(
      (item) =>
        item.status !== "sold" &&
        (includeAllSources || isCatalogImportItem(item)),
    );
    const shown = active.filter((item) => inventoryItemMatchesChannelFilter(item, channel));
    const idsOnly = params.get("ids") === "1";
    const result = browseInventoryItems(shown, {
      q,
      stock,
      listed,
      finish,
      location,
      page: idsOnly ? 1 : page,
      limit: idsOnly ? 10000 : limit,
      maxLimit: idsOnly ? 10000 : undefined,
      sort,
      dir,
    });

    if (idsOnly) {
      return jsonOk({ ids: result.items.map((item) => item.id), total: result.total });
    }

    return jsonOk({
      ...result,
      imagesPending: active.filter(inventoryItemNeedsImageCache).length,
      imagesRetryable: active.filter(inventoryItemCanRetryImageCache).length,
      tcgLowsPending: active.filter(inventoryItemNeedsTcgLowPrice).length,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
