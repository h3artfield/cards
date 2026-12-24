/**
 * Server-only Professor brew card image resolution.
 *
 * Use local English paper defaults first. Older catalogCards rows do not
 * include language, so filtering those rows by language missed entire decks.
 * New cards can still use the catalog or Scryfall until the next bulk refresh.
 */
import { excludedCard, excludedPrint } from "../professor-deck-editor/repair-identities-server";
import { isDigitalScryfallPrinting } from "../deck-builder/scryfall-printing-search";
import { artistCredit } from "../deck-builder/artist-credit";
import { printingArtist } from "../deck-builder/printing-artists-server";
import { defaultPrinting } from "../deck-builder/default-printings-server";
import { COLLECTIONS } from "../firebase/collections";
import { getAdminFirestore } from "../firebase/admin";
import { scryfallFetch } from "../processing/scryfall-client";
import {
  pickScryfallCardImageUrl,
  scryfallNamedImageUrl,
  type ProfessorBrewDisplayedPrintingV1,
} from "./professor-brew-scryfall-images-v1";

export type { ProfessorBrewDisplayedPrintingV1 };

export const PROFESSOR_BREW_CARD_IMAGES_SERVER_V4_3_V1_VERSION =
  "professor-brew-card-images-server-v4-3-v1";

/** Card images never change for a name, so a process-lifetime cache is safe. */
const catalogFaceCache = new Map<string, ProfessorBrewDisplayedPrintingV1 | null>();

const CATALOG_FACE_FIELDS = [
  "digital", "games",
  "imageNormal",
  "artist",
  "set",
  "setCode",
  "collectorNumber",
  "language",
  "setName",
] as const;

function faceFromCatalogDoc(
  doc: FirebaseFirestore.QueryDocumentSnapshot,
): ProfessorBrewDisplayedPrintingV1 | null {
  const imageNormal = (doc.get("imageNormal") as string | undefined) || "";
  if (!imageNormal||excludedPrint({scryfallId:doc.id})||
      isDigitalScryfallPrinting({digital:doc.get("digital"),games:doc.get("games")}))return null;
  const setCode =
    (doc.get("set") as string | undefined) || (doc.get("setCode") as string | undefined) || "";
  const collectorRaw = doc.get("collectorNumber");
  const collectorNumber = collectorRaw == null ? "" : String(collectorRaw);
  return {
    imageNormal,
    scryfallId: doc.id,
    artist: (doc.get("artist") as string|undefined) || printingArtist(doc.id),
    setCode: setCode || undefined,
    collectorNumber: collectorNumber || undefined,
    language: (doc.get("language") as string | undefined) || "en",
    setName: (doc.get("setName") as string | undefined) || undefined,
  };
}

async function catalogFace(name: string): Promise<ProfessorBrewDisplayedPrintingV1 | null> {
  const local = defaultPrinting(name);
  if (local) return local;
  if (catalogFaceCache.has(name)) return catalogFaceCache.get(name) ?? null;
  const db = getAdminFirestore();
  if (!db) return null;
  const col = db.collection(COLLECTIONS.catalogCards);
  try {
    const firstFace = (docs: FirebaseFirestore.QueryDocumentSnapshot[]) =>
      docs.map(faceFromCatalogDoc).find((face) => face != null) ?? null;
    // English only. An unordered read was returning a Japanese printing
    // whenever that doc happened to come back first. A miss falls through to
    // an English Scryfall printing.
    let face = firstFace(
      (
        await col
          .where("name", "==", name)
          .where("language", "==", "en")
          .select(...CATALOG_FACE_FIELDS)
          .limit(3)
          .get()
      ).docs,
    );
    // A deck often names a double-faced card by its front face alone, while
    // the printing is stored under "Front // Back".
    if (!face && !name.includes("//")) {
      const prefix = `${name} // `;
      face = firstFace(
        (
          await col
            .where("name", ">=", prefix)
            .where("name", "<", `${prefix}\uf8ff`)
            .select(...CATALOG_FACE_FIELDS)
            .limit(8)
            .get()
        ).docs.filter((doc) => doc.get("language") === "en"),
      );
    }
    catalogFaceCache.set(name, face);
    return face;
  } catch {
    return null;
  }
}

