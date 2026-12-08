import type { MetadataRoute } from "next";
import { publicSinglesBaseUrl } from "@/lib/store-inventory/public-singles-url";

const PUBLIC_BASE = publicSinglesBaseUrl();
const LODGE_SLUG = "the-game-lodge";

/**
 * Lightweight build-time sitemap. Full in-stock card URLs are served from
 * `/api/store/{slug}/inventory/sitemap` so Next build does not load inventory.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${PUBLIC_BASE}/s/${LODGE_SLUG}/inventory`,
      changeFrequency: "hourly",
      priority: 0.9,
    },
    {
      url: `${PUBLIC_BASE}/api/store/${LODGE_SLUG}/inventory/sitemap`,
      changeFrequency: "daily",
      priority: 0.5,
    },
  ];
}
