import { jsonError, jsonOk, handleRouteError } from "@/lib/api-utils";
import { writeMagicNewsRumors, writeShopCustomerStory } from "@/lib/magic-news/briefing";
import type { MagicNewsRumor, MagicNewsStory } from "@/lib/magic-news/types";
import { dataStore } from "@/lib/storage/data-store";

let cache: { at: number; story: MagicNewsStory | null; rumors: MagicNewsRumor[] | null } | null = null;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const cleaned = slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const store = await dataStore.getStoreBySlug(cleaned);
    if (!store) return jsonError("Store not found", 404);
    const fresh = cache && Date.now() - cache.at < (cache.story || cache.rumors?.length ? 60 * 60 * 1000 : 5 * 60 * 1000);
    if (fresh && cache) return jsonOk({ story: cache.story, rumors: cache.rumors });
    const [story, rumors] = await Promise.all([
      writeShopCustomerStory().catch(() => null),
      writeMagicNewsRumors().catch(() => null),
    ]);
    cache = { at: Date.now(), story, rumors };
    return jsonOk({ story, rumors });
  } catch (err) {
    return handleRouteError(err);
  }
}
