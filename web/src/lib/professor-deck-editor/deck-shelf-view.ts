import type { CustomerDeckListEntryV1 as Deck } from "./deck-list-v1";
import type { DeckOwnership } from "../collection/owned-index";

export type ShelfSort = "manual" | "bracket" | "structure" | "fit" | "owned";
export type ShelfView = {
  query: string;
  colors: string[];
  exact: boolean;
  sort: ShelfSort;
  ascending: boolean;
};
export const defaultShelfView: ShelfView = {
  query: "",
  colors: [],
  exact: false,
  sort: "manual",
  ascending: false,
};

export function matchesShelfText(deck: Deck, query: string) {
  const text = query.trim().toLowerCase();
  return !text || [deck.deckName, deck.commanderName].some((name) => name.toLowerCase().includes(text));
}

export function matchesShelfColors(identity: readonly string[] | undefined, view: ShelfView) {
  if (!view.colors.length) return true;
  if (!identity) return false;
  const actual = new Set(identity.map((code) => code.toUpperCase()));
  if (view.colors.includes("C")) return !actual.size || (actual.size === 1 && actual.has("C"));
  return (!view.exact || actual.size === view.colors.length) && view.colors.every((code) => actual.has(code));
}

export function toggleShelfColor(selected: string[], code: string) {
  if (selected.includes(code)) return selected.filter((color) => color !== code);
  return code === "C" ? ["C"] : [...selected.filter((color) => color !== "C"), code];
}

export function sortShelfDecks(
  decks: readonly Deck[],
  view: ShelfView,
  ownership: ReadonlyMap<string, DeckOwnership | null>,
) {
  function value(deck: Deck) {
    switch (view.sort) {
      case "bracket":
        return deck.registrationBracketStale || deck.measuredBracketStale
          ? null
          : (deck.checkedBracket ?? deck.registrationBracket ?? deck.measuredBracket);
      case "fit":
        return deck.fit?.score;
      case "structure":
        return deck.structureScore;
      case "owned":
        return ownership.get(deck.key)?.percent;
    }
  }
  if (view.sort === "manual") return decks;
  // Stable ties retain the owner's custom ordering. Unknowns always come last.
  return [...decks].sort((a, b) => {
    const x = value(a),
      y = value(b);
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return view.ascending ? x - y : y - x;
  });
}
