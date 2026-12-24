import { compareArtists, UNKNOWN_ARTIST, searchCredit } from "@/lib/deck-builder/artist-credit";
import { deckCommandersV1, deckCardKeyV1 } from "@/lib/professor-deck-editor/types-v1";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import type { DeckEditorDeck } from "./types";

const COLOR_ORDER = ["W", "U", "B", "R", "G"];
export type LibrarySort = "mana" | "name" | "type" | "color" | "artist";
export type GroupExtras = {
  tagsOf?: (card: Piece) => string[];
  extraTypes?: (card: Piece) => string[];
  tagOrder?: string[];
  artists?: ReadonlyMap<string,string>;
};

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
          printedColors: known?.printedColors ?? c.display?.printedColors,
          produces: known?.produces?.length ? known.produces : c.display?.producedMana ?? known?.produces,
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
export type Group = "Type" | "Mana value" | "Role" | "Artist" | "All cards" | "Type and Tag" | "Subtype";
export const copies = (cards: Piece[]) => cards.reduce((sum, c) => sum + c.quantity, 0);
const TYPE_WORDS = [
  ["Creature", "Creatures"],
  ["Artifact", "Artifacts"],
  ["Enchantment", "Enchantments"],
  ["Planeswalker", "Planeswalkers"],
  ["Instant", "Instants"],
  ["Sorcery", "Sorceries"],
  ["Battle", "Battles"],
] as const;
/** Every printed type on the card. An artifact creature belongs in both piles. */
export function cardTypes(c: Piece) {
  if (c.land) return ["Lands"];
  const front = (c.typeLine || "").split("//")[0].split("—")[0];
  const found = TYPE_WORDS.filter(([word]) => new RegExp("\\b" + word + "\\b", "i").test(front)).map(
    ([, label]) => label,
  );
  return found.length ? found : ["Other"];
}
export function cardType(c: Piece) {
  return cardTypes(c)[0];
}
/** Subtypes are the words after the dash: "Creature — Kor Spirit" → Kor, Spirit. */
export function cardSubtypes(c: Piece) {
  if (!c.typeLine) return [];
  const face = c.typeLine.split("//")[0];
  const dash = face.includes("—") ? "—" : face.includes(" - ") ? " - " : face.includes("-") ? "-" : null;
  if (!dash) return [];
  return face
    .slice(face.indexOf(dash) + dash.length)
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}
function uniqueLabels(labels: string[]) {
  return [...new Set(labels.filter(Boolean))];
}

export function groupLibrary(
  cards: Piece[],
  group: Group,
  alphabetical: boolean,
  search: string,
  roles: (c: Piece) => string[],
  filed?: (c: Piece) => string | undefined,
  sort?: LibrarySort,
  extras?: GroupExtras,
) {
  const orderBy: LibrarySort = sort ?? (alphabetical ? "name" : "mana");
  const buckets = new Map<string, Piece[]>(),
    q = search.trim().toLowerCase();
  const place = (label: string, card: Piece) => {
    if (!buckets.has(label)) buckets.set(label, []);
    const pile = buckets.get(label)!;
    if (!pile.some((row) => row.key === card.key)) pile.push(card);
  };
  for (const c of cards) {
    if (c.isCommander) continue;
    const jobs = roles(c);
    const tags = extras?.tagsOf?.(c) ?? [];
    if (
      q &&
      !searchCredit(extras?.artists?.get(c.name), q) &&
      ![c.name, c.typeLine, c.oracleText, c.manaCost, ...jobs, ...tags].some((t) => t?.toLowerCase().includes(q))
    )
      continue;
    if (group==="Artist") {
      place(extras?.artists?.get(c.name) || UNKNOWN_ARTIST, c);
      continue;
    }
    const extra = extras?.extraTypes?.(c) ?? [];
    const labels =
      group === "All cards"
        ? [group]
        : group === "Type"
          ? uniqueLabels([...cardTypes(c), ...extra])
          : group === "Type and Tag"
            ? uniqueLabels([...cardTypes(c), ...extra, ...tags])
            : group === "Subtype"
              ? uniqueLabels([...(cardSubtypes(c).length ? cardSubtypes(c) : cardTypes(c)), ...extra])
              : c.land
                ? ["Lands"]
                : group === "Role"
                  ? [filed?.(c) || jobs[0] || cardType(c)]
                  : [c.mv == null ? "Unknown" : "MV " + c.mv];
    for (const label of labels) place(label, c);
  }
  if (group === "Type and Tag") {
    for (const tag of extras?.tagOrder ?? []) if (!buckets.has(tag)) buckets.set(tag, []);
  }
  for (const rows of buckets.values())
    rows.sort((a, b) => {
      if (orderBy === "artist") {
        return compareArtists(extras?.artists?.get(a.name),extras?.artists?.get(b.name)) ||
          a.name.localeCompare(b.name);
      }
      if (orderBy === "name") return a.name.localeCompare(b.name);
      if (orderBy === "type") return a.typeLine.localeCompare(b.typeLine) || a.name.localeCompare(b.name);
      if (orderBy === "color") return colorKey(a).localeCompare(colorKey(b)) || a.name.localeCompare(b.name);
      return (a.mv ?? Infinity) - (b.mv ?? Infinity) || a.name.localeCompare(b.name);
    });
  const tagRank = new Map((extras?.tagOrder ?? []).map((label, i) => [label, i]));
  return [...buckets].sort(([a], [b]) => {
    if (group === "Artist") return compareArtists(a,b);
    if (group === "Type" || group === "Type and Tag") {
      const ai = order.indexOf(a),
        bi = order.indexOf(b);
      if (ai >= 0 || bi >= 0) return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
      if (group === "Type and Tag") {
        const at = tagRank.get(a),
          bt = tagRank.get(b);
        if (at != null || bt != null) return (at ?? 999) - (bt ?? 999);
      }
    }
    if (group === "Subtype") {
      const ai = order.indexOf(a),
        bi = order.indexOf(b);
      if (ai >= 0 && bi >= 0) return ai - bi;
      if (ai >= 0) return 1;
      if (bi >= 0) return -1;
    }
    return a === "Lands"
      ? 1
      : b === "Lands"
        ? -1
        : a.localeCompare(b, "en", { numeric: true });
  });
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
