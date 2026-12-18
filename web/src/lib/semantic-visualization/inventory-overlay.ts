import { inventoryEffectiveQuantity, isInventoryAvailable } from "../inventory/status";
import type { InventoryItem } from "../types";
import type { SemanticMapInventoryOverlay } from "./types";

export function inventoryOverlayForStore(
  inventory: InventoryItem[],
  storeId: string,
  storeSlug: string,
): Record<string, SemanticMapInventoryOverlay> {
  const byOracle = new Map<string, SemanticMapInventoryOverlay>();

  for (const item of inventory) {
    if (item.storeId !== storeId || !item.catalogOracleId || !isInventoryAvailable(item)) continue;
    if (item.category && item.category !== "magic") continue;
    const qty = inventoryEffectiveQuantity(item);
    if (qty <= 0) continue;

    const existing = byOracle.get(item.catalogOracleId) ?? {
      oracleId: item.catalogOracleId,
      inStock: true,
      totalQty: 0,
      items: [],
    };

    existing.totalQty += qty;
    existing.items.push({
      inventoryItemId: item.id,
      name: item.displayName,
      qty,
      listPrice: item.listPrice,
      tcgLowPrice: item.tcgLowPrice,
      imageUrl: item.frontImageUrl,
      imageProxyUrl: `/api/store/${storeSlug}/inventory/image?itemId=${encodeURIComponent(item.id)}`,
      setName: item.setName,
    });
    byOracle.set(item.catalogOracleId, existing);
  }

  return Object.fromEntries(byOracle);
}
