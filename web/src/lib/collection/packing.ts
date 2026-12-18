import type { CollectionCard } from "../types";
import type { CustomerDeckListEntryV1 as Deck } from "../professor-deck-editor/deck-list-v1";
import { normalizeCardName as normalize, collectionCardQuantity, repeatedFace, playableCopy } from "./owned-index";

export function packingIntent(question: string) {
  const q = normalize(question);
  if (
    /\b(spares?|extras?|left over|trade away|safe to (?:trade|sell)|can i (?:safely )?(?:trade|sell))\b/.test(q) &&
    /\b(decks?|reserve|keep|safe|sleeve|after)\b/.test(q)
  )
    return "spares";
  if (
    /\b(double booked|conflicts?|compete|overlap|at once|same time|simultaneously|together|shared|share|sleeve|build both|without moving cards)\b/.test(
      q,
    ) &&
    /\b(decks?|copies|cards?|sleeve)\b/.test(q)
  )
    return "shared";
  return null;
}
type Allocation = { name: string; owned: number; wanted: number; decks: Map<string, number> };

// Some imported lists reference an Art Series insert instead of the playable
// printing. Reserve the named spell, but never count a physical insert as one.
// Compare both complete faces here. The ownership normalizer strips face two.
export function packDecks(decks: Deck[], cards: CollectionCard[]) {
  const owned = cards.filter(playableCopy);
  const aliases = new Map<string, Set<string>>();
  function register(name: string, id?: string | null) {
    if (!id || !normalize(name)) return;
    const k = normalize(name);
    if (!aliases.has(k)) aliases.set(k, new Set());
    aliases.get(k)!.add(id);
  }
  for (const c of owned) register(c.displayName, c.oracleId);
  for (const deck of decks) {
    for (const r of deck.roster ?? []) if (!repeatedFace(r.name)) register(r.name, r.oracleId);
  }
  const unverified = new Set<string>();
  const roster = new Map<string, Allocation>();
  function group(name: string, id?: string | null) {
    const k = normalize(name),
      ids = aliases.get(k);
    if ((!k && !id) || (!id && ids && ids.size > 1)) {
      unverified.add(name || "Unknown card");
      return;
    }
    const identity = id || (ids?.size === 1 ? [...ids][0] : null);
    const key = identity ? "o:" + identity : "n:" + k;
    let a = roster.get(key);
    if (!a) {
      a = { name, owned: 0, wanted: 0, decks: new Map() };
      roster.set(key, a);
    }
    return a;
  }
  const incomplete: Deck[] = [];
  for (const deck of decks) {
    let total = 0;
    for (const r of deck.roster ?? []) {
      const n = r.copies ?? 1;
      if (!Number.isSafeInteger(n) || n < 1) {
        unverified.add(r.name);
        continue;
      }
      const face = repeatedFace(r.name);
      const row = face ? group(face) : group(r.name, r.oracleId);
      if (!row) continue;
      total += n;
      row.wanted += n;
      row.decks.set(deck.key, (row.decks.get(deck.key) ?? 0) + n);
    }
    if (total !== 100) incomplete.push(deck);
  }
  for (const c of owned) {
    if (!c.displayName?.trim() || !Number.isSafeInteger(c.quantity ?? 1) || (c.quantity ?? 1) < 1) continue;
    const row = group(c.displayName, c.oracleId);
    if (row) row.owned += collectionCardQuantity(c);
  }
  const rows = [...roster.values()].map((r) => ({
    ...r,
    gap: Math.max(0, r.wanted - r.owned),
    extra: Math.max(0, r.owned - r.wanted),
  }));
  const gaps = rows.filter((r) => r.gap > 0).sort((a, b) => b.gap - a.gap || a.name.localeCompare(b.name));
  // A stale Oracle ID can make one title appear both missing and safe to
  // trade. Preserve distinct identities but withhold extras until resolved.
  const shortNames = new Set(gaps.map((r) => normalize(r.name)));
  for (const r of rows) {
    if (r.extra && shortNames.has(normalize(r.name))) unverified.add(r.name);
  }
  const complete = !!decks.length && !incomplete.length && !unverified.size;
  const shared = gaps.filter((r) => r.decks.size > 1 && r.owned > 0);
  const missing = gaps.reduce((n, r) => n + r.gap, 0);
  const extras = complete
    ? rows
        .filter((r) => r.extra > 0)
        .sort(
          (a, b) =>
            Number(!!b.wanted) - Number(!!a.wanted) || b.extra - a.extra || a.name.localeCompare(b.name),
        )
    : [];
  return { complete, incomplete, ambiguous: unverified.size, gaps, missing, shared, extras };
}