function faceFromScryfallRaw(raw: Record<string, unknown>): ProfessorBrewDisplayedPrintingV1 | null {
  if (isDigitalScryfallPrinting(raw)) return null;
  const imageNormal = pickScryfallCardImageUrl(
    raw as Parameters<typeof pickScryfallCardImageUrl>[0],
  );
  if (!imageNormal) return null;
  const setCode = typeof raw.set === "string" ? raw.set : "";
  const collectorRaw = raw.collector_number;
  const collectorNumber = collectorRaw == null ? "" : String(collectorRaw);
  return {
    imageNormal,
    artist: artistCredit(raw),
    scryfallId: typeof raw.id === "string" ? raw.id : undefined,
    setCode: setCode || undefined,
    collectorNumber: collectorNumber || undefined,
    language: typeof raw.lang === "string" ? raw.lang : "en",
    setName: typeof raw.set_name === "string" ? raw.set_name : undefined,
  };
}

async function scryfallFace(trimmed: string,signal?:AbortSignal): Promise<ProfessorBrewDisplayedPrintingV1> {
  try {
    const query = `!"${trimmed.replace(/"/g, "")}" lang:en game:paper`;
    const quiet = { signal,background: true, attempts: 1 } as const;
    const exactRes = await scryfallFetch(
      `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(trimmed)}`,
      quiet,
    );
    if (exactRes.ok) {
      const face = faceFromScryfallRaw((await exactRes.json()) as Record<string, unknown>);
      if (face) return face;
    }
    const englishRes = await scryfallFetch(
      `https://api.scryfall.com/cards/search?q=${encodeURIComponent(query)}&unique=prints&order=released&dir=desc`,
      quiet,
    );
    if (englishRes.ok) {
      const body = (await englishRes.json()) as { data?: Record<string, unknown>[] };
      const face = body.data?.[0] ? faceFromScryfallRaw(body.data[0]) : null;
      if (face) return face;
    }
    const fuzzyRes = await scryfallFetch(
      `https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(trimmed)}`,
      quiet,
    );
    if (fuzzyRes.ok) {
      const face = faceFromScryfallRaw((await fuzzyRes.json()) as Record<string, unknown>);
      if (face) return face;
    }
  } catch {
    /* fall through to redirect URL */
  }
  return { imageNormal: scryfallNamedImageUrl(trimmed, true) };
}

export async function resolveProfessorBrewCardImageUrl(cardName: string): Promise<string> {
  const trimmed = cardName.trim();
  if (excludedCard({name:trimmed}))return "";
  if (!trimmed) return scryfallNamedImageUrl("Plains");
  return (await catalogFace(trimmed))?.imageNormal ?? (await scryfallFace(trimmed)).imageNormal;
}

/** The picture and the printing identity the deck is showing for each name. */
export async function resolveProfessorBrewCardFaces(
  cardNames: string[],signal?:AbortSignal,
): Promise<Record<string, ProfessorBrewDisplayedPrintingV1>> {
  const unique = [...new Set(cardNames.map((n) => n.trim()).filter(name=>name&&!excludedCard({name})))];
  const fromCatalog = await Promise.all(
    unique.map(async (name) => [name, await catalogFace(name)] as const),
  );
  const out: Record<string, ProfessorBrewDisplayedPrintingV1> = {};
  const misses: string[] = [];
  for (const [name, face] of fromCatalog) {
    if (face) out[name] = face;
    else misses.push(name);
  }
  // The few the catalog lacks go to Scryfall one at a time, inside its limit.
  for (const name of misses) out[name] = signal?.aborted?{imageNormal:scryfallNamedImageUrl(name,true)}:await scryfallFace(name,signal);
  return out;
}

export async function resolveProfessorBrewCardImageMap(
  cardNames: string[],signal?:AbortSignal,
): Promise<Record<string, string>> {
  const faces = await resolveProfessorBrewCardFaces(cardNames,signal);
  const out: Record<string, string> = {};
  for (const [name, face] of Object.entries(faces)) out[name] = face.imageNormal;
  return out;
}
