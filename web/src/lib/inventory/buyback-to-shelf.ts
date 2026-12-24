import { resolveClerkRunningOfferAmounts } from "../card-flow-v2/clerk-card-insights";
import { lookupScryfallPrintingById } from "../deck-builder/scryfall-printing-search";
import { cardDisplayName } from "../processing/card-display-name";
import { dataStore } from "../storage/data-store";
import type { BuybackOrder, ConditionEstimate, InventoryItem, ScannedCard } from "../types";
import { linkInventoryRowToPrinting } from "./link-printing";
import {
  buildManualInventoryItem,
  ManualAddError,
  manualConditionText,
  resolveManualPrinting,
  inventoryPrintingName,
  type ManualFinish,
  type ManualStockChannel,
} from "./manual-add";
import { quoteManualAddShelfPriceV1 } from "./manual-add-price";
import { fileInventoryOnShelf, putInventoryOnRegister } from "./put-on-register";
import { shelfPriceFromMarketV1 } from "./shelf-price";
import { decideNewInventoryMatch, finishEvidence, stockRowFromInventory } from "../collectible-variant/match-new-stock";
import { commitNewStockQuantity } from "./new-stock-commit";
import { resolveMagicPrinting } from "../collectible-variant/resolve";
import { chosenBuybackStockChannel } from "./commander-staples";
import { upgradeBuybackInventoryItem } from "./buyback-shelf-item";
import { invalidateStoreInventoryCache } from "../deck-builder/store-inventory-cache";

const GRADES = new Set<ConditionEstimate>(["NM", "LP", "MP", "HP", "DMG"]);

function cardCondition(card: ScannedCard): ConditionEstimate {
  const raw = card.conditionOverride?.condition ?? card.conditionEstimate;
  return raw && GRADES.has(raw) ? raw : "NM";
}

function cardFinish(card: ScannedCard): ManualFinish {
  return card.finish === "foil" || card.finish === "etched" ? card.finish : "nonfoil";
}

/** Resolver treatment ids. The card stores the staff label, such as "Surge Foil". */
function treatmentId(label: string | undefined): string | undefined {
  const text = (label ?? "").trim().toLowerCase();
  if (!text || text === "none") return undefined;
  const named = ["surge", "etched", "galaxy", "textured", "confetti", "ripple", "raised", "halo", "step", "rainbow"];
  return named.find((name) => text.includes(name));
}

function remember(inventory: InventoryItem[], item: InventoryItem) {
  const index = inventory.findIndex((row) => row.id === item.id);
  if (index >= 0) inventory[index] = item;
  else inventory.push(item);
}

function stampPurchase(item: InventoryItem, order: BuybackOrder, card: ScannedCard, bare: InventoryItem | null): InventoryItem {
  const amounts = resolveClerkRunningOfferAmounts(card);
  const offered = order.offerType === "trade" ? amounts.trade : amounts.cash;
  const paid = bare?.purchasePrice ?? (offered > 0 ? offered : undefined);
  return {
    ...item,
    orderId: bare?.orderId ?? order.id,
    orderNumber: bare?.orderNumber ?? order.orderNumber,
    cardId: bare?.cardId ?? card.id,
    purchaseType: bare?.purchaseType ?? order.offerType,
    purchasePrice: paid,
    transactionId: bare?.transactionId ?? item.transactionId,
    acquiredAt: bare?.acquiredAt ?? item.acquiredAt,
    productLine: item.productLine ?? (item.category === "pokemon" ? "Pokemon" : item.category === "magic" ? "Magic" : undefined),
  };
}

/**
 * Price, file, and send one purchased copy to the register.
 * A second click updates the row. It does not add the copy again.
 */
