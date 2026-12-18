import { getAdminFirestore } from "../firebase/admin";
import { COLLECTIONS } from "../firebase/collections";
import { normalizeOracleName } from "../deck-builder/golden-catalog/normalize-name";
import type { GoldenCatalogOracleCard } from "./golden-catalog/schemas";

type Row = { name: string; oracleId: string | null };
type Card = GoldenCatalogOracleCard;

// Resolve only this list. Sealed land rows lack IDs. Firestore's "in" query
// accepts at most 30 names, and a normalized collision must not silently pick a card.
export async function resolveCatalogRows(rows: Row[]) {
  const db = getAdminFirestore();
  if (!db) return null;
  const collection = db.collection(COLLECTIONS.catalogOracleCards);
  const byId = new Map<string, Card>();
  const byName = new Map<string, Card[]>();
  function index(card: Card | undefined) {
    if (!card?.oracleId || !card.canonicalName || !card.typeLine || byId.has(card.oracleId)) return;
    byId.set(card.oracleId, card);
    const name = normalizeOracleName(card.canonicalName);
    byName.set(name, [...(byName.get(name) ?? []), card]);
  }
  const ids = [
    ...new Set(rows.map((r) => r.oracleId).filter((id): id is string => !!id && /^[\w-]+$/.test(id))),
  ];
  for (let i = 0; i < ids.length; i += 250) {
    const docs = await db.getAll(...ids.slice(i, i + 250).map((id) => collection.doc(id)));
    for (const doc of docs) index(doc.data() as Card | undefined);
  }
  const names = [
    ...new Set(
      rows.filter((r) => !r.oracleId || !byId.has(r.oracleId)).map((r) => normalizeOracleName(r.name)),
    ),
  ];
  for (let i = 0; i < names.length; i += 30) {
    const snap = await collection
      .where("normalizedName", "in", names.slice(i, i + 30))
      .limit(60)
      .get();
    for (const doc of snap.docs) index(doc.data() as Card);
  }
  return (r: Row) => {
    const byOracle = r.oracleId ? byId.get(r.oracleId) : null;
    if (byOracle) return byOracle;
    const matches = byName.get(normalizeOracleName(r.name));
    return matches?.length === 1 ? matches[0] : matches?.find((c) => c.canonicalName === r.name);
  };
}
