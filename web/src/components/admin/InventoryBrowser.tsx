"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { adminFetch } from "@/lib/api-client";
import { useAdmin } from "@/context/AdminContext";
import { inventoryImageProxyPath } from "@/lib/inventory/resolve-display-image";
import { isFirebaseStorageUrl } from "@/lib/inventory/image-url";
import { InventoryShelfTable, type ShelfSort } from "@/components/admin/InventoryShelfTable";
import { type InventoryFinishFilter } from "@/lib/inventory/inventory-finish-v1";
import type { InventoryChannelFilter } from "@/lib/inventory/status";
import { SHELF_BINDERS_V1, SHELF_CABINETS_V1, SHELF_CONTENTS_V1 } from "@/lib/inventory/shelf-location";
import type { InventoryItem } from "@/lib/types";

/** The Sort menu, and the words for each order in the line above the sheet. */
const SORT_MENU: Record<string, string> = {
  "name:asc": "Name A–Z",
  "name:desc": "Name Z–A",
  "price:desc": "Price: high to low",
  "price:asc": "Price: low to high",
  "qty:desc": "Quantity: most first",
  "qty:asc": "Quantity: fewest first",
  "location:asc": "Location",
  "location:desc": "Location, reversed",
  "newest:desc": "Newest first",
  "newest:asc": "Oldest first",
};
const SORT_WORDS: Record<string, string> = {
  "name:asc": "sorted by name",
  "name:desc": "sorted by name, Z to A",
  "price:desc": "dearest first",
  "price:asc": "cheapest first",
  "qty:desc": "most copies first",
  "qty:asc": "fewest copies first",
  "location:asc": "in shelf order",
  "location:desc": "in reverse shelf order",
  "newest:desc": "newest first",
  "newest:asc": "oldest first",
};

type StockFilter = "all" | "in_stock" | "catalog";
type ListedFilter = "all" | "listed" | "unlisted";

interface BrowseResponse {
  items: InventoryItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  imagesPending?: number;
  imagesRetryable?: number;
  tcgLowsPending?: number;
}

