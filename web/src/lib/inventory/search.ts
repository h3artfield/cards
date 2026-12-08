import {
  isFirebaseStorageUrl,
  isTcgplayerCdnUrl,
} from "./image-url";
import { fuzzyNameMatches } from "./fuzzy-card-name";
import { sellPrice } from "./sell-price";
import { inventoryEffectiveQuantity, isInventoryListed } from "./status";
import type { InventoryItem } from "../types";
import {
  inventoryItemMatchesFinishFilter,
  parseInventoryFinishFilter,
  type InventoryFinishFilter,
} from "./inventory-finish-v1";

export type InventoryStockFilter = "all" | "in_stock" | "catalog";
export type InventoryListedFilter = "all" | "listed" | "unlisted";
/** `all` keeps every spot. `none` is a blank shelf. Anything else is that exact spot. */
export type InventoryLocationFilter = "all" | "none" | (string & {});
export type { InventoryFinishFilter };

export interface InventoryBrowseQuery {
  q?: string;
  stock?: InventoryStockFilter;
  listed?: InventoryListedFilter;
  finish?: InventoryFinishFilter;
  location?: string;
  page?: number;
  limit?: number;
  /** Name order for the inventory sheet. The default keeps the older quantity order. */
  sort?: InventorySort;
  /** Which way to sort. Left out, each sort has its natural way: names and locations A to Z; quantity, price and newest highest first. */
  dir?: "asc" | "desc";
  /** Raise cap for store browse (default 100 for admin UI). */
  maxLimit?: number;
}

export const INVENTORY_SORTS = ["name", "qty", "price", "location", "newest"] as const;
export type InventorySort = (typeof INVENTORY_SORTS)[number];

export function parseInventorySort(raw: string | null | undefined): InventorySort | null {
  return INVENTORY_SORTS.find((sort) => sort === raw) ?? null;
}

/**
 * The key a card's QR label carries, read from what a barcode scanner types:
 * the label's whole address ("https://…/s/the-store/c/593337-nm-f") or the key
 * alone. Null when the text is neither.
 */
export function cardLinkKeyFromScan(text: string): string | null {
  const raw = text.trim().toLowerCase();
  const fromUrl = /\/c\/([a-z0-9-]+)\/?(?:[?#].*)?$/.exec(raw)?.[1];
  const key = fromUrl ?? raw;
  return /^(\d+|m-[a-f0-9]{10})-(nm|lp|mp|hp|dmg|sealed)(-[a-z]{2})?(-f)?$/.test(key) ? key : null;
}

export interface InventoryBrowseResult {
  items: InventoryItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export function inventoryItemMatchesSearch(
  item: InventoryItem,
  q: string,
): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    item.displayName,
    item.setName,
    item.catalogSetCode,
    item.cardNumber,
    item.productName,
    item.title,
    item.productLine,
    item.tcgplayerProductId,
    item.tcgplayerCondition,
    item.rarity,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (haystack.includes(needle)) return true;
  const display =
    item.productName?.trim() ||
    item.displayName.split(" — ")[0]?.trim() ||
    item.displayName;
  return fuzzyNameMatches(display, needle);
}

/** Staff sheet search: also matches where the card is and staff notes. A scanned label matches its one card and nothing else. */
function matchesSearch(item: InventoryItem, q: string): boolean {
  const scanned = cardLinkKeyFromScan(q);
  if (scanned) return item.cardLinkKey === scanned;
  if (inventoryItemMatchesSearch(item, q)) return true;
  const needle = q.trim().toLowerCase();
  return [item.shelfLocation, item.staffNote].some((v) => v?.toLowerCase().includes(needle));
}

function matchesStock(item: InventoryItem, stock: InventoryStockFilter): boolean {
  const qty = inventoryEffectiveQuantity(item);
  if (stock === "in_stock") return qty > 0;
  if (stock === "catalog") return qty <= 0 && item.status !== "sold";
  return item.status !== "sold";
}

export function inventoryItemMatchesLocation(item: InventoryItem, location: string | undefined): boolean {
  const wanted = location?.trim() ?? "";
  if (!wanted || wanted === "all") return true;
  const spot = item.shelfLocation?.trim() ?? "";
  if (wanted === "none") return spot.length === 0;
  return spot === wanted;
}

function matchesListed(item: InventoryItem, listed: InventoryListedFilter): boolean {
  if (listed === "all") return true;
  const onChannel = isInventoryListed(item);
  return listed === "listed" ? onChannel : !onChannel;
}

export function browseInventoryItems(
  items: InventoryItem[],
  query: InventoryBrowseQuery,
): InventoryBrowseResult {
  const page = Math.max(1, query.page ?? 1);
  const cap = query.maxLimit ?? 100;
  const limit = Math.min(cap, Math.max(1, query.limit ?? 48));
  const stock = query.stock ?? "all";
  const listed = query.listed ?? "all";
  const finish = parseInventoryFinishFilter(query.finish);

  const filtered = items
    .filter((item) => matchesStock(item, stock))
    .filter((item) => matchesListed(item, listed))
    .filter((item) => matchesSearch(item, query.q ?? ""))
    .filter((item) => inventoryItemMatchesFinishFilter(item, finish))
    .filter((item) => inventoryItemMatchesLocation(item, query.location));

  const byName = (a: InventoryItem, b: InventoryItem) => a.displayName.localeCompare(b.displayName) || a.id.localeCompare(b.id);
  if (query.sort === "name") {
    filtered.sort(byName);
    if (query.dir === "desc") filtered.reverse();
  } else if (query.sort === "price" || query.sort === "location" || query.sort === "newest") {
    // Ties always fall back to name, so a page never reshuffles between requests.
    const down = (query.dir ?? (query.sort === "location" ? "asc" : "desc")) === "desc";
    const flip = down ? -1 : 1;
    if (query.sort === "price") {
      filtered.sort((a, b) => flip * (sellPrice(a) - sellPrice(b)) || byName(a, b));
    } else if (query.sort === "newest") {
      const at = (item: InventoryItem) => Date.parse(item.lastImportBatchAt ?? item.acquiredAt ?? "") || 0;
      filtered.sort((a, b) => flip * (at(a) - at(b)) || byName(a, b));
    } else {
      // "1-2" before "1-10" before "Binder U"; cards with no location last either way.
      const where = (item: InventoryItem) => item.shelfLocation?.trim() ?? "";
      filtered.sort((a, b) => {
        const [x, y] = [where(a), where(b)];
        if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1) || byName(a, b);
        return flip * x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" }) || byName(a, b);
      });
    }
  } else if (query.sort === "qty" && query.dir === "asc") {
    filtered.sort((a, b) => inventoryEffectiveQuantity(a) - inventoryEffectiveQuantity(b) || byName(a, b));
  } else {
    filtered.sort((a, b) => {
      const qtyDiff = inventoryEffectiveQuantity(b) - inventoryEffectiveQuantity(a);
      if (qtyDiff !== 0) return qtyDiff;
      return a.displayName.localeCompare(b.displayName);
    });
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;

  return {
    items: filtered.slice(start, start + limit),
    total,
    page: safePage,
    limit,
    totalPages,
  };
}

export function countItemsNeedingImageCache(items: InventoryItem[]): number {
  return items.filter(
    (item) =>
      !item.imageCacheFailedAt &&
      item.frontImageUrl &&
      isTcgplayerCdnUrl(item.frontImageUrl) &&
      !isFirebaseStorageUrl(item.frontImageUrl),
  ).length;
}