async function shelveOneCard(args: {
  storeId: string;
  order: BuybackOrder;
  card: ScannedCard;
  channel: ManualStockChannel;
  inventory: InventoryItem[];
  exportedBy: string;
}): Promise<{ item: InventoryItem; warning?: string }> {
  const { card, channel } = args;
  const finish = cardFinish(card);
  const condition = cardCondition(card);
  const scryfallId =
    card.catalogSource === "scryfall" || card.category === "magic" || !card.catalogSource
      ? card.catalogId?.trim()
      : undefined;
  const printing = scryfallId ? await lookupScryfallPrintingById(scryfallId) : null;
  const resolved = resolveManualPrinting(finish, printing);
  const amounts = resolveClerkRunningOfferAmounts(card);
  const namedTreatment = treatmentId(card.variantTreatment);

  let price = shelfPriceFromMarketV1(amounts.market) ?? 0;
  let marketPrice = amounts.market > 0 ? amounts.market : undefined;
  if (resolved.tcgplayerProductId && (!namedTreatment || resolved.rainbow)) {
    const quote = await quoteManualAddShelfPriceV1({
      tcgplayerProductId: resolved.tcgplayerProductId,
      conditionText: manualConditionText(condition, resolved.finish, resolved.rainbow ? undefined : card.variantTreatment),
    });
    if (quote) {
      price = quote.shelfPrice;
      marketPrice = quote.market;
    }
  }
  let variantWarning = "";
  let selectedMarketKind: string | undefined;
  if (printing) {
    try {
      const resolution = resolveMagicPrinting(
        {
          name: printing.name,
          setCode: printing.setCode,
          collectorNumber: printing.collectorNumber,
          scryfallId: printing.scryfallId,
          finishes: printing.finishes ?? [],
          promoTypes: printing.promoTypes,
          frameEffects: printing.frameEffects,
          tcgplayerId: printing.tcgplayerId,
          tcgplayerEtchedId: printing.tcgplayerEtchedId,
          prices: printing.prices,
        },
        { finish: resolved.finish === "etched" ? "foil" : resolved.finish, treatment: namedTreatment ?? (resolved.finish === "etched" ? "etched" : undefined) },
      );
      variantWarning = resolution.warnings.join(" ");
      selectedMarketKind = resolution.selected?.market.kind;
    } catch {
      variantWarning = "";
    }
  }
  if (card.offerValuation === "unavailable" || card.offerHold === "manual_price" || card.offerHold === "confirm_price") {
    throw new ManualAddError("This finish has no exact price. Enter a manual value before shelving it.", "price");
  }
  if (selectedMarketKind && selectedMarketKind !== "exact") {
    const staffMarket = card.variantManualMarket && amounts.market > 0 ? amounts.market : 0;
    if (!(staffMarket > 0)) {
      throw new ManualAddError("This finish has no exact price. Enter a manual value before shelving it.", "price");
    }
    price = shelfPriceFromMarketV1(staffMarket) ?? 0;
    marketPrice = staffMarket;
  }
  if (!(price > 0)) {
    throw new ManualAddError("No shelf price for this card", "price");
  }

  const bare =
    args.inventory.find(
      (row) =>
        row.cardId === card.id &&
        row.orderId === args.order.id &&
        row.status !== "withdrawn" &&
        row.status !== "sold",
    ) ?? null;
  const linked = card.inventoryItemId
    ? args.inventory.find((row) => row.id === card.inventoryItemId) ??
      (await dataStore.getInventoryItem(card.inventoryItemId))
    : null;

  const built = buildManualInventoryItem({
    storeId: args.storeId,
    displayName: inventoryPrintingName(cardDisplayName(card), resolved.rainbow),
    setName: card.setName,
    cardNumber: card.cardNumber,
    category: card.category,
    condition,
    finish: resolved.finish,
    treatment: resolved.rainbow ? undefined : card.variantTreatment,
    channel,
    tcgplayerProductId: resolved.tcgplayerProductId,
    rarity: resolved.rarity,
    quantity: 1,
    price,
    marketPrice,
    imageUrl: card.frontImageUrl,
    addedBy: args.exportedBy,
    id: bare?.id,
  });

  const already = Boolean(card.inventoryShelvedAt);
  if (already && linked && linked.cardId !== card.id) {
    return {
      item: linked,
      warning: `${cardDisplayName(card)} is already on the ${linked.displayName} listing.`,
    };
  }

  if (!already) {
    const pool = args.inventory.filter((row) => row.id !== built.id);
    const parsed = finishEvidence(built.cardLinkKey ?? "", `${built.displayName} ${built.tcgplayerCondition ?? ""}`);
    const decision = decideNewInventoryMatch({
      storeId: args.storeId,
      cardLinkKey: built.cardLinkKey ?? "",
      canonicalVariantId: built.canonicalVariantId,
      condition: built.condition,
      providerProductId: built.tcgplayerProductId,
      setCode: built.setName,
      collectorNumber: built.cardNumber,
      displayName: `${built.displayName} ${built.tcgplayerCondition ?? ""}`,
      finish: parsed.finish,
      treatment: parsed.treatment,
      rows: pool.map(stockRowFromInventory),
    });
    if (decision.action === "staff") {
      const held = pool.find((row) => row.id === decision.candidateIds[0]);
      if (!held) throw new ManualAddError(decision.reason, "cardLinkKey");
      return { item: held, warning: `${decision.reason} Quantity was not changed.` };
    }
    const target = decision.action === "increase" ? pool.find((row) => row.id === decision.inventoryId) ?? null : null;
    if (target) {
      const merged = await commitNewStockQuantity({
        storeId: args.storeId,
        cardLinkKey: built.cardLinkKey ?? "",
        mode: "increase",
        inventoryId: target.id,
        addedQuantity: built.quantity ?? 1,
      });
      remember(args.inventory, merged);
      if (bare && bare.id !== merged.id) {
        const withdrawn: InventoryItem = {
          ...bare,
          status: "withdrawn",
          quantity: 0,
          quantityOnHand: 0,
          quantityAvailable: 0,
        };
        await dataStore.saveInventoryItem(withdrawn);
        remember(args.inventory, withdrawn);
      }
      const filed = await fileInventoryOnShelf((await dataStore.getInventoryItem(merged.id)) ?? merged);
      remember(args.inventory, filed);
      const placed = await putInventoryOnRegister(args.storeId, filed, args.exportedBy);
      remember(args.inventory, placed.item);
      return { item: placed.item, warning: [placed.shopifyWarning, variantWarning].filter(Boolean).join(" ") || undefined };
    }
  }

  const exclusive = (linked && linked.cardId === card.id ? linked : null) ?? bare;
  const next = exclusive
    ? upgradeBuybackInventoryItem(exclusive, built, channel)
    : stampPurchase(built, args.order, card, null);
  await dataStore.saveInventoryItem(next);
  if (channel === "both") await dataStore.clearInventoryQuantitySplit(next.id);
  remember(args.inventory, channel === "both" ? { ...next, quantityInStore: undefined, quantityOnline: undefined } : next);

  if (scryfallId) {
    await linkInventoryRowToPrinting(args.storeId, next.id, scryfallId, "buyback-to-shelf");
  }
  const filed = await fileInventoryOnShelf((await dataStore.getInventoryItem(next.id)) ?? next);
  remember(args.inventory, filed);
  const placed = await putInventoryOnRegister(args.storeId, filed, args.exportedBy);
  remember(args.inventory, placed.item);
  return { item: placed.item, warning: [placed.shopifyWarning, variantWarning].filter(Boolean).join(" ") || undefined };
}

