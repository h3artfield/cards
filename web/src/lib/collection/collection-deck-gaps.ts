import { binderTypes, matchesBinderType, compareBinderType } from "./binder-card-type";
import type { DeckRosterCardV1 } from "../professor-deck-editor/deck-list-v1";
import type { CollectionBrowseFilters } from "./collection-binder";
import { missingRosterCards, type OwnedCardIndex } from "./owned-index";

/** Missing rows include type labels but lack printing and price facts. */
export function browseHidesDeckGaps(browse: CollectionBrowseFilters): boolean {
  return Boolean(
    browse.colors?.length ||
    browse.commanderColors?.length ||
    browse.typeLine?.trim() ||
    browse.rulesText?.trim() ||
    browse.setName?.trim() ||
    browse.artist?.trim() ||
    browse.rarityAny?.length ||
    browse.conditionAny?.length ||
    (browse.finish && browse.finish !== "all") ||
    browse.format?.trim() ||
    browse.manaCost?.trim() ||
    (browse.cmc && browse.cmc !== "all") ||
    browse.rolesAny?.length ||
    browse.abilitiesAny?.length ||
    browse.zonesAny?.length ||
    browse.commanderOnly ||
    browse.listPriceMin != null ||
    browse.listPriceMax != null,
  );
}

/** Deck cards that are not in the binder, one row per card, in deck order. */
export function missingDeckCards(args: {
  roster: readonly DeckRosterCardV1[];
  owned: OwnedCardIndex;
  query: string;
  typesAny?: string[];
  sortByType?: boolean;
}): DeckRosterCardV1[] {
  const query = args.query.trim().toLowerCase();
  const rows = missingRosterCards(args.roster, args.owned).filter(
    (card) => (!query || card.name.toLowerCase().includes(query)) && matchesBinderType(card, args.typesAny),
  );
  return args.sortByType
    ? rows.sort(
        (a, b) => compareBinderType(binderTypes(a)[0], binderTypes(b)[0]) || a.name.localeCompare(b.name),
      )
    : rows;
}
