import { browseStoreInventory } from "@/lib/deck-builder/store-inventory-browse";
import { getCachedStoreInventory } from "@/lib/deck-builder/store-inventory-cache";
import { SHELF_BINDERS_V1, SHELF_CABINETS_V1, shelfLocationV1 } from "@/lib/inventory/shelf-location";

/** One in-stock row as the shop floor shows it. `loc` is the real place: "1-1".."4-2", "Binder W"..., or "Bulk". */
export type WarTableShopRow = {
  id: string;
  name: string;
  set?: string;
  num?: string;
  cond?: string;
  finish?: string;
  price: number | null;
  qty: number;
  online: number;
  loc: string | null;
  img?: string;
  ci: string;
  type?: string;
};

const PLACES = new Set<string>([...SHELF_CABINETS_V1, ...SHELF_BINDERS_V1]);

export async function buildWarTableShop(input: { storeId: string; storeSlug: string }): Promise<{
  rows: WarTableShopRow[];
  generatedAt: string;
}> {
  const [browse, inventory] = await Promise.all([
    browseStoreInventory({ storeId: input.storeId, storeSlug: input.storeSlug, game: "magic", sortBy: "price_desc", allRows: true }),
    getCachedStoreInventory(input.storeId),
  ]);
  const byId = new Map(inventory.map((item) => [item.id, item]));
  const rows: WarTableShopRow[] = [];
  for (const card of browse.items) {
    if (card.qty <= 0) continue;
    const item = byId.get(card.inventoryItemId);
    // Staff's own location first; a row they have not placed yet goes where the shop's rules put it.
    const stated = item?.shelfLocation?.trim();
    const loc =
      stated && (PLACES.has(stated) || stated === "Bulk")
        ? stated
        : shelfLocationV1({
            productLine: item?.productLine ?? "Magic",
            market: item?.tcgMarketPrice ?? item?.marketPrice ?? card.listPrice ?? null,
            colorIdentity: card.colorIdentity,
            typeLine: card.typeLine ?? null,
          });
    rows.push({
      id: card.inventoryItemId,
      name: card.name,
      set: card.setName,
      num: card.cardNumber,
      cond: card.condition,
      finish: card.finishLabel,
      price: card.listPrice ?? null,
      qty: card.qty,
      online: card.onlineQty ?? card.qty,
      loc: loc ?? null,
      img: card.imageUrl ?? card.imageProxyUrl,
      ci: (card.colorIdentity ?? []).join(""),
      type: card.typeLine,
    });
  }
  return { rows, generatedAt: new Date().toISOString() };
}
