import { inferInventoryFinish, inventoryFinishBadgeLabel } from "../inventory/inventory-finish-v1";
import { supportsCounterPickup } from "../pickup/counter";
/**
 * Match Professor brew deck card names against a store's browseable magic inventory.
 * Returns in-stock names only — deck art always comes from Scryfall, not inventory photos.
 */
import { resolveStoreBySlug } from "../deck-builder/deck-builder-service";
import { deckBuilderStore } from "../deck-builder/deck-builder-store";
import { getCachedStoreInventory } from "../deck-builder/store-inventory-cache";
import {
  inventoryEffectiveQuantity,
  inventoryOnlineQuantity,
  isInventoryAvailable,
} from "../inventory/status";
import { reservedQuantities } from "../pickup/reservations";
import { dataStore } from "../storage/data-store";
import { cardNameFromInventoryItem } from "../inventory/image-fallback";
import { isMagicInventoryItem } from "../inventory/magic-items";
import { normalizeCardNameForMatch } from "../store-inventory/clerk-tools/magic-commander-inventory";
import type { InventoryItem, PickupReservation, StoreSettings } from "../types";

export const PROFESSOR_BREW_INVENTORY_MATCH_V4_3_V1_VERSION = "professor-brew-inventory-match-v4-3-v1";

export type ProfessorDeckShelfCopyV43 = {
  scryfallId?: string;
  inventoryItemId: string;
  setName?: string;
  setCode?: string;
  collectorNumber?: string;
  condition?: string;
  finish?: string;
  quantity: number;
  /** Channel allocation after holds, independent of whether checkout is configured. */
  onlineQty?: number;
  /** A priced variant in a connected store. Checkout revalidates the cart. */
  cartEligible?: boolean;
  listPrice: number | null;
};

export type ProfessorDeckInventoryEntryV43 = {
  listPrice: number | null;
  quantity: number;
  onlineQty?: number;
  cartEligible?: boolean;
  /** Shelf item backing this match, so the deck editor can add it to the cart. */
  inventoryItemId?: string;
  setName?: string;
  /** Printing of the copy the cart would sell. The deck picture uses this when the player has not chosen one. */
  scryfallId?: string;
  setCode?: string;
  collectorNumber?: string;
  condition?: string;
  finish?: string;
  /** Every in-stock printing of this card, so a chosen printing can be the one added to the cart. */
  shelfCopies?: ProfessorDeckShelfCopyV43[];
};

export type ProfessorBrewInventoryMatchResultV43 = {
  inStockNames: string[];
  /** Deprecated — always empty; inventory photos must not override Scryfall deck art. */
  imageUrls: Record<string, string>;
  inventoryByName: Record<string, ProfessorDeckInventoryEntryV43>;
};

function isNonMagicProductBlob(item: InventoryItem): boolean {
  const blob = `${item.productLine ?? ""} ${item.productName ?? ""} ${item.displayName ?? ""}`.toLowerCase();
  return (
    blob.includes("pokemon") ||
    blob.includes("pokémon") ||
    blob.includes("yu-gi-oh") ||
    blob.includes("yugioh") ||
    blob.includes("digimon")
  );
}

function isProfessorBrewInventoryCandidate(item: InventoryItem): boolean {
  if (!isMagicInventoryItem(item)) return false;
  if (item.category && item.category !== "magic") return false;
  if (isNonMagicProductBlob(item)) return false;
  return true;
}

// One pass over stock, followed by only the relevant printings for each card.
// A different known Oracle identity must not leak in via the name fallback.
export function indexProfessorShelf(items: InventoryItem[]) {
  const byName = new Map<string, InventoryItem[]>();
  const byOracle = new Map<string, InventoryItem[]>();
  function append(index: Map<string, InventoryItem[]>, key: string, item: InventoryItem) {
    if (!key) return;
    const bucket = index.get(key);
    if (bucket) bucket.push(item);
    else index.set(key, [item]);
  }
  for (const item of items) {
    append(byName, normalizeCardNameForMatch(cardNameFromInventoryItem(item)), item);
    append(byOracle, item.catalogOracleId?.trim() ?? "", item);
  }
  return (name: string, identity?: string) => {
    const sameName = byName.get(normalizeCardNameForMatch(name)) ?? [];
    const known = new Set(sameName.map(item => item.catalogOracleId?.trim()).filter(Boolean));
    const requested = typeof identity === "string" ? identity.trim() : "";
    if (!requested && known.size > 1) return [];
    const oracle = requested || sameName.find(i => i.catalogOracleId?.trim())?.catalogOracleId?.trim();
    if (!oracle) return sameName;
    const exact = byOracle.get(oracle) ?? [];
    const legacy = known.size > 1 || (known.size && !known.has(oracle))
      ? [] : sameName.filter(item => !item.catalogOracleId?.trim());
    return [...exact, ...legacy];
  };
}

