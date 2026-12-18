import { atlasOverview, atlasFocus } from "@/lib/semantic-visualization/atlas-data";
import { resolveStoreBySlug } from "@/lib/deck-builder/deck-builder-service";
import { getDeckResolutionCatalogRuntime } from "@/lib/deck-synthesis/professor-brew-catalog-runtime-v1";
import { combinedGoldenOracleText } from "../../../../../../../scripts/lib/load-golden-catalog-index";
import { isPlayableInCommanderFormat } from "@/lib/deck-builder/commander-format-legality-snapshot-v1";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!(await resolveStoreBySlug(slug))) return Response.json({ error: "Store not found" }, { status: 404 });
  try {
    const id = new URL(request.url).searchParams.get("focus");
    if (id && !/^[a-f0-9-]{36}$/i.test(id)) return Response.json({ error: "Invalid card" }, { status: 400 });
    const catalog = id ? await getDeckResolutionCatalogRuntime().catch(() => null) : null;
    const data = id
      ? await atlasFocus(id, (key) => {
          const card = catalog?.byOracleId.get(key);
          return card
            ? { text: combinedGoldenOracleText(card), legal: isPlayableInCommanderFormat(card) }
            : undefined;
        })
      : atlasOverview();
    return data
      ? Response.json(data, { headers: { "Cache-Control": "private, max-age=900" } })
      : Response.json({ error: "Card not mapped" }, { status: 404 });
  } catch {
    return Response.json({ error: "Card atlas unavailable" }, { status: 503 });
  }
}
