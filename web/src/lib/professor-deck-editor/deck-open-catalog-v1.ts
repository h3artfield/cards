/**
 * Card facts for opening one deck.
 *
 * Opening a list used to download every oracle card first. A cold local
 * Firestore misses that read, so the page sat on "Opening your deck" until
 * the timeout fired. The editor only needs the cards already in the list.
 */
import { COLLECTIONS } from "@/lib/firebase/collections";
import { requireFirestore } from "@/lib/firebase/admin";
import { normalizeOracleName } from "@/lib/deck-builder/golden-catalog/normalize-name";
import type { GoldenCatalogOracleCard } from "@/lib/deck-builder/golden-catalog/schemas";
import { registerCatalogNameAliases } from "@/lib/commander-strategy/resolve-catalog-card-by-name";
import {
  peekDeckResolutionCatalogRuntime,
} from "@/lib/deck-synthesis/professor-brew-catalog-runtime-v1";
import type { DeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import type { EditableDeckV1 } from "./types-v1";

export const PROFESSOR_DECK_OPEN_CATALOG_V1_VERSION = "professor-deck-open-catalog-v1";

const OPEN_LOOKUP_TIMEOUT_MS = 20_000;

export type DeckOpenCatalogKeysV1 = {
  oracleIds: string[];
  names: string[];
};

function addLookupName(names: Set<string>, name: string | null | undefined) {
  const trimmed = name?.trim();
  if (!trimmed) return;
  names.add(trimmed);
  const front = trimmed.split("//")[0]?.trim();
  if (front && front !== trimmed) names.add(front);
  // Doubled-face lists sometimes store "Delney // Delney". The catalog card is Delney.
  const faces = trimmed.split("//").map((face) => face.trim()).filter(Boolean);
  if (faces.length === 2 && faces[0] === faces[1]) names.add(faces[0]!);
}

export function deckOpenCatalogKeysV1(
  deck: EditableDeckV1,
  extraNames: readonly string[] = [],
): DeckOpenCatalogKeysV1 {
  const oracleIds = new Set<string>();
  const names = new Set<string>();
  const add = (name: string, oracleId?: string | null) => {
    const id = oracleId?.trim();
    if (id) oracleIds.add(id);
    addLookupName(names, name);
  };
  add(deck.commander.name, deck.commander.oracleId);
  if (deck.partner) add(deck.partner.name, deck.partner.oracleId);
  for (const card of deck.cards) add(card.name, card.oracleId);
  for (const name of extraNames) addLookupName(names, name);
  return { oracleIds: [...oracleIds], names: [...names] };
}

export function emptyDeckResolutionCatalogV1(): DeckResolutionCatalog {
  return indexDeckOpenCardsV1([]);
}

export function indexDeckOpenCardsV1(cards: readonly GoldenCatalogOracleCard[]): DeckResolutionCatalog {
  const byOracleId = new Map<string, GoldenCatalogOracleCard>();
  const byNormalizedName = new Map<string, GoldenCatalogOracleCard[]>();
  for (const card of cards) {
    if (!card.oracleId) continue;
    byOracleId.set(card.oracleId, card);
    registerCatalogNameAliases(card, byNormalizedName);
    const normalized = card.normalizedName?.trim() || normalizeOracleName(card.canonicalName);
    if (normalized) {
      const bucket = byNormalizedName.get(normalized) ?? [];
      if (!bucket.some((row) => row.oracleId === card.oracleId)) bucket.push(card);
      byNormalizedName.set(normalized, bucket);
    }
  }
  return {
    byOracleId,
    byNormalizedName,
    byOracleTextHash: new Map(),
    catalogVersion: PROFESSOR_DECK_OPEN_CATALOG_V1_VERSION,
    loadedAt: new Date().toISOString(),
    cardCount: byOracleId.size,
    paperByOracleId: new Map(),
    officialAliasByNormalizedName: new Map(),
    competitiveDeckOracleIds: new Set(),
    nonCompetitiveOracleReasons: new Map(),
    catalogUniverse: {
      rawCatalogIdentitiesLoaded: byOracleId.size,
      paperIdentitiesAvailable: 0,
      digitalOnlyIdentities: 0,
      nonCardIdentities: 0,
      paperPopulationHash: "",
    },
  };
}

async function withOpenLookupTimeout<T>(label: string, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), OPEN_LOOKUP_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function asOracleCard(data: unknown): GoldenCatalogOracleCard | null {
  if (!data || typeof data !== "object") return null;
  const card = data as GoldenCatalogOracleCard;
  if (!card.oracleId || !card.canonicalName) return null;
  return card;
}

async function readOracleCardsById(oracleIds: readonly string[]): Promise<GoldenCatalogOracleCard[]> {
  if (oracleIds.length === 0) return [];
  const db = requireFirestore();
  const found: GoldenCatalogOracleCard[] = [];
  const missing: string[] = [];
  for (let i = 0; i < oracleIds.length; i += 100) {
    const chunk = oracleIds.slice(i, i + 100);
    const snaps = await withOpenLookupTimeout(
      "deck oracle cards",
      db.getAll(...chunk.map((id) => db.collection(COLLECTIONS.catalogOracleCards).doc(id))),
    );
    for (let j = 0; j < snaps.length; j++) {
      const card = snaps[j]?.exists ? asOracleCard(snaps[j]!.data()) : null;
      if (card) found.push(card);
      else missing.push(chunk[j]!);
    }
  }
  for (const oracleId of missing) {
    const snap = await withOpenLookupTimeout(
      "deck oracle id query",
      db.collection(COLLECTIONS.catalogOracleCards).where("oracleId", "==", oracleId).limit(1).get(),
    );
    const card = snap.docs[0] ? asOracleCard(snap.docs[0].data()) : null;
    if (card) found.push(card);
  }
  return found;
}

async function readOracleCardsByName(names: readonly string[]): Promise<GoldenCatalogOracleCard[]> {
  if (names.length === 0) return [];
  const db = requireFirestore();
  const found: GoldenCatalogOracleCard[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < names.length; i += 8) {
    const chunk = names.slice(i, i + 8);
    const rows = await Promise.all(
      chunk.map(async (name) => {
        const byCanonical = await withOpenLookupTimeout(
          "deck card name",
          db.collection(COLLECTIONS.catalogOracleCards).where("canonicalName", "==", name).limit(3).get(),
        );
        if (!byCanonical.empty) return byCanonical.docs.map((doc) => asOracleCard(doc.data())).filter(Boolean);
        const normalized = normalizeOracleName(name);
        if (!normalized) return [];
        const byNormalized = await withOpenLookupTimeout(
          "deck card normalized name",
          db.collection(COLLECTIONS.catalogOracleCards).where("normalizedName", "==", normalized).limit(3).get(),
        );
        return byNormalized.docs.map((doc) => asOracleCard(doc.data())).filter(Boolean);
      }),
    );
    for (const card of rows.flat()) {
      if (!card || seen.has(card.oracleId)) continue;
      seen.add(card.oracleId);
      found.push(card);
    }
  }
  return found;
}

export async function loadDeckOpenCatalogV1(
  keys: DeckOpenCatalogKeysV1,
): Promise<DeckResolutionCatalog> {
  const byId = await readOracleCardsById(keys.oracleIds);
  const have = new Set(byId.map((card) => card.oracleId));
  const unresolvedNames = keys.names.filter((name) => {
    const normalized = normalizeOracleName(name);
    return !byId.some((card) => {
      if (normalizeOracleName(card.canonicalName) === normalized) return true;
      const front = card.canonicalName.split("//")[0]?.trim();
      return Boolean(front && normalizeOracleName(front) === normalized);
    });
  });
  const byName = await readOracleCardsByName(unresolvedNames);
  return indexDeckOpenCardsV1([...byId, ...byName.filter((card) => !have.has(card.oracleId))]);
}

/** Full catalog when it is already in memory; otherwise only this deck's cards. */
export async function catalogForDeckOpenV1(
  deck: EditableDeckV1,
  extraNames: readonly string[] = [],
): Promise<DeckResolutionCatalog> {
  const ready = peekDeckResolutionCatalogRuntime();
  if (ready) return ready;
  try {
    return await loadDeckOpenCatalogV1(deckOpenCatalogKeysV1(deck, extraNames));
  } catch (err) {
    console.warn("[deck-editor] deck card catalog unavailable:", err);
    return emptyDeckResolutionCatalogV1();
  }
}

export async function catalogForDeckOpenNamesV1(
  names: readonly string[],
  oracleIds: readonly string[] = [],
): Promise<DeckResolutionCatalog> {
  const ready = peekDeckResolutionCatalogRuntime();
  if (ready) return ready;
  const nameSet = new Set<string>();
  for (const name of names) addLookupName(nameSet, name);
  try {
    return await loadDeckOpenCatalogV1({
      oracleIds: [...new Set(oracleIds.map((id) => id.trim()).filter(Boolean))],
      names: [...nameSet],
    });
  } catch (err) {
    console.warn("[deck-editor] deck card catalog unavailable:", err);
    return emptyDeckResolutionCatalogV1();
  }
}
