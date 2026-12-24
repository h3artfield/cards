import { printingArtist } from "@/lib/deck-builder/printing-artists-server";
import { NextRequest } from "next/server";
import { jsonOk, handleRouteError } from "@/lib/api-utils";
import { resolveProfessorBrewCardFaces } from "@/lib/deck-synthesis/professor-brew-card-images-server-v4-3-v1";

export const maxDuration = 120;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    await params;
    const body = (await req.json()) as { cardNames?: string[]; printingIds?: string[] };
    if (Array.isArray(body.printingIds)) {
      // The index is public Scryfall metadata. Never send the deck or its IDs upstream.
      const artists: Record<string,string> = {};
      for (const id of new Set(body.printingIds.slice(0,200))) {
        if (typeof id !== "string" || id.length !== 36) continue;
        const credit = printingArtist(id);
        if (credit) artists[id] = credit;
      }
      return jsonOk({artists});
    }
    const cardNames = Array.isArray(body.cardNames)
      ? [...new Set(body.cardNames.map((name) => name.trim()).filter(Boolean))]
      : [];

    if (cardNames.length === 0) {
      return jsonOk({ imageUrls: {}, faces: {} });
    }

    const faces = await resolveProfessorBrewCardFaces(cardNames);
    const imageUrls: Record<string, string> = {};
    for (const [name, face] of Object.entries(faces)) imageUrls[name] = face.imageNormal;

    return jsonOk({ imageUrls, faces });
  } catch (err) {
    return handleRouteError(err);
  }
}
