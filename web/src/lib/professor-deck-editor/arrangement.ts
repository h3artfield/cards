/** Deck-owned presentation. Its version is independent of the playable list's revision. */
const sorts = ["mana", "name", "type", "color", "artist"] as const;
const groups = ["Type", "Type and Tag", "Mana value", "All cards", "Subtype", "Artist"] as const;
export type DeckArrangement = {
  version: number;
  active: boolean;
  base: typeof sorts[number];
  group: typeof groups[number];
  piles: Record<string, string[]>;
  extraTypes: Record<string, string[]>;
  filed: Record<string, string>;
};

function record(raw: unknown): raw is Record<string, unknown> {
  return !!raw && typeof raw === "object" && !Array.isArray(raw);
}
function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 320 && !/[\u0000-\u001f]/.test(value);
}
function cardKey(value: unknown): value is string {
  return text(value) && !/^__.*__$/.test(value) && !Object.hasOwn(Object.prototype, value);
}
function pileKey(key: string) {
  if (key.length > 480) return false;
  try {
    const pair = JSON.parse(key);
    return Array.isArray(pair) && pair.length === 2 && groups.includes(pair[0]) && text(pair[1])
      && JSON.stringify(pair) === key;
  } catch { return false; }
}
function lists(raw: unknown, pile: boolean): raw is Record<string, string[]> {
  return record(raw) && Object.entries(raw).every(([key, list]) =>
    (pile ? pileKey(key) : cardKey(key)) && Array.isArray(list) &&
    list.length <= (pile ? 500 : 64) && list.every(pile ? cardKey : text) && new Set(list).size === list.length);
}

export function parseArrangement(raw: unknown): DeckArrangement | null {
  if (!record(raw) || typeof raw.version !== "number" || !Number.isSafeInteger(raw.version) || raw.version < 1 ||
      typeof raw.active !== "boolean" || !lists(raw.piles, true) || !lists(raw.extraTypes, false) ||
      !record(raw.filed) || !Object.entries(raw.filed).every(([key, label]) => cardKey(key) && text(label))) return null;
  const base = sorts.find(s => s === raw.base);
  const group = groups.find(g => g === raw.group);
  if (!base || !group) return null;
  const value = {version: raw.version, active: raw.active, base, group, piles: raw.piles,
    extraTypes: raw.extraTypes, filed: raw.filed as Record<string, string>};
  return new TextEncoder().encode(JSON.stringify(value)).length <= 65536 ? value : null;
}

// Removed cards can still be in older saved orders. Only keep references to this deck.
export function forDeck(layout: DeckArrangement, cards: readonly {cardKey: string}[]): DeckArrangement {
  const keys = new Set(cards.map(c => c.cardKey));
  const piles = Object.entries(layout.piles).map(([id, order]) =>
    [id, order.filter(key => keys.has(key))] as const).filter(([, order]) => order.length);
  return {
    ...layout,
    piles: Object.fromEntries(piles),
    extraTypes: Object.fromEntries(Object.entries(layout.extraTypes).filter(([key]) => keys.has(key))),
    filed: Object.fromEntries(Object.entries(layout.filed).filter(([key]) => keys.has(key))),
  };
}
