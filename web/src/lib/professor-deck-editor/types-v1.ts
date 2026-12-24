/**
 * The editable deck: what a customer owns after the Professor hands off.
 *
 * A sealed build is immutable by design — `ValidatedDeckV111` can only be made
 * by running a validator that rejects any card outside the pool retrieved for
 * that build. That contract proves the Professor built what it claimed, and it
 * must not be loosened to let a person add a card. So an edited deck is a
 * separate object with its own weaker contract (Commander legality), carrying
 * the sealed list as a baseline it can always be reverted to.
 *
 * Two things are deliberately *not* stored here:
 *
 * - Derived markers (in stock, owned, Game Changer, Professor role). They are
 *   computed at read time from inventory, the customer's collection, and the
 *   bracket rubric. Storing them would guarantee they go stale.
 * - Images and prices. Already refetched by the deck panel.
 */
export const PROFESSOR_DECK_EDITOR_TYPES_V1_VERSION = "professor-deck-editor-types-v1";

/**
 * No sideboard: it means nothing in Commander. Archidekt ships both a
 * Maybeboard and a Sideboard and their forum is full of people confused about
 * which is which.
 */
export type DeckBoardV1 = "mainboard" | "considering" | "cut";

export const DECK_BOARDS_V1: readonly DeckBoardV1[] = ["mainboard", "considering", "cut"];

/** Only the mainboard counts toward the 100 and legality. */
export function boardCountsTowardDeckV1(board: DeckBoardV1): boolean {
  return board === "mainboard";
}

export const DECK_BOARD_LABELS_V1: Record<DeckBoardV1, string> = {
  mainboard: "Deck",
  // What Moxfield calls a Maybeboard and Archidekt calls Considering. "Bench"
  // beats both as a drop target: it is one short word, and a bench is a place
  // you can picture setting a card down on while you decide.
  considering: "Bench",
  cut: "Cut",
};

/**
 * What the Professor decided about a card, preserved verbatim.
 *
 * This is expensive to produce and cannot be regenerated cheaply, so it must
 * survive a round trip out to another board and back. Archidekt preserves
 * categories across a maybeboard move for exactly this reason.
 */
export type ProfessorCardProvenanceV1 = {
  primaryArchitectRequirement: string;
  primaryRole: string;
  secondaryRoles: string[];
  packageMembership: string[];
  whyInThisDeck: string;
  structuralNecessity: "REQUIRED" | "FLEX";
};

export type DeckCardOriginV1 = "professor" | "user";

/** The printing the player wants to see, and to buy when the shop has that one. */
export type DeckCardPrintingV1 = {
  artist?: string;
  /** Player's review applies only to these tags on this exact printing. */
  fitArt?: { tags:string; level:"subject"|"detail"|"absent" };
  scryfallId: string;
  setCode: string;
  collectorNumber: string;
  language: string;
  imageNormal: string;
  setName?: string;
};

export type EditableDeckCardV1 = {
  /** Stable identity for edit operations. See `deckCardKeyV1`. */
  cardKey: string;
  /** Null only for cards whose identity could not be resolved — chiefly lands. */
  oracleId: string | null;
  name: string;
  /** Above 1 only for basic lands. Legality enforces singleton elsewhere. */
  copies: number;
  board: DeckBoardV1;
  isLand: boolean;
  isBasicLand: boolean;
  origin: DeckCardOriginV1;
  /** Absent for user additions, which have no Professor rationale. */
  professor: ProfessorCardProvenanceV1 | null;
  /** User marker ids. Derived markers are never stored. */
  markerIds: string[];
  /** Which marker groups this card when grouping by marker. */
  primaryMarkerId: string | null;
  /**
   * Absent means "use the default": the shop's copy when it is in stock,
   * otherwise an English paper printing.
   */
  printing?: DeckCardPrintingV1 | null;
};

/**
 * A user-defined marker.
 *
 * Follows Moxfield's split: a deck marker lives on one list, a global marker
 * follows the card into every deck the customer owns. Theirs is the model
 * people actually use — generic functions global, deck-specific notes local.
 */
export type DeckMarkerScopeV1 = "deck" | "global";

export type DeckMarkerV1 = {
  id: string;
  label: string;
  scope: DeckMarkerScopeV1;
};

/** One saved edit, with the operation that puts that change back. */
export type DeckChangeLogEntryV1 = {
  id: string;
  at: string;
  summary: string;
  actionLabel: string | null;
  undo: readonly unknown[];
};

export type EditableDeckCommanderV1 = {
  /** Keep the selected art when a favorite moves into the command zone. */
  printing?: DeckCardPrintingV1 | null;
  oracleId: string;
  name: string;
  colorIdentity: string[];
};

