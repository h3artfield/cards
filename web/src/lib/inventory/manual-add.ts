import type { CardCategory, ConditionEstimate, InventoryItem } from "../types";
import { cardLinkKeyV1, isManualCardLinkKeyV1, manualCardLinkKeyV1 } from "./card-link-key";

/**
 * Cards a clerk enters by hand — packs we cracked, or a trade-in that never
 * went through the buyback flow. These rows are quantity-tracked like a CSV
 * import, but they carry no tcgplayerListingKey, which is what keeps a later
 * TCGplayer import from withdrawing stock it has never heard of.
 */
export const MANUAL_FINISHES = ["nonfoil", "foil", "etched"] as const;
export type ManualFinish = (typeof MANUAL_FINISHES)[number];

export const MANUAL_FINISH_LABELS: Record<ManualFinish, string> = {
  nonfoil: "Non-foil",
  foil: "Foil",
  etched: "Etched foil",
};

/** Where a hand-added copy can be bought. `both` is the shelf and the online shop. */
export const MANUAL_STOCK_CHANNELS = ["both", "instore"] as const;
export type ManualStockChannel = (typeof MANUAL_STOCK_CHANNELS)[number];

/** English has no barcode ending. The other nine match the endings already on imported rows. */
export const MANUAL_LANGUAGES = ["en", "ja", "zh", "ko", "de", "fr", "it", "es", "pt", "ru"] as const;
export type ManualLanguage = (typeof MANUAL_LANGUAGES)[number];

export const MANUAL_LANGUAGE_LABELS: Record<ManualLanguage, string> = {
  en: "English",
  ja: "Japanese",
  zh: "Chinese",
  ko: "Korean",
  de: "German",
  fr: "French",
  it: "Italian",
  es: "Spanish",
  pt: "Portuguese",
  ru: "Russian",
};

export function manualLanguageV1(value: unknown): ManualLanguage {
  if (value == null || value === "" || value === "en") return "en";
  if (typeof value === "string" && (MANUAL_LANGUAGES as readonly string[]).includes(value)) {
    return value as ManualLanguage;
  }
  throw new ManualAddError("Pick a language", "language");
}

/** What the shop pays when buying a card at the counter. */
export const MANUAL_BUY_CASH_RATE = 0.5;
export const MANUAL_BUY_CREDIT_RATE = 0.7;

/**
 * Cash and store credit for a batch of cards being bought.
 * Each line is market price times quantity. A line with no market is left out.
 */
export function manualBuyOfferTotals(
  lines: readonly { market?: number | null; quantity?: number }[],
  rates?: { cashRate: number; creditRate: number },
): { cash: number; credit: number; unpriced: number } {
  const cashRate = rates?.cashRate ?? MANUAL_BUY_CASH_RATE;
  const creditRate = rates?.creditRate ?? MANUAL_BUY_CREDIT_RATE;
  let cashCents = 0;
  let creditCents = 0;
  let unpriced = 0;
  for (const line of lines) {
    const market = line.market;
    if (market == null || !Number.isFinite(market) || market <= 0) {
      unpriced += 1;
      continue;
    }
    const qty = Math.max(1, Math.floor(line.quantity ?? 1) || 1);
    const valueCents = Math.round(market * 100) * qty;
    cashCents += Math.round(valueCents * cashRate);
    creditCents += Math.round(valueCents * creditRate);
  }
  return { cash: cashCents / 100, credit: creditCents / 100, unpriced };
}

export type ManualAddInput = {
  storeId: string;
  displayName: string;
  category?: CardCategory;
  setName?: string;
  cardNumber?: string;
  condition: ConditionEstimate;
  quantity: number;
  /** Shelf price per copy. */
  price: number;
  /** Market figure the shelf price came from, when priced by JustTCG. */
  marketPrice?: number;
  /** What we paid per copy, when it came from a trade rather than a pack. */
  unitCost?: number;
  /** Paper finish. Left out, the card is non-foil. */
  finish?: ManualFinish;
  /** Named treatment such as "Surge Foil". Included in the barcode when set. */
  treatment?: string;
  /** Printed language. English is the default and does not change the barcode. */
  language?: ManualLanguage;
  /**
   * `both` (the default) can be bought online and in the store.
   * `instore` stays on the shelf and is not listed online.
   */
  channel?: ManualStockChannel;
  /** The printing's TCGplayer product id, when the catalog knows it. It gives the card the same QR code an imported copy has. */
  tcgplayerProductId?: string;
  rarity?: string;
  imageUrl?: string;
  addedBy?: string;
  /** Caller-supplied so tests stay deterministic. */
  id?: string;
  now?: string;
};

