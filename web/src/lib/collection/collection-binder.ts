import { compareArtists, searchCredit } from "../deck-builder/artist-credit";
import { binderTypes, compareBinderType, matchesBinderType } from "./binder-card-type";
import type { CollectionCard, ConditionEstimate } from "../types";
import {
  parseCollectionGame,
  type CollectionGame,
} from "./collection-game";

export type ColorMatchMode = "exact" | "including" | "atmost";

function matchesColorMode(colors: string[], selected: string[], mode: ColorMatchMode): boolean {
  const id = colors.filter((color) => color !== "C");
  const wanted = selected.filter((color) => color !== "C");
  if (selected.length === 1 && selected[0] === "C") return id.length === 0;
  if (!wanted.length) return true;
  if (mode === "exact") return id.length === wanted.length && wanted.every((color) => id.includes(color));
  if (mode === "including") return wanted.every((color) => id.includes(color));
  return id.every((color) => wanted.includes(color));
}

function matchesCommanderIdentity(identity: string[], commanderColors: string[]): boolean {
  if (!commanderColors.length) return true;
  const allowed = new Set(commanderColors.filter((color) => color !== "C"));
  return identity.every((color) => allowed.has(color));
}

function matchesRulesText(oracleText: string | undefined, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = (oracleText ?? "").toLowerCase();
  return words.every((word) => haystack.includes(word));
}

