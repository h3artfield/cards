import type { DeckRosterCardV1 } from "../professor-deck-editor/deck-list-v1";
import type { CollectionBrowseFilters } from "./collection-binder";
import { missingRosterCards, type OwnedCardIndex } from "./owned-index";

/** Color, type, and the other shop filters need catalog facts a missing card does not have. */
export function browseHidesDeckGaps(browse: CollectionBrowseFilters): boolean {
  return Boolean(
    browse.colors?.length ||
      browse.commanderColors?.length ||
      browse.typeLine?.trim() ||
      browse.rulesText?.trim() ||
      browse.setName?.trim() ||
      browse.rarityAny?.length ||
      browse.conditionAny?.length ||
      (browse.finish && browse.finish !== "all") ||
      browse.format?.trim() ||
      browse.manaCost?.trim() ||
      (browse.cmc && browse.cmc !== "all") ||
      browse.typesAny?.length ||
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
}): DeckRosterCardV1[] {
  const query = args.query.trim().toLowerCase();
  return missingRosterCards(args.roster, args.owned).filter(
    (card) => !query || card.name.toLowerCase().includes(query),
  );
}