export class ManualAddError extends Error {
  constructor(
    message: string,
    readonly field: string,
  ) {
    super(message);
    this.name = "ManualAddError";
  }
}

const CONDITION_LABELS: Record<ConditionEstimate, string> = {
  NM: "Near Mint",
  LP: "Lightly Played",
  MP: "Moderately Played",
  HP: "Heavily Played",
  DMG: "Damaged",
};

export function manualConditionLabel(condition: ConditionEstimate): string {
  return CONDITION_LABELS[condition];
}

/**
 * Condition and finish as one line of text, spelled the way a TCGplayer import
 * spells it ("Near Mint Foil"). The finish is not a field of its own anywhere:
 * labels, the QR key, Shopify titles and stock searches all read it from here,
 * so a hand-added foil reads exactly like an imported one.
 */
export function manualConditionText(
  condition: ConditionEstimate,
  finish: ManualFinish = "nonfoil",
  treatment?: string,
  language?: ManualLanguage,
): string {
  const base = CONDITION_LABELS[condition];
  const named = treatment?.trim();
  const line =
    named && named.toLowerCase() !== "none"
      ? `${base} ${named}`
      : finish === "foil"
        ? `${base} Foil`
        : finish === "etched"
          ? `${base} Etched Foil`
          : base;
  const spoken = language && language !== "en" ? MANUAL_LANGUAGE_LABELS[language] : "";
  return spoken ? `${line} - ${spoken}` : line;
}

const MAX_QUANTITY = 10_000;
const MAX_PRICE = 1_000_000;

function money(value: number, field: string, label: string): number {
  if (!Number.isFinite(value)) throw new ManualAddError(`${label} must be a number`, field);
  if (value < 0) throw new ManualAddError(`${label} cannot be negative`, field);
  if (value >= MAX_PRICE) {
    throw new ManualAddError(`${label} is unrealistically high`, field);
  }
  return Math.round(value * 100) / 100;
}

/**
 * Build one inventory row from clerk input. Pure and total: it either returns a
 * row that is valid everywhere downstream, or throws with the offending field.
 */
export function buildManualInventoryItem(input: ManualAddInput): InventoryItem {
  const displayName = input.displayName?.trim();
  if (!displayName) throw new ManualAddError("Card name is required", "displayName");

  if (!CONDITION_LABELS[input.condition]) {
    throw new ManualAddError("Pick a condition", "condition");
  }

  if (!Number.isInteger(input.quantity)) {
    throw new ManualAddError("Quantity must be a whole number", "quantity");
  }
  if (input.quantity < 1) {
    throw new ManualAddError("Add at least one copy", "quantity");
  }
  if (input.quantity > MAX_QUANTITY) {
    throw new ManualAddError(
      `Quantity cannot exceed ${MAX_QUANTITY.toLocaleString()}`,
      "quantity",
    );
  }

  const price = money(input.price, "price", "Price");
  if (price === 0) {
    // Shopify export skips rows with no price, so a zero would silently sit
    // in inventory and never reach the storefront.
    throw new ManualAddError("Set a price so the card can be listed", "price");
  }

  const finish = input.finish ?? "nonfoil";
  if (!MANUAL_FINISHES.includes(finish)) throw new ManualAddError("Pick a finish", "finish");
  const language = manualLanguageV1(input.language);
  const channel = input.channel ?? "both";
  if (!MANUAL_STOCK_CHANNELS.includes(channel)) {
    throw new ManualAddError("Choose online & in-store, or in-store only", "channel");
  }
  const tcgplayerProductId = input.tcgplayerProductId?.trim() || undefined;
  if (tcgplayerProductId && !/^\d{1,12}$/.test(tcgplayerProductId)) {
    throw new ManualAddError("That TCGplayer id is not a number", "tcgplayerProductId");
  }

  const now = input.now ?? new Date().toISOString();
  const quantity = input.quantity;
  const id = input.id ?? crypto.randomUUID();
  const conditionText = manualConditionText(input.condition, finish, input.treatment, language);
  const category = input.category ?? "magic";

  return {
    id,
    storeId: input.storeId,
    source: "manual",
    displayName,
    productName: displayName,
    category,
    // Labels and shelf rules go by product line, as they do for imported rows.
    productLine: category === "magic" ? "Magic" : undefined,
    rarity: input.rarity?.trim() || undefined,
    tcgplayerProductId,
    // Every hand-added card can have a QR sticker. With a TCGplayer id it is the same code an
    // imported copy of the card carries; without one it is built from this row's own id.
    cardLinkKey: (tcgplayerProductId ? cardLinkKeyV1(tcgplayerProductId, conditionText) : null) ?? manualCardLinkKeyV1(id, conditionText),
    setName: input.setName?.trim() || undefined,
    cardNumber: input.cardNumber?.trim() || undefined,
    condition: input.condition,
    // Shopify titles and tags read the human label, matching CSV rows.
    tcgplayerCondition: conditionText,
    itemType: "raw",
    frontImageUrl: input.imageUrl?.trim() || undefined,
    quantity,
    quantityOnHand: quantity,
    quantityAvailable: quantity,
    // No split means the copies can be bought online and in the store.
    // In-store only keeps a split with nothing online, so the shop won't ship them.
    // The register still gets a listing, because the gun has to scan the shelf copy.
    ...(channel === "instore" ? { quantityInStore: quantity, quantityOnline: 0 } : {}),
    listPrice: price,
    ...(input.marketPrice != null && input.marketPrice > 0
      ? {
          tcgMarketPrice: Math.round(input.marketPrice * 100) / 100,
          marketPrice: Math.round(input.marketPrice * 100) / 100,
        }
      : {}),
    purchasePrice:
      input.unitCost == null
        ? undefined
        : money(input.unitCost, "unitCost", "Cost"),
    purchaseType: input.unitCost == null ? undefined : "trade",
    status: "on_hand",
    acquiredAt: now,
    addedBy: input.addedBy?.trim() || undefined,
  };
}

