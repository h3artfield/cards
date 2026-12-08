import assert from "node:assert/strict";
import { exportInventoryItemToShopify } from "../src/lib/shopify/export-inventory-item";
import { setShopifyInventoryQuantity } from "../src/lib/shopify/client";
import type { InventoryItem, StoreSettings } from "../src/lib/types";
import type { ShopifyIntegration } from "../src/lib/shopify/types";

const shop = "mock-shop.myshopify.com";
const calls: Array<{ url: string; query: string; variables: Record<string, unknown> }> = [];
const original = globalThis.fetch;

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const href = String(url);
  if (!href.includes(shop)) throw new Error(`Refusing a live call to ${href}`);
  const payload = JSON.parse(String(init?.body ?? "{}")) as { query: string; variables?: Record<string, unknown> };
  calls.push({ url: href, query: payload.query, variables: payload.variables ?? {} });
  if (payload.query.includes("productCreate")) {
    return json({
      data: {
        productCreate: {
          product: {
            id: "gid://shopify/Product/9",
            handle: "card",
            variants: { nodes: [{ id: "gid://shopify/ProductVariant/8", inventoryItem: { id: "gid://shopify/InventoryItem/7" } }] },
          },
          userErrors: [],
        },
      },
    });
  }
  if (payload.query.includes("productVariantsBulkUpdate")) {
    return json({
      data: {
        productVariantsBulkUpdate: {
          productVariants: [{ id: "gid://shopify/ProductVariant/8", inventoryItem: { id: "gid://shopify/InventoryItem/7" } }],
          userErrors: [],
        },
      },
    });
  }
  if (payload.query.includes("inventorySetQuantities")) {
    return json({ data: { inventorySetQuantities: { userErrors: [] } } });
  }
  if (payload.query.includes("publications")) {
    return json({ data: { publications: { nodes: [{ id: "gid://shopify/Publication/1", name: "Point of Sale" }] } } });
  }
  if (payload.query.includes("publishablePublish")) {
    return json({ data: { publishablePublish: { userErrors: [] } } });
  }
  return json({ data: {} });
}) as typeof fetch;

function item(partial: Partial<InventoryItem> & Pick<InventoryItem, "id" | "displayName">): InventoryItem {
  return {
    storeId: "the-game-lodge",
    category: "magic",
    source: "manual",
    quantity: 2,
    quantityOnHand: 2,
    listPrice: 4.5,
    status: "on_hand",
    acquiredAt: "2026-12-07T00:00:00.000Z",
    cardLinkKey: "111-nm",
    ...partial,
  } as InventoryItem;
}

const settings = { storeSlug: "the-game-lodge", storeName: "The Game Lodge" } as StoreSettings;
const integration = {
  enabled: true,
  shopDomain: shop,
  defaultLocationId: "gid://shopify/Location/1",
  defaultProductStatus: "ACTIVE",
  publishOnlineStore: false,
  publishShopChannel: false,
  priceStrategy: "manual",
} as ShopifyIntegration;

async function main() {
const ordinary = await exportInventoryItemToShopify({
  item: item({ id: "ordinary", displayName: "Counterspell", cardNumber: "81", setName: "Commander Masters", listPrice: 1.25 }),
  settings,
  integration,
  accessToken: "isolated-token",
});
assert.equal(ordinary.result.ok, true);
assert.equal(ordinary.result.productId, "gid://shopify/Product/9");
const create = calls.find((call) => call.query.includes("productCreate"));
assert.match(JSON.stringify(create?.variables), /Counterspell/);
const variantUpdate = calls.find((call) => call.query.includes("productVariantsBulkUpdate"));
assert.match(JSON.stringify(variantUpdate?.variables), /111-nm/);
assert.match(JSON.stringify(variantUpdate?.variables), /1\.25/);

calls.length = 0;
const surge = await exportInventoryItemToShopify({
  item: item({
    id: "surge",
    displayName: "Aerith, Last Ancient (Surge Foil)",
    cardLinkKey: "631118-nm-surge",
    cardNumber: "76",
    setName: "Final Fantasy Commander",
    listPrice: 12,
    canonicalVariantId: "surge-variant",
  }),
  settings,
  integration,
  accessToken: "isolated-token",
});
assert.equal(surge.result.ok, true);
assert.match(JSON.stringify(calls), /631118-nm-surge/);
assert.match(JSON.stringify(calls), /Surge Foil/);

calls.length = 0;
await setShopifyInventoryQuantity({
  shopDomain: shop,
  accessToken: "isolated-token",
  inventoryItemId: "gid://shopify/InventoryItem/7",
  locationId: "gid://shopify/Location/1",
  quantity: 4,
});
await setShopifyInventoryQuantity({
  shopDomain: shop,
  accessToken: "isolated-token",
  inventoryItemId: "gid://shopify/InventoryItem/7",
  locationId: "gid://shopify/Location/1",
  quantity: 4,
});
assert.equal(calls.length, 2);
assert.equal(calls.every((call) => call.query.includes("inventorySetQuantities")), true);
assert.equal(calls.some((call) => call.query.includes("productCreate")), false);

calls.length = 0;
const legacy = await exportInventoryItemToShopify({
  item: item({
    id: "legacy",
    displayName: "Flare of Malice",
    cardLinkKey: "552274-nm",
    listPrice: 5.55,
  }),
  settings,
  integration,
  accessToken: "isolated-token",
});
assert.equal(legacy.result.ok, true);
assert.equal(legacy.item?.canonicalVariantId, undefined);

globalThis.fetch = original;
console.log(JSON.stringify({ ok: true, shopifyHosts: [shop], liveCalls: 0 }));
}

main().catch((err) => {
  globalThis.fetch = original;
  console.error(err);
  process.exit(1);
});
