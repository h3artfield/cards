import { NextRequest } from "next/server";
import { resolveStoreBySlug } from "@/lib/deck-builder/deck-builder-service";
import { inventoryEffectiveQuantity } from "@/lib/inventory/status";
import { cardLinkUrlV1 } from "@/lib/inventory/card-link-key";
import { dataStore } from "@/lib/storage/data-store";
import { publicSinglesBaseUrl } from "@/lib/store-inventory/public-singles-url";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PUBLIC_BASE = publicSinglesBaseUrl();

/** On-demand XML sitemap of in-stock card deep links for one store. */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const store = await resolveStoreBySlug(slug).catch(() => null);
  if (!store) {
    return new Response("Store not found", { status: 404 });
  }

  const items = await dataStore.getInventory(store.id).catch(() => []);
  const urls: string[] = [
    `${PUBLIC_BASE}/s/${encodeURIComponent(slug)}/inventory`,
  ];
  for (const item of items) {
    if (!item.cardLinkKey || inventoryEffectiveQuantity(item) <= 0) continue;
    urls.push(cardLinkUrlV1(PUBLIC_BASE, slug, item.cardLinkKey));
    if (urls.length >= 5000) break;
  }

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (loc) => `  <url>
    <loc>${escapeXml(loc)}</loc>
    <changefreq>daily</changefreq>
  </url>`,
  )
  .join("\n")}
</urlset>
`;

  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
