import { deckCommandersV1, deckCardKeyV1 } from "@/lib/professor-deck-editor/types-v1";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import type { DeckEditorDeck } from "./types";

const COLOR_ORDER = ["W", "U", "B", "R", "G"];
export type LibrarySort = "mana" | "name" | "type" | "color";

/** Commanders first, then the mainboard. Bench and cut stay off this paste. */
export function fullDeckList(deck: DeckEditorDeck): string {
  const leaders = deckCommandersV1(deck).map((card) => "1 " + card.name);
  const main = deck.cards
    .filter((card) => card.board === "mainboard")
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((card) => card.copies + " " + card.name);
  return [...leaders, ...main].join("\n");
}

function colorKey(card: Piece) {
  const colors = (card.colorIdentity ?? []).filter((c) => COLOR_ORDER.includes(c));
  if (!colors.length) return "0";
  return colors
    .slice()
    .sort((a, b) => COLOR_ORDER.indexOf(a) - COLOR_ORDER.indexOf(b))
    .join("");
}

// The editor is authoritative, including optimistic edits. Analysis is optional enrichment.
export function livePieces(deck: DeckEditorDeck, evidence: Piece[] = []): Piece[] {
  const facts = new Map(evidence.map((c) => [c.key, c]));
  const leaders = deckCommandersV1(deck).map((c) => {
    const key = deckCardKeyV1(c);
    const known = facts.get(key) ?? evidence.find((p) => p.isCommander && p.name === c.name);
    return {
      typeLine: "",
      oracleText: "",
      mv: null,
      roles: [],
      land: false,
      ...known,
      key,
      name: c.name,
      oracleId: c.oracleId,
      isCommander: true,
      quantity: 1,
    };
  });
  return [
    ...leaders,
    ...deck.cards
      .filter((c) => c.board === "mainboard")
      .map((c) => {
        const known = facts.get(c.cardKey);
        const typeLine = c.display?.typeLine || known?.typeLine || "";
        return {
          oracleText: "",
          roles: [],
          ...known,
          name: c.name,
          oracleId: c.oracleId ?? "",
          key: c.cardKey,
          typeLine,
          manaCost: c.display?.manaCost ?? known?.manaCost,
          colorIdentity: c.display?.colorIdentity ?? known?.colorIdentity,
          mv: c.display?.manaValue ?? known?.mv ?? null,
          land: typeLine ? /\bland\b/i.test(typeLine.split("//")[0]) : c.isLand,
          quantity: c.copies,
          isCommander: false,
        };
      }),
  ];
}

const order = [
  "Creatures",
  "Artifacts",
  "Enchantments",
  "Planeswalkers",
  "Instants",
  "Sorceries",
  "Battles",
  "Other",
  "Lands",
];
export type Group = "Type" | "Mana value" | "Role" | "All cards";
export const copies = (cards: Piece[]) => cards.reduce((sum, c) => sum + c.quantity, 0);
export function cardType(c: Piece) {
  if (c.land) return "Lands";
  const front = c.typeLine.split("//")[0].split("—")[0];
  const type = ["Creature", "Artifact", "Enchantment", "Planeswalker", "Instant", "Sorcery", "Battle"].find(
    (t) => new RegExp("\\b" + t + "\\b", "i").test(front),
  );
  return type === "Sorcery" ? "Sorceries" : type ? type + "s" : "Other";
}

export function groupLibrary(
  cards: Piece[],
  group: Group,
  alphabetical: boolean,
  search: string,
  roles: (c: Piece) => string[],
  filed?: (c: Piece) => string | undefined,
  sort?: LibrarySort,
) {
  const orderBy: LibrarySort = sort ?? (alphabetical ? "name" : "mana");
  const buckets = new Map<string, Piece[]>(),
    q = search.trim().toLowerCase();
  for (const c of cards) {
    if (c.isCommander) continue;
    const jobs = roles(c);
    if (
      q &&
      ![c.name, c.typeLine, c.oracleText, c.manaCost, ...jobs].some((t) => t?.toLowerCase().includes(q))
    )
      continue;
    const label =
      group === "All cards"
        ? group
        : group === "Type"
          ? cardType(c)
          : c.land
            ? "Lands"
            : group === "Role"
              ? filed?.(c) || jobs[0] || cardType(c)
              : c.mv == null
                ? "Unknown"
                : "MV " + c.mv;
    if (!buckets.has(label)) buckets.set(label, []);
    buckets.get(label)!.push(c);
  }
  for (const rows of buckets.values())
    rows.sort((a, b) => {
      if (orderBy === "name") return a.name.localeCompare(b.name);
      if (orderBy === "type") return a.typeLine.localeCompare(b.typeLine) || a.name.localeCompare(b.name);
      if (orderBy === "color") return colorKey(a).localeCompare(colorKey(b)) || a.name.localeCompare(b.name);
      return (a.mv ?? Infinity) - (b.mv ?? Infinity) || a.name.localeCompare(b.name);
    });
  return [...buckets].sort(([a], [b]) =>
    group === "Type"
      ? order.indexOf(a) - order.indexOf(b)
      : a === "Lands"
        ? 1
        : b === "Lands"
          ? -1
          : a.localeCompare(b, "en", { numeric: true }),
  );
}

export function shuffleLibrary(cards: Piece[], random = Math.random) {
  const bag = cards.filter((c) => !c.isCommander).flatMap((c) => Array<Piece>(c.quantity).fill(c));
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

// Library rows carry copy counts. A hand already has one entry for each draw.
export function fanEntries(rows: Piece[], expand: boolean, hand: boolean) {
  return rows.flatMap((card, r) =>
    Array.from({ length: expand && !hand ? card.quantity : 1 }, (_, i) => ({
      card,
      index: r * 1000 + i,
      single: hand || expand,
    })),
  );
}
