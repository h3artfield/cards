import { jsonError, jsonOk, handleRouteError } from "@/lib/api-utils";
import { loadMagicNewsDigest } from "@/lib/magic-news/load";
import { dataStore } from "@/lib/storage/data-store";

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
    return jsonOk({ digest: await loadMagicNewsDigest() });
  } catch (err) {
    return handleRouteError(err);
  }
}