/**
 * The row a hand-added card should be added to instead of becoming a row of
 * its own: one in this store, still stocked or stockable, with the same QR
 * key. Two rows with one key would mean two Shopify products with one barcode
 * and a shelf count split in two.
 *
 * Keys built from a row's own id ("m-…") never match another row, so only a
 * card with a TCGplayer id can merge.
 */
export function findManualMergeTarget(inventory: InventoryItem[], added: InventoryItem): InventoryItem | null {
  const key = added.cardLinkKey;
  if (!key || isManualCardLinkKeyV1(key)) return null;
  const matches = inventory.filter(
    (row) =>
      row.id !== added.id &&
      row.storeId === added.storeId &&
      row.cardLinkKey === key &&
      // Quantity-tracked rows only: a one-off buyback single has no count to add to.
      (row.source === "manual" || row.source === "tcgplayer_import" || row.source === "shopify_import") &&
      (row.status ?? "on_hand") !== "sold" &&
      (row.status ?? "on_hand") !== "withdrawn",
  );
  const stocked = (row: InventoryItem) => (row.quantityOnHand ?? row.quantity ?? 0) > 0;
  return matches.find(stocked) ?? matches[0] ?? null;
}

/**
 * Adds hand-entered copies to a row that already holds the same card. The
 * row keeps its price, its listing and its QR code; the clerk's cost is
 * recorded only when the row has none.
 */
/**
 * Where the new copies sit on a row that already exists.
 * `keep` is a move between printings: a split row gains them in the store, an unsplit row stays unsplit.
 */
export function mergeManualAdd(
  existing: InventoryItem,
  added: InventoryItem,
  channel: ManualStockChannel | "keep" = "keep",
): InventoryItem {
  const more = Math.max(0, Math.trunc(added.quantity ?? 0));
  const onHand = Math.max(0, existing.quantityOnHand ?? existing.quantity ?? 0) + more;
  const hasCost = existing.purchasePrice != null;
  const hadSplit = existing.quantityInStore != null || existing.quantityOnline != null;
  const before = Math.max(0, existing.quantityOnHand ?? existing.quantity ?? 0);
  const split =
    channel === "instore"
      ? hadSplit
        ? {
            quantityInStore: Math.max(0, existing.quantityInStore ?? 0) + more,
            quantityOnline: existing.quantityOnline ?? 0,
          }
        : { quantityInStore: more, quantityOnline: before }
      : channel === "both" && hadSplit
        ? {
            quantityInStore: existing.quantityInStore ?? 0,
            quantityOnline: Math.max(0, existing.quantityOnline ?? 0) + more,
          }
        : {
            quantityInStore: hadSplit ? Math.max(0, existing.quantityInStore ?? 0) + more : existing.quantityInStore,
            quantityOnline: existing.quantityOnline,
          };
  return {
    ...existing,
    quantity: Math.max(0, existing.quantity ?? existing.quantityOnHand ?? 0) + more,
    quantityOnHand: onHand,
    quantityAvailable: existing.quantityAvailable == null ? existing.quantityAvailable : Math.max(0, existing.quantityAvailable) + more,
    ...split,
    purchasePrice: hasCost ? existing.purchasePrice : added.purchasePrice,
    purchaseType: hasCost ? existing.purchaseType : (added.purchaseType ?? existing.purchaseType),
    status: existing.status ?? "on_hand",
  };
}

