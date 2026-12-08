import { saveProfessorSetupPrefill } from "../store-inventory/gathering-deck-build";

export function professorSetupPath(slug: string): string {
  return `/s/${encodeURIComponent(slug)}/inventory/professor`;
}

export function prefillProfessorCommander(slug: string, commanderName: string): void {
  saveProfessorSetupPrefill(slug, {
    commanderName,
    deckPreferences: "",
    cardNames: [],
  });
}

/** Opens the Professor on a commander, with a non-commander the deck has to include. */
export function prefillProfessorAroundCard(
  slug: string,
  commanderName: string,
  includeName?: string,
): void {
  const include = includeName?.trim();
  saveProfessorSetupPrefill(slug, {
    commanderName,
    deckPreferences: include
      ? `The deck must contain ${include}. Build the rest of the deck around that card.`
      : "",
    cardNames: include ? [include] : [],
    note: include ? `${include} has to be in this deck.` : undefined,
  });
}
