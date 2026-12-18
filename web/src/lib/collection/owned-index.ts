import type { CollectionCard } from "../types";

/**
 * Lets the deck builder say "you already own this" instead of "buy this".
 * Printings differ between a binder scan and store stock, so a card matches
 * on oracle id or name as well as the exact Scryfall printing.
 */
export type OwnedPrinting = Pick<CollectionCard, "displayName" | "quantity" | "scryfallId" | "oracleId"> &
  Partial<
    Pick<
      CollectionCard,
      "frontImageUrl" | "setName" | "cardNumber" | "finish" | "conditionEstimate" | "detailsChosen"
    >
  >;

export type OwnedCardIndex = {
  printings?: Map<string, OwnedPrinting[]>;
  scryfallIds: Set<string>;
  oracleIds: Set<string>;
  names: Set<string>;
  qtyByOracleId: Map<string, number>;
  qtyByName: Map<string, number>;
  unresolvedByName?: Map<string, number>;
  oracleByName?: Map<string, string>;
  count: number;
};

export type OwnershipTag = "owned" | "shop" | "unavailable";

export type CopyOwnershipSplit = {
  owned: number;
  buyHere: number;
  needElsewhere: number;
};

export type OverlayTone = "owned" | "buy_here" | "need_elsewhere" | "mixed" | "none";

// Older printings spell cards like "Æther Vial"; NFKD leaves ligatures intact.
const LIGATURES: Array<[RegExp, string]> = [
  [/æ/g, "ae"],
  [/œ/g, "oe"],
  [/ø/g, "o"],
  [/ß/g, "ss"],
];

export function normalizeCardName(name: string | undefined): string {
  if (!name) return "";
  // Double-faced cards are stored under either face; match on the front.
  const front = name.split("//")[0] ?? name;
  let normalized = front
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  for (const [pattern, replacement] of LIGATURES) {
    normalized = normalized.replace(pattern, replacement);
  }
  return normalized.replace(/[^a-z0-9]+/g, " ").trim();
}

export function collectionCardQuantity(card: { quantity?: number }): number {
  const qty = Math.floor(card.quantity ?? 1);
  return Number.isFinite(qty) && qty > 0 ? qty : 1;
}

export function emptyOwnedCardIndex(): OwnedCardIndex {
  return {
    printings: new Map(),
    scryfallIds: new Set(),
    oracleIds: new Set(),
    names: new Set(),
    qtyByOracleId: new Map(),
    qtyByName: new Map(),
    unresolvedByName: new Map(),
    oracleByName: new Map(),
    count: 0,
  };
}

function bump(map: Map<string, number>, key: string, qty: number) {
  map.set(key, (map.get(key) ?? 0) + qty);
}

export function repeatedFace(name: string) {
  const parts = name?.split("//");
  if (parts?.length !== 2) return null;
  const [a, b] = parts.map((face) => face.trim());
  return a && a.toLowerCase() === b.toLowerCase() ? a : null;
}

export function playableCopy(c: Pick<CollectionCard, "status" | "displayName"> &
  Partial<Pick<CollectionCard, "setName" | "needsReview" | "typeLine" | "category" | "quantity">>) {
  return c.status === "owned" &&
    !c.needsReview &&
    (c.category ?? "magic") === "magic" &&
    Number.isSafeInteger(c.quantity ?? 1) && (c.quantity ?? 1) > 0 &&
    !repeatedFace(c.displayName) &&
    !/\bart series\b/i.test(c.setName ?? "") &&
    !/^(?:token|emblem|art series|memorabilia)\b/i.test(c.typeLine ?? "");
}

/** Only cards still in the binder count — anything traded in is gone. */
export function buildOwnedCardIndex(
  cards: Array<OwnedPrinting & Pick<CollectionCard, "status" | "needsReview">>,
): OwnedCardIndex {
  const index = emptyOwnedCardIndex();

  for (const card of cards) {
    if (!playableCopy(card)) continue;
    const qty = collectionCardQuantity(card);
    index.count += qty;
    if (card.scryfallId) index.scryfallIds.add(card.scryfallId);
    if (card.oracleId) {
      index.oracleIds.add(card.oracleId);
      bump(index.qtyByOracleId, card.oracleId, qty);
    }
    const name = normalizeCardName(card.displayName);
    const identity = card.oracleId ? "o:" + card.oracleId : "n:" + name;
    if (index.printings) {
      const printings = index.printings.get(identity) ?? [];
      printings.push(card);
      index.printings.set(identity, printings);
    }
    if (name) {
      index.names.add(name);
      bump(index.qtyByName, name, qty);
      if (card.oracleId) index.oracleByName?.set(name, card.oracleId);
      else if (index.unresolvedByName) bump(index.unresolvedByName, name, qty);
    }
  }

  return index;
}

export function ownedQuantityFor(
  card: { scryfallId?: string; oracleId?: string | null; name?: string },
  index: OwnedCardIndex,
): number {
  if (card.oracleId && index.qtyByOracleId.has(card.oracleId)) {
    return index.qtyByOracleId.get(card.oracleId)!;
  }
  const name = normalizeCardName(card.name);
  if (name && index.qtyByName.has(name)) return index.qtyByName.get(name)!;
  if (card.scryfallId && index.scryfallIds.has(card.scryfallId)) return 1;
  return 0;
}

