/**
 * Point the Shopify "Singles" menu links at our inventory page.
 * Run: npx tsx scripts/update-singles-nav-to-inventory.ts
 */
import { dataStore } from "../src/lib/storage/data-store";
import { shopifyGraphql } from "../src/lib/shopify/client";
import { resolveShopifyAccessTokenForStore } from "../src/lib/shopify/resolve-access-token";

const STORE_ID = process.env.STORE_ID?.trim() || "the-game-lodge";
const INVENTORY_URL =
  process.env.SINGLES_INVENTORY_URL?.trim() ||
  "https://kiosk.thegamelodge.store/s/the-game-lodge/inventory";
const OLD_HOST = "thegamelodge.tcgplayerpro.com";

type MenuItem = {
  id: string;
  title: string;
  url: string;
  type: string;
  resourceId?: string | null;
  items?: MenuItem[];
};

type MenuNode = {
  id: string;
  handle: string;
  title: string;
  items: MenuItem[];
};

function mapItems(
  items: MenuItem[],
): Array<{ title: string; type: string; url?: string; resourceId?: string; items?: ReturnType<typeof mapItems> }> {
  return items.map((item) => {
    const replace = (item.url || "").includes(OLD_HOST);
    if (replace) {
      console.log(`  · ${item.title}: ${item.url} → ${INVENTORY_URL}`);
      const nested = item.items?.length ? mapItems(item.items) : undefined;
      return {
        title: item.title,
        type: "HTTP",
        url: INVENTORY_URL,
        ...(nested ? { items: nested } : {}),
      };
    }
    const next: {
      title: string;
      type: string;
      url?: string;
      resourceId?: string;
      items?: ReturnType<typeof mapItems>;
    } = {
      title: item.title,
      type: item.type,
    };
    if (item.type === "HTTP") {
      next.url = item.url;
    } else if (item.resourceId) {
      next.resourceId = item.resourceId;
    } else if (item.url) {
      // Fallback: keep as HTTP if Shopify only gave a URL.
      next.type = "HTTP";
      next.url = item.url;
    }
    if (item.items?.length) next.items = mapItems(item.items);
    return next;
  });
}

function countTargets(items: MenuItem[]): number {
  let n = 0;
  for (const item of items) {
    if ((item.url || "").includes(OLD_HOST) || /singles/i.test(item.title)) {
      if ((item.url || "").includes(OLD_HOST)) n += 1;
    }
    if (item.items?.length) n += countTargets(item.items);
  }
  return n;
}

async function main() {
  const settings = await dataStore.getSettings(STORE_ID);
  const integration = settings.shopifyIntegration;
  if (!integration?.enabled || !integration.shopDomain) {
    throw new Error(`Shopify is not connected for ${STORE_ID}`);
  }
  const { accessToken, settings: withToken } = await resolveShopifyAccessTokenForStore(STORE_ID, settings);
  const shopDomain = withToken.shopifyIntegration?.shopDomain ?? integration.shopDomain;

  const listed = await shopifyGraphql<{
    menus: { nodes: MenuNode[] };
  }>(
    shopDomain,
    accessToken,
    `query Menus {
      menus(first: 20) {
        nodes {
          id handle title
          items {
            id title url type resourceId
            items { id title url type resourceId items { id title url type resourceId } }
          }
        }
      }
    }`,
  );

  console.log(`Shop ${shopDomain}. Inventory URL: ${INVENTORY_URL}`);
  let updated = 0;
  for (const menu of listed.menus.nodes) {
    const hits = countTargets(menu.items);
    console.log(`Menu ${menu.handle} (${menu.title}): ${hits} TCGplayer Singles link(s)`);
    if (!hits) continue;
    const items = mapItems(menu.items);
    const result = await shopifyGraphql<{
      menuUpdate: { menu: { id: string } | null; userErrors: Array<{ field?: string[]; message: string }> };
    }>(
      shopDomain,
      accessToken,
      `mutation UpdateMenu($id: ID!, $title: String!, $items: [MenuItemUpdateInput!]!) {
        menuUpdate(id: $id, title: $title, items: $items) {
          menu { id }
          userErrors { field message }
        }
      }`,
      { id: menu.id, title: menu.title, items },
    );
    const errors = result.menuUpdate.userErrors ?? [];
    if (errors.length) {
      console.error("menuUpdate errors:", errors);
      throw new Error(errors.map((e) => e.message).join("; "));
    }
    updated += 1;
    console.log(`Updated menu ${menu.handle}`);
  }
  if (!updated) {
    console.log("No menu items pointed at TCGplayer Pro. Nothing to change in Navigation.");
  } else {
    console.log(`Done. Updated ${updated} menu(s).`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