export type EditableDeckV1 = {
  /** Marks a Professor build that can open on the report tab. */
  reportVersion?: 2;
  arrangement?: import("./arrangement").DeckArrangement;
  /** Undefined predates synced themes. Null means the player explicitly reset it. */
  fitBrief?: import("./fit-brief").Brief | null;
  fitSuggestion?: import("./fit-brief").Brief;
  version: typeof PROFESSOR_DECK_EDITOR_TYPES_V1_VERSION;
  deckId: string;
  /** The sealed build this came from, or null for a deck started by hand. */
  buildId: string | null;
  customerId: string;
  storeId: string;
  storeSlug: string;
  deckName: string;
  /** The bracket the build was asked for, or null for a deck started by hand. */
  bracket: number | null;
  commander: EditableDeckCommanderV1;
  /**
   * The second commander of a pair (Partner, Friends forever, a Background,
   * a Doctor's companion). Kept out of `cards` like the commander, so the
   * library is 98 rather than 99 whenever this is set.
   */
  partner?: EditableDeckCommanderV1 | null;
  cards: EditableDeckCardV1[];
  /** Marker definitions available on this deck, including cached global ones. */
  markers: DeckMarkerV1[];
  /**
   * The Professor's list as shipped, so "restore the Professor's deck" is
   * always available no matter how far the edits have drifted.
   */
  baselineCards: EditableDeckCardV1[];
  /** False until the first accepted edit. Drives the "grade is stale" notice. */
  editedByUser: boolean;
  /** Incremented per accepted edit batch. Used for optimistic concurrency. */
  revision: number;
  /** Edits that have been saved, oldest first. The change log reads this. */
  changeLog?: DeckChangeLogEntryV1[];
  /**
   * The last bracket this deck actually measured, as opposed to the bracket a
   * build was asked for. Absent until someone checks, and stamped with the
   * revision it was taken at so a later edit can be shown to have outdated it
   * rather than silently invalidating it.
   */
  measuredBracket?: MeasuredBracketV1 | null;
  /** The latest Professor review of a hand-built or imported deck. */
  professorReview?: DeckProfessorReviewV1 | null;
  createdAt: string;
  updatedAt: string;
};

export type DeckProfessorReviewV1 = {
  /** The review job; its result holds the report and suggested swaps. */
  buildId: string;
  status: "running" | "complete" | "failed";
  /** The deck revision that was reviewed. A later edit makes the review stale. */
  atRevision: number;
  requestedAt: string;
  completedAt?: string;
  grade?: string | null;
  failureMessage?: string | null;
};

export type MeasuredBracketV1 = {
  verified?: boolean;
  bracket: number;
  /** The deck revision the measurement describes. */
  atRevision: number;
  measuredAt: string;
};

/** True when the deck has changed since its bracket was last measured. */
export function measuredBracketIsStaleV1(deck: EditableDeckV1): boolean {
  return deck.measuredBracket != null && deck.measuredBracket.atRevision !== deck.revision;
}

const BASIC_LAND_NAMES_V1 = new Set([
  "plains",
  "island",
  "swamp",
  "mountain",
  "forest",
  "wastes",
  "snow-covered plains",
  "snow-covered island",
  "snow-covered swamp",
  "snow-covered mountain",
  "snow-covered forest",
]);

export function normalizeDeckCardNameV1(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isBasicLandNameV1(name: string): boolean {
  return BASIC_LAND_NAMES_V1.has(normalizeDeckCardNameV1(name));
}

/**
 * Identity for edit operations.
 *
 * Oracle id is preferred, but the constructed deck stores lands as name and
 * copies with no id at all, so a name-based key is required as a fallback
 * rather than dropping every land out of the editor.
 */
export function deckCardKeyV1(args: { oracleId?: string | null; name: string }): string {
  const oracleId = args.oracleId?.trim();
  return oracleId ? `o:${oracleId}` : `n:${normalizeDeckCardNameV1(args.name)}`;
}

/** Slug for a user-typed marker label, so ids stay readable and stable. */
export function deckMarkerIdV1(label: string, scope: DeckMarkerScopeV1): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${scope === "global" ? "g" : "d"}:${slug}`;
}

/** Cards on a given board, in a stable display order. */
export function cardsOnBoardV1(deck: EditableDeckV1, board: DeckBoardV1): EditableDeckCardV1[] {
  return deck.cards
    .filter((card) => card.board === board)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Total physical cards on a board, counting copies. */
export function boardCardCountV1(deck: EditableDeckV1, board: DeckBoardV1): number {
  return deck.cards
    .filter((card) => card.board === board)
    .reduce((sum, card) => sum + card.copies, 0);
}

/**
 * The commander is stored outside `cards`, so the mainboard holds the 99 and
 * the deck total is that plus one.
 */
export function mainboardLibraryCountV1(deck: EditableDeckV1): number {
  return boardCardCountV1(deck, "mainboard");
}

/** Commander first, then the partner when there is one. */
export function deckCommandersV1(
  deck: Pick<EditableDeckV1, "commander" | "partner">,
): EditableDeckCommanderV1[] {
  return deck.partner ? [deck.commander, deck.partner] : [deck.commander];
}

/** A pair's colour identity is the union of both commanders'. */
export function deckColorIdentityV1(deck: Pick<EditableDeckV1, "commander" | "partner">): string[] {
  const colors = new Set<string>();
  for (const commander of deckCommandersV1(deck)) {
    for (const color of commander.colorIdentity ?? []) colors.add(color.toUpperCase());
  }
  return ["W", "U", "B", "R", "G"].filter((color) => colors.has(color));
}

/** "Ishai, Ojutai Dragonspeaker & Rograkh, Son of Rohgahh". */
export function deckCommanderLabelV1(deck: Pick<EditableDeckV1, "commander" | "partner">): string {
  return deckCommandersV1(deck)
    .map((commander) => commander.name)
    .join(" & ");
}

/** 99 with one commander, 98 with a pair: the deck is 100 either way. */
export function deckLibrarySizeV1(deck: Pick<EditableDeckV1, "partner">): number {
  return deck.partner ? 98 : 99;
}
