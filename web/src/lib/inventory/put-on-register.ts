import { shelfLocationV1 } from "./shelf-location";
import { exportInventoryItemToShopify } from "../shopify/export-inventory-item";
import { resolveShopifyAccessTokenForStore } from "../shopify/resolve-access-token";
import { pushShopifyLevelsAfterImport } from "../shopify/sync-inventory-levels";
import { dataStore } from "../storage/data-store";
import type { InventoryItem } from "../types";

/** The same cabinet and binder rules the overnight run uses, so a new card's QR names its shelf. */
export async function fileInventoryOnShelf(item: InventoryItem): Promise<InventoryItem> {
  if (item.shelfLocation?.trim()) return item;
  const market = item.tcgMarketPrice ?? item.marketPrice ?? item.listPrice;
  const productLine =
    item.productLine?.trim() ||
    (item.category === "pokemon" ? "Pokemon" : item.category === "magic" ? "Magic" : "");
  const spot = shelfLocationV1({
    productLine,
    market,
    colors: item.catalogColors,
    colorIdentity: item.catalogColorIdentity,
    typeLine: item.catalogTypeLine,
  });
  if (!spot) return item;
  const next = { ...item, shelfLocation: spot };
  await dataStore.saveInventoryItem(next);
  return next;
}

/**
 * A card has to be a Shopify product before the register gun can scan its QR.
 * A card already on Shopify just gets its count brought up to date.
 * A Shopify failure leaves the row in inventory.
 */
export async function putInventoryOnRegister(
  storeId: string,
  item: InventoryItem,
  exportedBy: string,
): Promise<{ item: InventoryItem; shopifyWarning?: string }> {
  const current = (await dataStore.getInventoryItem(item.id)) ?? item;
  if (current.shopifyListing?.productId) {
    await pushShopifyLevelsAfterImport(storeId, [current]);
    return { item: (await dataStore.getInventoryItem(current.id)) ?? current };
  }

  const settings = await dataStore.getSettings(storeId);
  const integration = settings.shopifyIntegration;
  if (!integration?.enabled) {
    return {
      item: current,
      shopifyWarning: "Saved. Connect Shopify before the register can scan it.",
    };
  }

  try {
    const { accessToken, settings: withToken } =
      await resolveShopifyAccessTokenForStore(storeId, settings);
    const out = await exportInventoryItemToShopify({
      item: current,
      settings: withToken,
      integration: withToken.shopifyIntegration ?? integration,
      accessToken,
      exportedBy,
    });
    if (!out.item) {
      return {
        item: current,
        shopifyWarning: out.result.error ?? "Saved, but it was not sent to the register.",
      };
    }
    await dataStore.saveInventoryItem(out.item);
    return out.result.error
      ? { item: out.item, shopifyWarning: out.result.error }
      : { item: out.item };
  } catch (err) {
    return {
      item: current,
      shopifyWarning:
        err instanceof Error ? err.message : "Saved, but it was not sent to the register.",
    };
  }
}