export function InventoryBrowser({ refreshKey }: { refreshKey: number }) {
  const { activeStore } = useAdmin();
  const storeSlug = activeStore?.storeSlug;
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [stock, setStock] = useState<StockFilter>("in_stock");
  const [listed, setListed] = useState<ListedFilter>("all");
  const [finish, setFinish] = useState<InventoryFinishFilter>("all");
  const [channel, setChannel] = useState<InventoryChannelFilter>("all");
  const [location, setLocation] = useState("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  /** Checked rows kept in check order so a new name search does not lose the batch. */
  const [held, setHeld] = useState<InventoryItem[]>([]);
  const [selectingFilter, setSelectingFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<ShelfSort>({ key: "name", dir: "asc" });
  const [data, setData] = useState<BrowseResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [caching, setCaching] = useState(false);
  const [cacheStatus, setCacheStatus] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, stock, listed, finish, channel, location, sort]);

  useEffect(() => {
    setSelectedIds(new Set());
    setHeld([]);
  }, [stock, listed, finish, channel, location]);

  useEffect(() => {
    if (!data) return;
    setHeld((current) => {
      if (!current.length) return current;
      const fresh = new Map(data.items.map((item) => [item.id, item]));
      let changed = false;
      const next = current.map((item) => {
        const updated = fresh.get(item.id);
        if (updated && updated !== item) {
          changed = true;
          return updated;
        }
        return item;
      });
      return changed ? next : current;
    });
  }, [data]);

  const filterParams = useCallback(() => {
    const params = new URLSearchParams({
      stock,
      listed,
      sort: sort.key,
      dir: sort.dir,
    });
    if (finish !== "all") params.set("finish", finish);
    if (channel !== "all") params.set("channel", channel);
    if (location !== "all") params.set("location", location);
    if (debouncedQ) params.set("q", debouncedQ);
    return params;
  }, [debouncedQ, stock, listed, finish, channel, location, sort]);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    const params = filterParams();
    params.set("page", String(page));
    params.set("limit", "100");

    adminFetch(`/api/admin/inventory/browse?${params}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? "Browse failed");
        setData(body);
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : "Browse failed");
        setData(null);
      })
      .finally(() => setLoading(false));
  }, [filterParams, page]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  async function retryFailedImages() {
    setCaching(true);
    setCacheStatus("Resetting missed images for retry…");
    try {
      const res = await adminFetch("/api/admin/inventory/retry-failed-images", {
        method: "POST",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Retry reset failed");
      setCacheStatus(
        `Reset ${body.cleared?.toLocaleString() ?? 0} missed items — starting cache…`,
      );
      await cacheImages(true);
    } catch (e) {
      setCacheStatus(e instanceof Error ? e.message : "Retry failed");
      setCaching(false);
    }
  }

  const working = caching;

  async function backfillFromCatalog(continueLoop = false) {
    setCaching(true);
    setCacheStatus("Backfilling from catalog (Scryfall art in DB)…");
    let remaining = 1;
    let totalCached = 0;
    let batchNum = 0;

    try {
      do {
        batchNum += 1;
        const res = await adminFetch(
          "/api/admin/inventory/backfill-from-catalog",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ limit: 20 }),
          },
        );
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Catalog backfill failed");
        totalCached += body.cached ?? 0;
        remaining = body.remaining ?? 0;
        setCacheStatus(
          `Catalog batch ${batchNum} — ${totalCached} saved · ${remaining.toLocaleString()} crosswalk rows left`,
        );
        if (!continueLoop || remaining <= 0) break;
        if ((body.cached ?? 0) === 0) break;
      } while (remaining > 0);
      load();
    } catch (e) {
      setCacheStatus(e instanceof Error ? e.message : "Catalog backfill failed");
    } finally {
      setCaching(false);
    }
  }

  function inventoryThumbSrc(item: { id: string; frontImageUrl?: string }) {
    if (isFirebaseStorageUrl(item.frontImageUrl)) return item.frontImageUrl!;
    if (storeSlug) return inventoryImageProxyPath(storeSlug, item.id);
    return item.frontImageUrl;
  }

  async function parseAdminJson(res: Response): Promise<Record<string, unknown>> {
    const text = await res.text();
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(
        text.trim().slice(0, 160) ||
          `Server error (${res.status}) — try again; progress is saved each run`,
      );
    }
  }

  async function cacheImages(continueLoop = false) {
    setCaching(true);
    setCacheStatus("Starting image cache…");
    let remaining = continueLoop ? (data?.imagesPending ?? 1) : 1;
    let totalCached = 0;
    let totalFailed = 0;
    let runNum = 0;

    try {
      while (remaining > 0) {
        runNum += 1;
        setCacheStatus(
          `Run ${runNum}: caching ~1 min (${remaining.toLocaleString()} pending)…`,
        );
        const res = await adminFetch("/api/admin/inventory/backfill-images", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ batchSize: 15, budgetMs: 50_000 }),
        });
        const body = await parseAdminJson(res);
        if (!res.ok) {
          throw new Error(String(body.error ?? "Image cache failed"));
        }

        const batch = body.batch as {
          cached: number;
          failed: number;
          remaining: number;
          processed: number;
        };
        totalCached += batch.cached;
        totalFailed += batch.failed;
        remaining = batch.remaining;
        setCacheStatus(
          `Run ${runNum} done — ${totalCached.toLocaleString()} cached, ${totalFailed.toLocaleString()} unavailable · ${remaining.toLocaleString()} left`,
        );
        if (!continueLoop || remaining <= 0) break;
        if (batch.processed === 0) break;
      }
      load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Image cache failed";
      setCacheStatus(
        `${msg} — click Cache all to storage again to continue`,
      );
      load();
    } finally {
      setCaching(false);
    }
  }

  const pinned = held.filter((item) => selectedIds.has(item.id));

  function hold(items: InventoryItem[]) {
    setHeld((current) => {
      const have = new Set(current.map((item) => item.id));
      const extras = items.filter((item) => !have.has(item.id));
      if (!extras.length) {
        const fresh = new Map(items.map((item) => [item.id, item]));
        return current.map((item) => fresh.get(item.id) ?? item);
      }
      return [...current, ...extras];
    });
  }

  function release(ids: string[]) {
    const drop = new Set(ids);
    setHeld((current) => current.filter((item) => !drop.has(item.id)));
  }

  return (
    <div className="min-w-0 max-w-full rounded-xl border bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">Inventory sheet</p>
          <p className="text-xs text-slate-500">
            {data?.total.toLocaleString() ?? "…"} products, {SORT_WORDS[`${sort.key}:${sort.dir}`]}. Click
            a column heading to sort. Edit a cell and leave it to save.
          </p>
        </div>
        {(data?.imagesPending ?? 0) > 0 ||
        (data?.imagesRetryable ?? 0) > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {(data?.imagesPending ?? 0) > 0 ? (
              <p className="max-w-xs text-xs text-amber-700">
                {data?.imagesPending?.toLocaleString()} images still need caching
              </p>
            ) : null}
            {(data?.imagesRetryable ?? 0) > 0 ? (
              <p className="max-w-md text-xs text-slate-600">
                {data?.imagesRetryable?.toLocaleString()} failed to save to storage
                (TCGplayer blocks server fetches) — click Retry to re-run via
                Scryfall/catalog
              </p>
            ) : null}
            {(data?.imagesPending ?? 0) > 0 ? (
              <Button
                type="button"
                variant="secondary"
                disabled={working}
                onClick={() => cacheImages(true)}
              >
                {caching ? "Caching…" : "Cache all to storage"}
              </Button>
            ) : null}
            {(data?.imagesRetryable ?? 0) > 0 ? (
              <Button
                type="button"
                variant="secondary"
                disabled={working}
                onClick={() => retryFailedImages()}
              >
                {caching ? "Working…" : "Retry missed images"}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              disabled={working}
              onClick={() => backfillFromCatalog(true)}
            >
              {caching ? "Working…" : "Save from catalog"}
            </Button>
          </div>
        ) : null}
      </div>

      {cacheStatus ? (
        <p className="mt-2 text-xs text-slate-600">{cacheStatus}</p>
      ) : null}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, set, ID, condition…"
          className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <select
          value={stock}
          onChange={(e) => setStock(e.target.value as StockFilter)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="in_stock">In stock</option>
          <option value="all">All rows, including empty</option>
          <option value="catalog">Empty rows</option>
        </select>
        <select
          value={listed}
          onChange={(e) => setListed(e.target.value as ListedFilter)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="all">All listing status</option>
          <option value="listed">Listed (Shopify)</option>
          <option value="unlisted">Not listed</option>
        </select>
        <select
          value={finish}
          onChange={(e) => setFinish(e.target.value as InventoryFinishFilter)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="all">All finishes</option>
          <option value="foil">Foils</option>
          <option value="nonfoil">Nonfoil</option>
        </select>
        <select
          value={channel}
          onChange={(e) => setChannel(e.target.value as InventoryChannelFilter)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          aria-label="Where it can be bought"
        >
          <option value="all">All cards</option>
          <option value="online">Online &amp; in-store</option>
          <option value="instore">In-store only</option>
        </select>
        <select
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          aria-label="Shelf location"
        >
          <option value="all">All locations</option>
          <option value="none">No location</option>
          <optgroup label="Cases">
            {SHELF_CABINETS_V1.map((spot) => (
              <option key={spot} value={spot}>
                {SHELF_CONTENTS_V1[spot]?.label ?? spot}
              </option>
            ))}
          </optgroup>
          <optgroup label="Binders">
            {SHELF_BINDERS_V1.map((spot) => (
              <option key={spot} value={spot}>
                {SHELF_CONTENTS_V1[spot]?.label ?? spot}
              </option>
            ))}
          </optgroup>
          <option value="Bulk">Bulk</option>
        </select>
        <select
          value={`${sort.key}:${sort.dir}`}
          onChange={(e) => {
            const [key, dir] = e.target.value.split(":") as [ShelfSort["key"], ShelfSort["dir"]];
            setSort({ key, dir });
          }}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          aria-label="Sort"
        >
          {Object.entries(SORT_MENU).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>
      ) : null}

      {loading && !data ? (
        <p className="mt-4 text-sm text-slate-500">Loading inventory…</p>
      ) : null}

      {data && data.items.length === 0 ? (
        <p className="mt-4 text-center text-sm text-slate-500">
          {pinned.length
            ? "No other cards match this search. The checked cards stay at the top."
            : "No items match your filters."}
        </p>
      ) : null}

      {data && (data.items.length > 0 || pinned.length > 0) ? (
        <>
          <InventoryShelfTable
            items={data.items}
            pinnedItems={pinned}
            thumbSrc={(item) => inventoryThumbSrc(item)}
            sort={sort}
            onSort={setSort}
            onReload={load}
            selectedIds={selectedIds}
            filterTotal={data.total}
            selectingFilter={selectingFilter}
            onToggleSelected={(id) => {
              if (selectedIds.has(id)) {
                setSelectedIds((current) => {
                  const next = new Set(current);
                  next.delete(id);
                  return next;
                });
                release([id]);
                return;
              }
              const item = data.items.find((row) => row.id === id) ?? held.find((row) => row.id === id);
              if (item) hold([item]);
              setSelectedIds((current) => new Set(current).add(id));
            }}
            onSelectPage={(ids, selected) => {
              const pageRows = data.items.filter((item) => ids.includes(item.id));
              if (selected) hold(pageRows);
              else release(ids);
              setSelectedIds((current) => {
                const next = new Set(current);
                for (const id of ids) {
                  if (selected) next.add(id);
                  else next.delete(id);
                }
                return next;
              });
            }}
            onClearSelected={() => {
              setSelectedIds(new Set());
              setHeld([]);
            }}
            onSelectFilter={() => {
              setSelectingFilter(true);
              const params = filterParams();
              params.set("ids", "1");
              adminFetch(`/api/admin/inventory/browse?${params}`)
                .then(async (response) => {
                  const body = await response.json();
                  if (!response.ok) throw new Error(body.error ?? "Could not select these cards");
                  const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string") : [];
                  const idSet = new Set(ids);
                  setHeld((current) => {
                    const kept = current.filter((item) => idSet.has(item.id));
                    const have = new Set(kept.map((item) => item.id));
                    const extras = data.items.filter((item) => idSet.has(item.id) && !have.has(item.id));
                    return [...kept, ...extras];
                  });
                  setSelectedIds(idSet);
                })
                .catch((err) => setError(err instanceof Error ? err.message : "Could not select these cards"))
                .finally(() => setSelectingFilter(false));
            }}
            onSaved={(item) => {
              setHeld((current) => current.map((row) => (row.id === item.id ? item : row)));
              setData((current) =>
                current
                  ? {
                      ...current,
                      items: current.items.map((row) => (row.id === item.id ? item : row)),
                    }
                  : current,
              );
            }}
          />

          {data.totalPages > 1 ? (
            <div className="mt-4 flex items-center justify-between gap-2 text-sm">
              <p className="text-slate-500">
                Page {data.page} of {data.totalPages} · {data.total.toLocaleString()}{" "}
                total
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={page >= data.totalPages || loading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
