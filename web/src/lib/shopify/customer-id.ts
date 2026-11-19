export const SHOPIFY_CUSTOMER_PREFIX = "gid://shopify/Customer/";

/** A Shopify customer's id, as the customer lists carry it, rather than an app account's. */
export function isShopifyCustomerId(id: unknown): id is string {
  return typeof id === "string" && id.startsWith(SHOPIFY_CUSTOMER_PREFIX) && /^\d+$/.test(id.slice(SHOPIFY_CUSTOMER_PREFIX.length));
}
