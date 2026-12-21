import { dataStore } from "../storage/data-store";
import type { InventoryItem } from "../types";
import { deleteShopifyProduct, ShopifyApiError } from "./client";
import { resolveShopifyAccessTokenForStore } from "./resolve-access-token";

/**
 * Delete the Shopify product for this row. A product that is already gone
 * counts as deleted. A row with no listing is left alone.
 */
export async function deleteInventoryShopifyProduct(storeId: string, item: InventoryItem): Promise<void> {
  const productId = item.shopifyListing?.productId?.trim();
  if (!productId) return;
  const settings = await dataStore.getSettings(storeId);
  const integration = settings.shopifyIntegration;
  if (!integration?.enabled || !integration.shopDomain) return;
  const { accessToken } = await resolveShopifyAccessTokenForStore(storeId, settings);
  if (!accessToken) return;
  try {
    await deleteShopifyProduct({
      shopDomain: integration.shopDomain,
      accessToken,
      productId,
    });
  } catch (err) {
    const message = err instanceof ShopifyApiError || err instanceof Error ? err.message : "";
    if (/not found|does not exist|could not find/i.test(message)) return;
    throw err;
  }
}
