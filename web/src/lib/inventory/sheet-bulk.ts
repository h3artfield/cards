import { resolveCatalogFromBulkIndex, type ScryfallBulkIndex } from "../deck-builder/scryfall-bulk-index";
import type { InventoryItem } from "../types";
import { isRealOrder } from "./duplicate-stock-drops";
import { marketForShelfV1 } from "./refile-bulk";
import type { SaleRecord } from "./sale-records";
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

/**
 * Remove one shelf row.
 * No paid sale: the row itself is deleted, and its sale history goes with it,
 * so a quantity edit that was written down as a sale leaves the daily report.
 * A paid sale: the row stays withdrawn, with only those paid sales, so the
 * daily report still has them. The caller deletes the Shopify product either way.
 */
export function planShelfRemoval(
  item: InventoryItem,
  records: ReadonlyArray<Pick<SaleRecord, "origin" | "inferred" | "shopifyOrderId" | "at">>,
  now: string,
  by?: string,
): { action: "delete" } | { action: "keep"; item: InventoryItem } {
  const paid = records.filter((record) => isRealOrder(record as SaleRecord));
  if (paid.length === 0) return { action: "delete" };
  const paidAt = new Set(paid.map((record) => record.at));
  const edited = applyShelfRowEdit(item, { quantity: 0 }, now, by);
  if (!edited.ok) return { action: "delete" };
  const { shopifyListing: _removed, ...withoutListing } = edited.item;
  return {
    action: "keep",
    item: {
      ...withoutListing,
      status: "withdrawn",
      quantityOnline: 0,
      quantityInStore: 0,
      saleLog: (item.saleLog ?? []).filter((entry) => paidAt.has(entry.at)),
    },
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
