import type { ConditionEstimate, InventoryItem } from "../types";
import { isManualCardLinkKeyV1 } from "./card-link-key";
import {
  buildManualInventoryItem,
  findManualMergeTarget,
  ManualAddError,
  manualConditionText,
  mergeManualAdd,
  type ManualFinish,
} from "./manual-add";
import { applyShelfRowEdit, SHELF_CONDITIONS, shelfConditionLabel, shelfCustomerName, withChangeEntries } from "./shelf-row-edit";
import { inventoryEffectiveQuantity, isCatalogImportItem, isTcgplayerImportItem } from "./status";

/**
 * Fixing copies that were entered as the wrong card. A line of stock is one row
 * with a count, so the copies are taken off that row and added to the right
 * card's row (an existing one when the store already stocks it, a new one when
 * not). Their QR stickers were printed for the old card and need reprinting.
 */

/** The printing picked as the right card, as the catalog describes it. */
export type CopyMovePrinting = {
  name: string;
  setName?: string;
  cardNumber?: string;
  finish: ManualFinish;
  tcgplayerProductId?: string;
  rarity?: string;
  imageUrl?: string;
  scryfallId?: string;
};

export type CopyMoveInput = {
  source: InventoryItem;
  inventory: InventoryItem[];
  quantity: number;
  printing: CopyMovePrinting;
  condition: ConditionEstimate;
  /** Shelf price for a new row. Left out, the copies keep the price they had. An existing row keeps its own. */
  price?: number;
  /** Market price behind that shelf price, stored on a new row. */
  marketPrice?: number;
  movedBy?: string;
  /** Caller-supplied so tests stay deterministic. */
  id?: string;
  now?: string;
};

export type CopyMove = {
  source: InventoryItem;
  target: InventoryItem;
  /** True when the copies joined a row the store already had. */
  merged: boolean;
  quantity: number;
  /** Said to the clerk when the old line also comes from TCGplayer, whose next import would put the copies back. */
  warning?: string;
};

/**
 * The shelf price for copies moved onto a different printing. The market price
 * wins. A price the clerk typed, different from the line they moved off, is kept.
 */
export function priceForMovedPrinting(input: {
  sourcePrice?: number;
  typedPrice?: number;
  quotedShelfPrice?: number | null;
}): number {
  const quoted = input.quotedShelfPrice;
  const typed = input.typedPrice;
  const source = input.sourcePrice;
  const untouched = typed == null || !Number.isFinite(typed) || typed === source;
  if (quoted != null && quoted > 0 && untouched) return quoted;
  if (typed != null && Number.isFinite(typed) && typed >= 0) return typed;
  return source ?? 0;
}

/** The condition a row was entered with, as one of the five grades; Near Mint when it can't be told. */
export function rowConditionEstimate(item: InventoryItem): ConditionEstimate {
  if (item.condition && SHELF_CONDITIONS.some((row) => row.condition === item.condition)) return item.condition;
  const label = shelfConditionLabel(item).toLowerCase();
  return SHELF_CONDITIONS.find((row) => label.startsWith(row.label.toLowerCase()))?.condition ?? "NM";
}

/**
 * A shelf name as the card database spells it. TCGplayer adds the treatment to
 * the name ("Aang and Katara (Borderless)", "Sol Ring [Foil Etched]"); Scryfall
 * keeps it on the printing, so a search for the full shelf name finds nothing.
 */
export function catalogSearchName(name: string): string {
  const bare = name
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/\s*\[[^\]]*\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return bare || name.trim();
}

function lineLabel(item: Pick<InventoryItem, "displayName" | "productName" | "setName" | "cardNumber">): string {
  const where = [item.setName, item.cardNumber ? `#${item.cardNumber}` : null].filter(Boolean).join(" ");
  return where ? `${shelfCustomerName(item)} (${where})` : shelfCustomerName(item);
}

export function planCopyMove(input: CopyMoveInput): CopyMove {
  const { source } = input;
  if (!isCatalogImportItem(source)) {
    throw new ManualAddError("Only a line with a copy count can be fixed this way", "source");
  }
  const copies = inventoryEffectiveQuantity(source);
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new ManualAddError("Move at least one copy", "quantity");
  }
  if (input.quantity > copies) {
    throw new ManualAddError(`This line has only ${copies} ${copies === 1 ? "copy" : "copies"} to move`, "quantity");
  }

  const now = input.now ?? new Date().toISOString();
  const price = input.price ?? source.listPrice ?? 0;
  const built = buildManualInventoryItem({
    storeId: source.storeId,
    displayName: input.printing.name,
    category: source.category ?? "magic",
    setName: input.printing.setName,
    cardNumber: input.printing.cardNumber,
    condition: input.condition,
    finish: input.printing.finish,
    tcgplayerProductId: input.printing.tcgplayerProductId,
    rarity: input.printing.rarity,
    imageUrl: input.printing.imageUrl,
    quantity: input.quantity,
    price,
    marketPrice: input.marketPrice,
    unitCost: source.purchasePrice,
    addedBy: input.movedBy,
    id: input.id,
    now,
  });

  const sameKey = Boolean(built.cardLinkKey) && built.cardLinkKey === source.cardLinkKey && !isManualCardLinkKeyV1(built.cardLinkKey!);
  const samePrinting =
    Boolean(input.printing.scryfallId) &&
    input.printing.scryfallId === source.catalogScryfallId &&
    manualConditionText(input.condition, input.printing.finish).toLowerCase() === shelfConditionLabel(source).toLowerCase();
  if (sameKey || samePrinting) {
    throw new ManualAddError("That's the card this line already is. Pick the printing, condition or finish the copies really are.", "printing");
  }

  const left = applyShelfRowEdit(source, { quantity: copies - input.quantity }, now, input.movedBy);
  if (!left.ok) throw new ManualAddError(left.error, "quantity");

  const others = input.inventory.filter((row) => row.id !== source.id);
  const existing = findManualMergeTarget(others, built);
  const fromLabel = lineLabel(source);
  const toLabel = lineLabel(existing ?? built);
  const n = input.quantity;

  const nextSource = withChangeEntries(
    left.item,
    [{ at: now, field: "moved", from: "", to: `${n} moved to ${toLabel}` }],
    input.movedBy,
  );

  let target: InventoryItem;
  if (existing) {
    const before = inventoryEffectiveQuantity(existing);
    const merged = mergeManualAdd(existing, built);
    target = withChangeEntries(
      merged,
      [
        { at: now, field: "quantity", from: String(before), to: String(inventoryEffectiveQuantity(merged)) },
        { at: now, field: "moved", from: "", to: `${n} moved in from ${fromLabel}` },
      ],
      input.movedBy,
    );
  } else {
    target = withChangeEntries(
      { ...built, shelfLocation: source.shelfLocation },
      [{ at: now, field: "moved", from: "", to: `${n} moved in from ${fromLabel}` }],
      input.movedBy,
    );
  }

  return {
    source: nextSource,
    target,
    merged: Boolean(existing),
    quantity: n,
    warning: isTcgplayerImportItem(source)
      ? `${fromLabel} also comes from TCGplayer. Fix it there too, or the next TCGplayer import puts the ${n === 1 ? "copy" : "copies"} back on this line.`
      : undefined,
  };
}
