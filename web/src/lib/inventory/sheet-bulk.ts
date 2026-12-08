import type { ScryfallBulkIndex } from "../deck-builder/scryfall-bulk-index";
import type { InventoryItem } from "../types";
import { catalogCardForLocationV1 } from "./combined-list";
import { applyShelfRowEdit, shelfCustomerName, type ShelfRowEdit } from "./shelf-row-edit";
import { shelfLocationV1 } from "./shelf-location";

export type LocationProposal = {
  id: string;
  name: string;
  from: string;
  to: string | null;
};

/**
 * Where the price and color rules would file this card.
 * The top-500 Commander list is only for new buyback intake, so it is not consulted here.
 */
export function proposeShelfLocation(
  item: InventoryItem,
  catalog: ScryfallBulkIndex | null = null,
): LocationProposal {
  const card = catalogCardForLocationV1(
    catalog,
    item.tcgplayerProductId ?? "",
    item.productName ?? item.displayName,
    item.setName ?? "",
  );
  const to = shelfLocationV1({
    productLine: item.productLine ?? "",
    market: item.tcgMarketPrice ?? item.listPrice ?? null,
    colors: card?.colors ?? item.catalogColors,
    colorIdentity: card?.colorIdentity ?? item.catalogColorIdentity,
    typeLine: card?.typeLine ?? item.catalogTypeLine,
  });
  return {
    id: item.id,
    name: shelfCustomerName(item),
    from: item.shelfLocation?.trim() ?? "",
    to,
  };
}

/** Take the whole line off the shelf. History keeps the quantity change. */
export function withdrawShelfRow(
  item: InventoryItem,
  now: string,
  by?: string,
): { ok: true; item: InventoryItem } | { ok: false; error: string } {
  const edited = applyShelfRowEdit(item, { quantity: 0 }, now, by);
  if (!edited.ok) return edited;
  return {
    ok: true,
    item: { ...edited.item, status: "withdrawn", quantityOnline: 0, quantityInStore: 0 },
  };
}

export function applyShelfEdit(
  item: InventoryItem,
  edit: ShelfRowEdit,
  now: string,
  by?: string,
) {
  return applyShelfRowEdit(item, edit, now, by);
}
