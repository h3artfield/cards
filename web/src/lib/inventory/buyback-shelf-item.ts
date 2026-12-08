import type { InventoryItem } from "../types";
import type { ManualStockChannel } from "./manual-add";

/**
 * Turn the bare row a completed buyback already created into a shelf row:
 * QR key, price, finish, and where it can be bought. Purchase history stays.
 */
export function upgradeBuybackInventoryItem(
  existing: InventoryItem,
  built: InventoryItem,
  channel: ManualStockChannel,
): InventoryItem {
  const quantity = Math.max(1, Math.floor(built.quantity ?? 1) || 1);
  return {
    ...existing,
    source: existing.source === "tcgplayer_import" || existing.source === "shopify_import" ? existing.source : "manual",
    displayName: built.displayName,
    productName: built.productName ?? built.displayName,
    productLine: built.productLine ?? existing.productLine,
    category: built.category ?? existing.category,
    rarity: built.rarity ?? existing.rarity,
    tcgplayerProductId: built.tcgplayerProductId ?? existing.tcgplayerProductId,
    cardLinkKey: built.cardLinkKey ?? existing.cardLinkKey,
    setName: built.setName ?? existing.setName,
    cardNumber: built.cardNumber ?? existing.cardNumber,
    condition: built.condition ?? existing.condition,
    tcgplayerCondition: built.tcgplayerCondition,
    frontImageUrl: built.frontImageUrl || existing.frontImageUrl,
    quantity,
    quantityOnHand: quantity,
    quantityAvailable: quantity,
    listPrice: built.listPrice,
    marketPrice: built.marketPrice ?? existing.marketPrice,
    tcgMarketPrice: built.tcgMarketPrice ?? existing.tcgMarketPrice,
    ...(channel === "instore"
      ? { quantityInStore: quantity, quantityOnline: 0 }
      : { quantityInStore: undefined, quantityOnline: undefined }),
    status: existing.status === "sold" ? existing.status : "on_hand",
    orderId: existing.orderId,
    orderNumber: existing.orderNumber,
    cardId: existing.cardId,
    purchasePrice: existing.purchasePrice,
    purchaseType: existing.purchaseType,
    transactionId: existing.transactionId,
    acquiredAt: existing.acquiredAt,
    shopifyListing: existing.shopifyListing,
  };
}