/** What the clerk is told when their copies went onto an existing row. */
export function manualMergeNotice(existing: InventoryItem, added: InventoryItem): string {
  const name = existing.productName?.trim() || existing.displayName;
  const base = `Added ${added.quantity ?? 0} to the existing ${name} (${existing.tcgplayerCondition ?? added.tcgplayerCondition ?? "Near Mint"}) listing, at its price.`;
  return existing.source === "tcgplayer_import"
    ? `${base} This card is also on TCGplayer; the next TCGplayer import sets its count from there.`
    : base;
}

// TCGplayer encodes Rainbow Foil in the product, not the condition.
export function inventoryPrintingName(name: string, rainbow?: boolean): string {
  return rainbow && !/\(Rainbow Foil\)$/i.test(name) ? name + " (Rainbow Foil)" : name;
}

/** Scryfall may share the same image and number across two distinct listings. */
export function manualListingChoices<T extends NonNullable<ManualPrinting>>(hit: T): T[] {
  if (!hit.tcgplayerRainbowId) return [hit];
  return MANUAL_FINISHES.filter(f =>
    f === "foil" || (f === "nonfoil" ? !!hit.tcgplayerId : hit.finishes?.includes(f))
  ).map(f => ({ ...hit, finishes: [f] }));
}

export function manualListingLabel(hit: NonNullable<ManualPrinting>, finish: ManualFinish): string {
  return hit.tcgplayerRainbowId && finish === "foil" ? "Rainbow Foil" : MANUAL_FINISH_LABELS[finish];
}

/** What the catalog says about the printing being added. Null when it could not be read. */
export type ManualPrinting = {
  finishes?: ManualFinish[];
  tcgplayerId?: string;
  tcgplayerEtchedId?: string;
  tcgplayerRainbowId?: string;
  rarity?: string;
} | null;

/**
 * The finish and TCGplayer id to save for a hand-added card, given what the
 * catalog says about the printing. A finish the printing does not come in is
 * refused. Etched foil is its own product on TCGplayer, so it takes the etched
 * id or none; it never borrows the regular product's id (and so its QR code).
 */
export function resolveManualPrinting(
  finish: ManualFinish | undefined,
  printing: ManualPrinting,
): { finish: ManualFinish; tcgplayerProductId?: string; rarity?: string; rainbow?: boolean } {
  const offered = printing?.tcgplayerRainbowId
    ? manualListingChoices(printing).map(row => row.finishes![0])
    : printing?.finishes?.length ? printing.finishes : null;
  const chosen = finish ?? (offered && !offered.includes("nonfoil") ? offered[0]! : "nonfoil");
  if (!MANUAL_FINISHES.includes(chosen)) throw new ManualAddError("Pick a finish", "finish");
  if (offered && !offered.includes(chosen)) {
    throw new ManualAddError(
      `This printing doesn't come in ${MANUAL_FINISH_LABELS[chosen].toLowerCase()}. It comes in: ${offered.map((f) => MANUAL_FINISH_LABELS[f].toLowerCase()).join(", ")}.`,
      "finish",
    );
  }
  const rainbow = chosen === "foil" && Boolean(printing?.tcgplayerRainbowId);
  if (chosen === "nonfoil" && printing?.tcgplayerRainbowId && !printing.tcgplayerId) {
    throw new ManualAddError("Only a Rainbow Foil listing was found for this printing.", "finish");
  }
  return {
    finish: chosen,
    ...(rainbow ? { rainbow } : {}),
    tcgplayerProductId: chosen === "etched" ? printing?.tcgplayerEtchedId
      : rainbow ? printing?.tcgplayerRainbowId : printing?.tcgplayerId,
    rarity: printing?.rarity,
  };
}