function matchesTypeLineQuery(typeLine: string | undefined, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const line = (typeLine ?? "").toLowerCase();
  return tokens.every((token) => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z])${escaped}(?:[^a-z]|$)`).test(line);
  });
}

function manaSymbols(raw: string): string[] {
  const braced = [...raw.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]!.toUpperCase());
  if (braced.length) return braced;
  return [...raw.toUpperCase().replace(/\s+/g, "").matchAll(/\d+|[WUBRGCXPYS]/g)].map((match) => match[0]);
}

function matchesExactManaCost(manaCost: string | undefined, query: string): boolean {
  const wanted = manaSymbols(query);
  if (!wanted.length) return true;
  const have = manaSymbols(manaCost ?? "");
  return have.length === wanted.length && have.every((symbol, index) => symbol === wanted[index]);
}

function rarityMatchesAny(rarity: string | undefined, wanted: string[]): boolean {
  if (!wanted.length) return true;
  const hay = (rarity ?? "").trim().toLowerCase();
  if (!hay) return false;
  return wanted.some((raw) => hay === raw.trim().toLowerCase() || hay.includes(raw.trim().toLowerCase()));
}
import { importCandidatesFromCard } from "./collection-import-parse";

export type CollectionBinderMode = "import" | "view" | "sell";
export type CollectionBinderSort = "professor" | "artist" | "type" | "newest" | "name" | "set" | "quantity" | "color" | "cmc" | "rarity";
export type CollectionBinderFilter = "all" | "commanders" | "needs_printing" | "missing";

/** The shop's left-hand filters, applied to a customer's own cards. */
export type CollectionBrowseFilters = {
  colors?: string[];
  colorMode?: ColorMatchMode;
  commanderColors?: string[];
  typeLine?: string;
  setName?: string;
  artist?: string;
  rarityAny?: string[];
  conditionAny?: string[];
  finish?: "all" | "nonfoil" | "foil" | "etched";
  format?: string;
  manaCost?: string;
  cmc?: "all" | "0-2" | "3-4" | "5+";
  rulesText?: string;
  /** Card types from the type line, any of these. */
  typesAny?: string[];
  /** Deck-role chips matched against rules text, any of these. */
  rolesAny?: string[];
  /** Ability-structure chips matched against rules text, any of these. */
  abilitiesAny?: string[];
  /** Zone words in the rules text, any of these. */
  zonesAny?: string[];
  commanderOnly?: boolean;
  listPriceMin?: number;
  listPriceMax?: number;
};

/** Rules-text stand-ins for the shop's deck-role chips. */
const BINDER_ROLE_TEXT: Record<string, string[]> = {
  ramp: ["search your library for a land", "add {", "add one mana of any"],
  draw: ["draw a card", "draw two cards", "draw three cards"],
  removal: ["destroy target", "exile target"],
  counter: ["counter target"],
  tutor: ["search your library for"],
  "board-wipe": ["destroy all"],
  reanimation: [
    "return target creature card from your graveyard",
    "return creature card from your graveyard",
  ],
  "graveyard-hate": [
    "exile target player's graveyard",
    "exile all cards from all graveyards",
    "exile all graveyards",
  ],
};

const BINDER_ABILITY_TEXT: Record<string, string[]> = {
  triggered: ["when ", "whenever ", "at the beginning"],
  activated: ["{t}:", "{q}:", "activate only"],
  replacement: ["instead"],
  modal: ["choose one", "choose two"],
  loyalty: ["loyalty"],
  spell_effect: [],
};

const CONDITION_WORDS: Record<string, ConditionEstimate> = {
  "near mint": "NM",
  "lightly played": "LP",
  "moderately played": "MP",
  "heavily played": "HP",
  damaged: "DMG",
};

const RARITY_RANK: Record<string, number> = {
  mythic: 0,
  rare: 1,
  uncommon: 2,
  common: 3,
};

function matchesCmc(cmc: number | undefined, preset: CollectionBrowseFilters["cmc"]): boolean {
  if (!preset || preset === "all") return true;
  if (cmc == null || !Number.isFinite(cmc)) return false;
  if (preset === "0-2") return cmc <= 2;
  if (preset === "3-4") return cmc >= 3 && cmc <= 4;
  return cmc >= 5;
}

function matchesBrowse(card: CollectionCard, browse: CollectionBrowseFilters | undefined): boolean {
  if (!browse) return true;
  const colorsKnown = card.colors != null || card.colorIdentity != null;
  const colors = card.colors ?? card.colorIdentity ?? [];
  if (browse.colors?.length && (!colorsKnown || !matchesColorMode(colors, browse.colors, browse.colorMode ?? "exact"))) {
    return false;
  }
  if (
    browse.commanderColors?.length &&
    !matchesCommanderIdentity(card.colorIdentity ?? colors, browse.commanderColors)
  ) {
    return false;
  }
  if (!matchesTypeLineQuery(card.typeLine, browse.typeLine ?? "")) return false;
  if (browse.typesAny?.length && !matchesBinderType(collectionTypeInfo(card), browse.typesAny)) return false;
  if (browse.rolesAny?.length) {
    const text = (card.oracleText ?? "").toLowerCase();
    const hit = browse.rolesAny.some((role) =>
      (BINDER_ROLE_TEXT[role] ?? []).some((phrase) => text.includes(phrase)),
    );
    if (!hit) return false;
  }
  if (browse.abilitiesAny?.length) {
    const text = (card.oracleText ?? "").toLowerCase();
    const line = (card.typeLine ?? "").toLowerCase();
    const hit = browse.abilitiesAny.some((ability) => {
      if (ability === "spell_effect") return line.includes("instant") || line.includes("sorcery");
      if (ability === "static") {
        return Boolean(text) && !text.includes("when ") && !text.includes("whenever ") && !text.includes(":");
      }
      return (BINDER_ABILITY_TEXT[ability] ?? []).some((phrase) => text.includes(phrase));
    });
    if (!hit) return false;
  }
  if (browse.zonesAny?.length) {
    const text = (card.oracleText ?? "").toLowerCase();
    if (!browse.zonesAny.some((zone) => text.includes(zone.toLowerCase()))) return false;
  }
  if (browse.commanderOnly && !isCollectionCommander(card)) return false;
  if (!matchesRulesText(card.oracleText, browse.rulesText ?? "")) return false;
  if (!matchesExactManaCost(card.manaCost, browse.manaCost ?? "")) return false;
  if (!matchesCmc(card.cmc, browse.cmc)) return false;
  if (browse.artist?.trim() && !searchCredit(card.artist,browse.artist)) return false;
  const setName = browse.setName?.trim().toLowerCase();
  if (setName && !(card.setName ?? "").toLowerCase().includes(setName)) return false;
  if (!rarityMatchesAny(card.rarity, browse.rarityAny ?? [])) return false;
  if (browse.finish && browse.finish !== "all" && card.finish !== browse.finish) return false;
  if (browse.conditionAny?.length) {
    const wanted = new Set(
      browse.conditionAny.map((word) => CONDITION_WORDS[word.trim().toLowerCase()]).filter(Boolean),
    );
    if (!card.conditionEstimate || !wanted.has(card.conditionEstimate)) return false;
  }
  const format = browse.format?.trim().toLowerCase();
  if (format && card.legalities?.[format] !== "legal") return false;
  return true;
}

export function cardNeedsPrintingPick(card: CollectionCard): boolean {
  return (
    card.status === "owned" &&
    Boolean(card.needsReview) &&
    importCandidatesFromCard(card).length > 0
  );
}

export function isVerifiedBinderCard(card: CollectionCard): boolean {
  return card.status === "owned" && !cardNeedsPrintingPick(card);
}

export function cardMatchesCollectionGame(
  card: CollectionCard,
  game: CollectionGame,
): boolean {
  const category = card.category ?? "magic";
  if (game === "other") return category === "other" || category === "sports";
  return category === game;
}

export function isCollectionCommander(card: CollectionCard): boolean {
  if (card.needsReview) return false;
  if ((card.category ?? "magic") !== "magic") return false;
  if (card.canBeCommander === false) return false;
  if (card.canBeCommander === true) return true;
  const typeLine = (card.typeLine ?? "").toLowerCase();
  return (
    typeLine.includes("legendary creature") ||
    typeLine.includes("legendary vehicle") ||
    typeLine.includes("legendary spacecraft")
  );
}

export function collectionTypeInfo(card: CollectionCard) {
  return { typeLine: card.typeLine, canBeCommander: isCollectionCommander(card) };
}

export function defaultBinderMode(cards: CollectionCard[]): CollectionBinderMode {
  const inGame = cards.filter((card) => card.status === "owned");
  if (inGame.some(cardNeedsPrintingPick)) return "import";
  if (inGame.some(isVerifiedBinderCard)) return "view";
  return "import";
}

export function filterBinderCards(
  cards: CollectionCard[],
  args: {
    game: CollectionGame;
    query?: string;
    filter?: CollectionBinderFilter;
    sort?: CollectionBinderSort;
    browse?: CollectionBrowseFilters;
  },
): CollectionCard[] {
  const game = parseCollectionGame(args.game);
  const query = args.query?.trim().toLowerCase() ?? "";
  const filter = args.filter ?? "all";
  const sort = args.sort ?? "newest";

  const next = cards.filter((card) => {
    if (card.status !== "owned") return false;
    if (!cardMatchesCollectionGame(card, game)) return false;
    if (query && !card.displayName.toLowerCase().includes(query) && !searchCredit(card.artist,query)) return false;
    if (filter === "commanders" && !isCollectionCommander(card)) return false;
    if (filter === "needs_printing" && !cardNeedsPrintingPick(card)) return false;
    if (filter === "missing") return false;
    return matchesBrowse(card, args.browse);
  });

  if (sort === "professor") return next;
  if (sort === "type") {
    const types = new Map(next.map((card) => [card, binderTypes(collectionTypeInfo(card))[0]]));
    return next.sort((a, b) =>
      compareBinderType(types.get(a)!, types.get(b)!) || a.displayName.localeCompare(b.displayName)
    );
  }
  next.sort((a, b) => {
    if (sort === "artist") {
      return compareArtists(a.artist,b.artist) || a.displayName.localeCompare(b.displayName) ||
        (a.setName ?? "").localeCompare(b.setName ?? "") || a.id.localeCompare(b.id);
    }
    if (sort === "name") {
      return a.displayName.localeCompare(b.displayName) || b.createdAt.localeCompare(a.createdAt);
    }
    if (sort === "set") {
      return (a.setName ?? "").localeCompare(b.setName ?? "") || a.displayName.localeCompare(b.displayName);
    }
    if (sort === "quantity") {
      return (b.quantity ?? 1) - (a.quantity ?? 1) || a.displayName.localeCompare(b.displayName);
    }
    if (sort === "color") {
      return (a.colorIdentity ?? a.colors ?? []).join("").localeCompare((b.colorIdentity ?? b.colors ?? []).join("")) ||
        a.displayName.localeCompare(b.displayName);
    }
    if (sort === "cmc") {
      return (a.cmc ?? 99) - (b.cmc ?? 99) || a.displayName.localeCompare(b.displayName);
    }
    if (sort === "rarity") {
      const rank = (card: CollectionCard) => RARITY_RANK[(card.rarity ?? "").toLowerCase()] ?? 9;
      return rank(a) - rank(b) || a.displayName.localeCompare(b.displayName);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });

  return next;
}

export function pickDeckCommander(cards: CollectionCard[]): CollectionCard | null {
  return cards.find(isCollectionCommander) ?? null;
}

export function collectionDecklistText(
  cards: CollectionCard[],
  commanderId?: string,
): string {
  return cards
    .filter((card) => card.id !== commanderId)
    .map((card) => `${Math.max(1, Math.floor(card.quantity ?? 1) || 1)} ${card.displayName}`)
    .join("\n");
}