/** Keep this aligned with checkout's effective stock minus active pickup holds. */
export function professorShelfInventory(
  store: Pick<StoreSettings, "id" | "shopifyIntegration" | "posProvider">,
  items: InventoryItem[],
  reservations: Pick<PickupReservation, "storeId" | "status" | "lines">[],
): Map<InventoryItem, ProfessorDeckShelfCopyV43> {
  const held = reservedQuantities(reservations.filter((r) => r.storeId === store.id));
  const counter = supportsCounterPickup(store);
  const connected = Boolean(store.shopifyIntegration?.enabled && store.shopifyIntegration.shopDomain);
  const shelf = new Map<InventoryItem, ProfessorDeckShelfCopyV43>();
  for (const item of items) {
    if (item.storeId !== store.id || !isInventoryAvailable(item) || !isProfessorBrewInventoryCandidate(item))
      continue;
    const quantity = inventoryEffectiveQuantity(item) - (held.get(item.id) ?? 0);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) continue;
    const linked = connected && Boolean(item.shopifyListing?.variantId?.trim());
    const listPrice = (linked ? item.shopifyListing?.exportPrice : undefined) ?? item.listPrice ?? null;
    shelf.set(item, {
      scryfallId: item.catalogScryfallId?.trim() || undefined,
      inventoryItemId: item.id,
      setName: item.setName,
      setCode: item.catalogSetCode,
      collectorNumber: item.cardNumber,
      condition: item.tcgplayerCondition ?? item.condition,
      finish: inventoryFinishBadgeLabel(inferInventoryFinish(item)) ?? undefined,
      quantity,
      onlineQty: counter ? 0 : Math.min(quantity, inventoryOnlineQuantity(item)),
      cartEligible: (counter || linked) && listPrice != null && Number.isFinite(listPrice) && listPrice > 0,
      listPrice,
    });
  }
  return shelf;
}

// Shelf visibility needs one index over sellable stock, not a separate
// catalog lookup for every unknown card in every saved deck.
export function purchasableNames(
  shelf: ReturnType<typeof professorShelfInventory>,
  names: string[],
  ids: Record<string, string> = {},
) {
  const eligible = [...shelf]
    .filter(
      ([, row]) =>
        row.cartEligible &&
        !!row.inventoryItemId &&
        !row.inventoryItemId.startsWith("catalog:") &&
        row.quantity > 0 &&
        row.onlineQty != null &&
        Number.isFinite(row.listPrice) &&
        (row.listPrice ?? 0) > 0,
    )
    .map(([item]) => item);
  const lookup = indexProfessorShelf(eligible);
  return names.filter(name => lookup(name, ids[name]).length > 0);
}
export async function matchProfessorDeckCardsInStoreInventory(args: {
  storeSlug: string;
  cardNames: string[];
  checkOnly?: boolean;
  oracleIds?: Record<string, string>;
}): Promise<ProfessorBrewInventoryMatchResultV43> {
  const store = await resolveStoreBySlug(args.storeSlug);
  if (!store) return { inStockNames: [], imageUrls: {}, inventoryByName: {} };

  const [items, reservations] = await Promise.all([
    getCachedStoreInventory(store.id),
    dataStore.getActivePickupLines(store.id).catch(() => null),
  ]);
  // A missing hold snapshot must not imply every copy is available.
  if (!reservations) return { inStockNames: [], imageUrls: {}, inventoryByName: {} };
  const shelf = professorShelfInventory(store, items, reservations);
  if (args.checkOnly)
    return {
      inStockNames: purchasableNames(shelf, args.cardNames, args.oracleIds),
      inventoryByName: {},
      imageUrls: {},
    };
  // Filter exhausted printings before indexing so they cannot hide a second copy.
  const lookup = indexProfessorShelf([...shelf.keys()]);
  const uniqueNames = [...new Set(args.cardNames.map(n => n.trim()).filter(Boolean))];
  const inventoryByName: Record<string, ProfessorDeckInventoryEntryV43> = Object.create(null);

  const matched = await Promise.all(
    uniqueNames.map(async (name) => {
      const supplied = args.oracleIds?.[name];
      let items = lookup(name, supplied);
      if (!items.length && !supplied) {
        // Only old, unresolved rows require a catalog round trip.
        const oracle = await deckBuilderStore.findCatalogOracleByCanonicalName(name).catch(() => null);
        if (oracle?.id) items = lookup(name, oracle.id);
      }
      if (!items.length) return null;
      const copies = items.map(item => shelf.get(item)!);
      inventoryByName[name] = { ...copies[0], shelfCopies: copies };
      return name;
    }),
  );

  const inStockNames = matched
    .filter((name): name is string => Boolean(name))
    .sort((a, b) => a.localeCompare(b));
  return { inStockNames, imageUrls: {}, inventoryByName };
}
