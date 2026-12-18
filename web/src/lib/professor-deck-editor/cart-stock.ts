import type { ProfessorDeckInventoryEntryV43 } from "../deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import { splitCopyOwnership } from "../collection/owned-index";

/** Never substitute a different printing or use an older shelf snapshot as a cart offer. */
export function professorCartOffer(entry?: ProfessorDeckInventoryEntryV43, printingId?: string) {
  const item = printingId && entry?.scryfallId !== printingId
    ? entry?.shelfCopies?.find((copy) => copy.scryfallId === printingId && copy.cartEligible)
    : entry;
  if (!item?.inventoryItemId || !item.cartEligible || item.quantity <= 0 ||
      item.onlineQty == null || item.listPrice == null || item.listPrice <= 0) return null;
  return {
    inventoryItemId: item.inventoryItemId,
    setName: item.setName,
    unitPrice: item.listPrice,
    maxQuantity: item.quantity,
    onlineQty: item.onlineQty,
  };
}

export function professorShoppingSplit(
  card: {
    copies: number;
    copyOwnership?: { owned: number };
    derivedMarkers?: readonly { kind: string }[];
    printing?: { scryfallId?: string } | null;
  },
  entry?: ProfessorDeckInventoryEntryV43,
) {
  const offer = professorCartOffer(entry, card.printing?.scryfallId);
  const owned = card.copyOwnership?.owned ??
    (card.derivedMarkers?.some((marker) => marker.kind === "owned") ? card.copies : 0);
  return { ...splitCopyOwnership(card.copies, owned, offer?.maxQuantity ?? 0), offer };
}