type RosterIdentity = { name: string; oracleId?: string | null; copies?: number };
export type DeckOwnership = {
  printings?: OwnedPrinting[];
  owned: number;
  total: number;
  percent: number;
  missing: { name: string; copies: number }[];
};

/** Pool printings and repeated deck rows before allocating binder copies.
 * The roster already contains one copy of each commander. */
export function rosterOwnership<T extends RosterIdentity>(
  roster: readonly T[] | undefined,
  index: OwnedCardIndex,
) {
  const aliases = new Map<string, string>();
  for (const row of roster ?? []) {
    const name = normalizeCardName(row.name);
    if (name && row.oracleId) aliases.set(name, row.oracleId);
  }
  const rows = new Map<string, { row: T; wanted: number; names: Set<string>; id?: string }>();
  for (const row of roster ?? []) {
    const name = normalizeCardName(row.name),
      id = row.oracleId?.trim() || aliases.get(name) || index.oracleByName?.get(name);
    if (!id && !name) continue;
    const key = id ? "o:" + id : "n:" + name;
    const group = rows.get(key) ?? { row, wanted: 0, names: new Set<string>(), id };
    group.wanted +=
      row.copies == null ? 1 : Number.isFinite(row.copies) ? Math.max(0, Math.trunc(row.copies)) : 0;
    if (name) group.names.add(name);
    rows.set(key, group);
  }
  let owned = 0,
    total = 0;
  const missing: Array<T & { copies: number }> = [];
  const printings: OwnedPrinting[] = [];
  const assigned = new Set<string>();
  for (const { row, wanted, names, id } of rows.values()) {
    if (!wanted) continue;
    if (id) printings.push(...(index.printings?.get("o:" + id) ?? []));
    const byId = id ? (index.qtyByOracleId.get(id) ?? 0) : 0;
    let fallback = 0;
    for (const name of names) {
      if (assigned.has(name)) continue;
      assigned.add(name);
      printings.push(...(index.printings?.get("n:" + name) ?? []));
      fallback +=
        index.unresolvedByName?.get(name) ??
        (!index.unresolvedByName && !byId ? (index.qtyByName.get(name) ?? 0) : 0);
    }
    const covered = Math.min(wanted, byId + fallback);
    total += wanted;
    owned += covered;
    if (covered < wanted) missing.push({ ...row, copies: wanted - covered });
  }
  if (!total) return null;
  const percent = owned === total ? 100 : Math.min(99, Math.round((owned * 100) / total));
  return { owned, total, percent, missing, printings };
}
export function rosterCardInBinder(card: RosterIdentity, index: OwnedCardIndex): boolean {
  return ownedQuantityFor(card, index) > 0;
}
export function missingRosterCards<T extends RosterIdentity>(
  roster: readonly T[] | undefined,
  index: OwnedCardIndex,
) {
  return rosterOwnership(roster, index)?.missing ?? [];
}
export function deckOwnershipPercent(roster: readonly RosterIdentity[] | undefined, index: OwnedCardIndex) {
  return rosterOwnership(roster, index)?.percent ?? null;
}

export function isCardOwned(
  card: { scryfallId?: string; oracleId?: string; name?: string },
  index: OwnedCardIndex,
): boolean {
  return ownedQuantityFor(card, index) > 0;
}

/**
 * What the shopper should do about this card: nothing (already theirs), buy
 * it here, or source it elsewhere.
 */
export function cardOwnershipTag(
  card: { scryfallId?: string; oracleId?: string; name?: string; inStock?: boolean },
  index: OwnedCardIndex,
): OwnershipTag {
  if (isCardOwned(card, index)) return "owned";
  return card.inStock ? "shop" : "unavailable";
}

/**
 * Split a deck line across binder copies, then this shop's shelf.
 * Owned always wins: a binder Sol Ring covers the deck's Sol Ring.
 */
export function splitCopyOwnership(wanted: number, ownedQty: number, shopQty: number): CopyOwnershipSplit {
  const need = Number.isFinite(wanted) && wanted > 0 ? Math.floor(wanted) : 0;
  const owned = Math.min(need, Math.max(0, Math.floor(ownedQty) || 0));
  const remaining = need - owned;
  const buyHere = Math.min(remaining, Math.max(0, Math.floor(shopQty) || 0));
  return { owned, buyHere, needElsewhere: remaining - buyHere };
}

export function overlayTone(split: CopyOwnershipSplit): OverlayTone {
  const parts = [split.owned > 0, split.buyHere > 0, split.needElsewhere > 0].filter(Boolean).length;
  if (parts === 0) return "none";
  if (parts > 1) return "mixed";
  if (split.owned > 0) return "owned";
  if (split.buyHere > 0) return "buy_here";
  return "need_elsewhere";
}

export function tallyCopyOwnership(
  lines: Array<{ copies: number; split: CopyOwnershipSplit }>,
): CopyOwnershipSplit {
  return lines.reduce(
    (sum, line) => ({
      owned: sum.owned + line.split.owned,
      buyHere: sum.buyHere + line.split.buyHere,
      needElsewhere: sum.needElsewhere + line.split.needElsewhere,
    }),
    { owned: 0, buyHere: 0, needElsewhere: 0 },
  );
}
