import { normalizeShopDomain } from "./mask-token";
import { dataStore } from "../storage/data-store";

/** Find store id by Shopify shop domain from webhook headers. */
export async function resolveStoreIdFromShopDomain(shopDomainHeader: string): Promise<string | null> {
  const normalized = normalizeShopDomain(shopDomainHeader.trim());
  if (!normalized) return null;

  const stores = await dataStore.listStores();
  const matches = stores.filter(
    (store) =>
      store.shopifyIntegration?.enabled &&
      store.shopifyIntegration.shopDomain &&
      normalizeShopDomain(store.shopifyIntegration.shopDomain) === normalized,
  );
  return matches.length === 1 ? matches[0].id : null;
}
