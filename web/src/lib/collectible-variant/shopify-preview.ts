import { cardLinkBaseUrlV1 } from "../inventory/card-link-base";
import { cardLinkUrlV1 } from "../inventory/card-link-key";
import {
  buildCatalogProductTitle,
  catalogExportQuantity,
  resolveCatalogExportPrice,
} from "../shopify/inventory-listing";
import type { InventoryItem, StoreSettings } from "../types";
import type { ShopifyIntegration } from "../shopify/types";

/**
 * The payload a new inventory row would send to Shopify. This does not call Shopify.
 * A row that already has a product id is a quantity update, not a second product.
 */
export function previewShopifyInventoryPayload(input: {
  item: InventoryItem;
  settings: Pick<StoreSettings, "storeSlug">;
  integration: Pick<ShopifyIntegration, "priceStrategy" | "markupPercent">;
}): {
  title: string;
  barcode?: string;
  quantity: number;
  price: number | null;
  existingProductId: string | null;
  existingVariantId: string | null;
  createsProduct: boolean;
} {
  const { item } = input;
  return {
    title: buildCatalogProductTitle(item),
    barcode: item.cardLinkKey
      ? cardLinkUrlV1(cardLinkBaseUrlV1(), input.settings.storeSlug, item.cardLinkKey)
      : undefined,
    quantity: catalogExportQuantity(item),
    price: resolveCatalogExportPrice(item, input.integration as ShopifyIntegration),
    existingProductId: item.shopifyListing?.productId ?? null,
    existingVariantId: item.shopifyListing?.variantId ?? null,
    createsProduct: !item.shopifyListing?.productId,
  };
}