function purchasedCard(card: ScannedCard): boolean {
  if (card.buyDecision === "pass" || card.status === "do_not_buy") return false;
  return card.status === "approved" || card.buyDecision === "cash" || card.buyDecision === "trade";
}

export type BuybackShelfLine = {
  cardId: string;
  name: string;
  setName?: string;
  cardNumber?: string;
  channel: ManualStockChannel;
  shelfLocation?: string;
  inventoryItemId?: string;
  ok: boolean;
  warning?: string;
};

export async function shelveBuybackOrder(args: {
  storeId: string;
  order: BuybackOrder;
  cards: ScannedCard[];
  channels: Map<string, ManualStockChannel>;
  exportedBy: string;
}): Promise<{ shelved: number; warnings: string[]; lines: BuybackShelfLine[] }> {
  const purchased = args.cards.filter(purchasedCard);
  if (!purchased.length) {
    throw new Error("This order has no cards to add");
  }

  const inventory = await dataStore.getInventory(args.storeId);
  const warnings: string[] = [];
  const lines: BuybackShelfLine[] = [];
  let shelved = 0;
  const now = new Date().toISOString();

  for (const card of purchased) {
    const channel = chosenBuybackStockChannel(card, args.channels);
    const name = cardDisplayName(card);
    const base = {
      cardId: card.id,
      name,
      setName: card.setName,
      cardNumber: card.cardNumber,
      channel,
    };
    try {
      const result = await shelveOneCard({
        storeId: args.storeId,
        order: args.order,
        card,
        channel,
        inventory,
        exportedBy: args.exportedBy,
      });
      await dataStore.saveCard({
        ...card,
        stockChannel: channel,
        inventoryItemId: result.item.id,
        inventoryShelvedAt: card.inventoryShelvedAt ?? now,
      });
      shelved += 1;
      if (result.warning) warnings.push(`${name}: ${result.warning}`);
      lines.push({
        ...base,
        shelfLocation: result.item.shelfLocation,
        inventoryItemId: result.item.id,
        ok: true,
        warning: result.warning,
      });
    } catch (err) {
      const message = err instanceof ManualAddError || err instanceof Error ? err.message : "Could not add this card";
      warnings.push(`${name}: ${message}`);
      lines.push({ ...base, ok: false, warning: message });
      if (card.stockChannel !== channel) {
        await dataStore.saveCard({ ...card, stockChannel: channel });
      }
    }
  }

  if (shelved > 0) invalidateStoreInventoryCache(args.storeId);
  return { shelved, warnings, lines };
}
