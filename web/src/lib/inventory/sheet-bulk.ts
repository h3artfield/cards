import { resolveCatalogFromBulkIndex, type ScryfallBulkIndex } from "../deck-builder/scryfall-bulk-index";
import type { InventoryItem } from "../types";
import { marketForShelfV1 } from "./refile-bulk";
import { applyShelfRowEdit, shelfCustomerName, type ShelfRowEdit } from "./shelf-row-edit";
import { shelfLocationV1 } from "./shelf-location";

export type LocationProposal = {
  id: string;
  name: string;
  from: string;
  to: string | null;
};

/**
 * Magic still needs a type line and a colour identity before the shelf rules
 * can choose a cabinet or binder. Stored fields are enough; otherwise the
 * catalog has to be opened.
 */
export function shelfProposalNeedsCatalog(item: InventoryItem): boolean {
  const line = (
    item.productLine?.trim() ||
    (item.category === "pokemon" ? "Pokemon" : item.category === "magic" ? "Magic" : "")
  ).toLowerCase();
  if (!line.includes("magic")) return false;
  if (!item.catalogTypeLine?.trim()) return true;
  return item.catalogColorIdentity == null && item.catalogColors == null;
}

/**
 * Where the price and colour rules would file this card.
 * The spot comes from the selling price and, for Magic, the colour identity
 * and card type. It is not copied from another copy of the same card.
 * The top-500 Commander list is only for new buyback intake, so it is not consulted here.
 */
export function proposeShelfLocation(
  item: InventoryItem,
  catalog: ScryfallBulkIndex | null = null,
): LocationProposal {
  const card = catalog ? resolveCatalogFromBulkIndex(item, catalog)?.catalog : undefined;
  const productLine =
    item.productLine?.trim() ||
    (item.category === "pokemon" ? "Pokemon" : item.category === "magic" ? "Magic" : "");
  const to = shelfLocationV1({
    productLine,
    market: marketForShelfV1(item),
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
