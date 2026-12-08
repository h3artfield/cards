import type { GatheringCard } from "@/components/store-inventory/clerk-gathering";
import { isBasicLandNameV1 } from "@/lib/professor-deck-editor/types-v1";

export type GatheringDeckBuildPrefill = {
  commanderName?: string;
  deckPreferences: string;
  cardNames: string[];
  /** Lines the deck editor can import, one `qty name` per other cart card. */
  decklist?: string;
  /** Shown on the Professor's setup screen in place of the cart-pile sentence. */
  note?: string;
};

type NamedPile = { card: GatheringCard; qty: number };

function isLikelyCommander(card: GatheringCard): boolean {
  if (card.isCommander) return true;
  const typeLine = card.typeLine ?? "";
  return /legendary/i.test(typeLine) && /creature|planeswalker/i.test(typeLine);
}

function pileByName(cards: GatheringCard[]): NamedPile[] {
  const uniqueByName = new Map<string, NamedPile>();
  for (const card of cards) {
    const key = card.name.trim().toLowerCase();
    if (!key) continue;
    const qty = Math.max(1, Math.floor(card.qty) || 1);
    const existing = uniqueByName.get(key);
    if (existing) existing.qty += qty;
    else uniqueByName.set(key, { card, qty });
  }
  return [...uniqueByName.values()];
}

/**
 * Commanders the player has to choose between.
 *
 * One likely commander needs no question. Several do. A cart with no
 * legendary still needs a commander, so every card in it is a choice.
 */
export function gatheringCommanderPrompt(cards: GatheringCard[]): GatheringCard[] | null {
  const pile = pileByName(cards);
  const commanders = pile.filter((row) => isLikelyCommander(row.card)).map((row) => row.card);
  if (commanders.length > 1) return commanders;
  if (commanders.length === 0 && pile.length > 1) return pile.map((row) => row.card);
  return null;
}

export function buildGatheringDeckPrefill(
  cards: GatheringCard[],
  commanderName?: string,
): GatheringDeckBuildPrefill {
  const pile = pileByName(cards);
  const commanders = pile.filter((row) => isLikelyCommander(row.card));
  const requested = commanderName?.trim().toLowerCase();
  const commander =
    (requested
      ? pile.find((row) => row.card.name.trim().toLowerCase() === requested)
      : null) ??
    commanders[0] ??
    null;

  const others = pile.filter(
    (row) => !commander || row.card.name.trim().toLowerCase() !== commander.card.name.trim().toLowerCase(),
  );
  const requiredNames = others.map((row) => row.card.name.trim());

  const deckPreferences =
    requiredNames.length > 0
      ? `Deck must contain these cards: ${requiredNames.join(", ")}`
      : "";

  return {
    commanderName: commander?.card.name.trim() || undefined,
    deckPreferences,
    cardNames: pile.map((row) => row.card.name.trim()),
    decklist: others
      .map((row) => {
        const name = row.card.name.trim();
        const copies = isBasicLandNameV1(name) ? row.qty : 1;
        return `${copies} ${name}`;
      })
      .join("\n"),
  };
}

export const PROFESSOR_SETUP_PREFILL_STORAGE_KEY = (slug: string) =>
  `professor-setup-prefill-${slug}`;

export function saveProfessorSetupPrefill(
  slug: string,
  prefill: GatheringDeckBuildPrefill,
): void {
  sessionStorage.setItem(
    PROFESSOR_SETUP_PREFILL_STORAGE_KEY(slug),
    JSON.stringify(prefill),
  );
}

export function readProfessorSetupPrefill(slug: string): GatheringDeckBuildPrefill | null {
  const raw = sessionStorage.getItem(PROFESSOR_SETUP_PREFILL_STORAGE_KEY(slug));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GatheringDeckBuildPrefill;
  } catch {
    return null;
  }
}

export function clearProfessorSetupPrefill(slug: string): void {
  sessionStorage.removeItem(PROFESSOR_SETUP_PREFILL_STORAGE_KEY(slug));
}
