import {
  gameChangerFloor as gcFloor,
  isFastMana,
  knownComboPairs,
  multipleTurnRisk,
} from "@/lib/bracket-policy/december-2026";
import { COMMANDER_BRACKET_META_V1 } from "@/lib/bracket-policy/commander-bracket-snapshot-v1";
import {
  detectAnyTutors,
  detectExtraTurnCards,
  detectGameChangers,
  detectMassLandDenial,
  detectUnrestrictedTutors,
  EMPTY_COMBO_SUMMARY,
} from "./detectors";
import { maxSpellbookFloorV1 } from "./spellbook-tag-floor";
import {
  COMMANDER_BRACKET_RUBRIC_V1_VERSION,
  type BracketRubricCard,
  type BracketRubricComboSet,
  type BracketRubricComboSummary,
  type BracketRubricEvidence,
  type BracketRubricSignal,
  type CommanderBracket,
  type CommanderBracketRubricResult,
  type SpellbookBracketTagV1,
} from "./types";

export const BASE_BRACKET: CommanderBracket = 2;
export const MAX_INFERABLE_BRACKET: CommanderBracket = 5;
/** Kept for display / ceiling helpers. Tutors do not raise a floor. */
export const TUTOR_DENSITY_THRESHOLD = 3;
export const EXTRA_TURN_CHAIN_THRESHOLD = 2;
export const UPGRADED_GAME_CHANGER_MAX = 3;

function toEvidence(cards: BracketRubricCard[]): BracketRubricEvidence[] {
  return cards
    .map((card) => ({ oracleId: card.oracleId, name: card.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function scoredComboSets(combos: BracketRubricComboSummary): BracketRubricComboSet[] {
  return (combos.comboSets ?? []).filter((set) => !set.requiresUnsatisfiedTemplate);
}

function comboEvidence(
  sets: BracketRubricComboSet[],
  predicate: (set: BracketRubricComboSet) => boolean,
): BracketRubricEvidence[] {
  const byOracleId = new Map<string, BracketRubricEvidence>();
  for (const set of sets) {
    if (!predicate(set)) continue;
    for (const piece of set.cards) byOracleId.set(piece.oracleId, piece);
  }
  return [...byOracleId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function highestFloor(signals: BracketRubricSignal[]): CommanderBracket {
  let floor: CommanderBracket = BASE_BRACKET;
  for (const signal of signals) {
    if (signal.bracketFloor !== null && signal.bracketFloor > floor) {
      floor = signal.bracketFloor;
    }
  }
  return floor > MAX_INFERABLE_BRACKET ? MAX_INFERABLE_BRACKET : floor;
}

function nextBracketTriggers(bracket: CommanderBracket, gameChangerCount: number): string[] {
  if (bracket === 5) return [];
  const triggers = [
    "Mass land denial, seven Game Changers or four Permanent Fast Mana cards point to Unlimited.",
  ];
  if (bracket < 4)
    triggers.unshift(
      "High-Power starts at four Game Changers, one Permanent Fast Mana card, an intentional two-card loop, lock or win, or more than one planned extra turn.",
    );
  if (!gameChangerCount && bracket < 3)
    triggers.unshift("The first non-fast-mana Game Changer points to Clash.");
  return triggers;
}

export function isExhibitionEligibleV1(args: {
  gameChangerCount: number;
  massLandDenialCount: number;
  extraTurnCount: number;
  comboTags: Array<SpellbookBracketTagV1 | null | undefined>;
}): boolean {
  if (args.gameChangerCount > 0) return false;
  if (args.massLandDenialCount > 0) return false;
  if (args.extraTurnCount > 1) return false;
  const comboFloor = maxSpellbookFloorV1(args.comboTags);
  return comboFloor == null || comboFloor <= 2;
}

export function classifyCommanderBracketV1(input: {
  cards: BracketRubricCard[];
  gameChangerOracleIds: ReadonlySet<string>;
  combos?: BracketRubricComboSummary | null;
  /** Player-declared target. Only 1 can override the measured floor. */
  declared?: CommanderBracket | null;
}): CommanderBracketRubricResult {
  const combosSupplied = input.combos != null;
  const combos = input.combos ?? EMPTY_COMBO_SUMMARY;
  const liveSets = scoredComboSets(combos);
  const byName = new Map(input.cards.map((c) => [c.name, c]));
  for (const pair of knownComboPairs([...byName.keys()])) {
    const cards = pair.map((name) => byName.get(name)!);
    if (
      !liveSets.some(
        (s) =>
          s.cardCount === 2 && cards.every((c) => s.cards.some((piece) => piece.oracleId === c.oracleId)),
      )
    ) {
      liveSets.push({ cardCount: 2, cards: toEvidence(cards), winsOnResolution: false });
    }
  }
  const comboTags = liveSets.filter((s) => s.cardCount > 2).map((set) => set.bracketTag);

  const gameChangers = detectGameChangers(input.cards, input.gameChangerOracleIds);
  const gameChangerCount = gameChangers.reduce((n, c) => n + c.quantity, 0);
  const fastCount = gameChangers.reduce((n, c) => n + (isFastMana(c.name) ? c.quantity : 0), 0);
  const gameChangerFloor = gcFloor(gameChangerCount, fastCount);

  const massLandDenial = detectMassLandDenial(input.cards);
  const extraTurnCards = detectExtraTurnCards(input.cards);

  const unrestrictedTutors = detectUnrestrictedTutors(input.cards);
  const anyTutors = detectAnyTutors(input.cards);

  const chainedExtraTurns =
    multipleTurnRisk(extraTurnCards.map((c) => c.name)) ||
    extraTurnCards.some(
      (c) => c.quantity > 1 || /takes? (?:two|three|[2-9]) extra turns/i.test(c.oracleText),
    );
  const extraTurnFloor: CommanderBracket | null = chainedExtraTurns ? 4 : null;

  const twoCardSets = liveSets.filter((set) => set.cardCount === 2);
  const twoCardCount = Math.max(twoCardSets.length, combos.comboSets ? 0 : combos.twoCardCombos);
  const twoCardFloor = twoCardCount ? 4 : null;
  const anyComboFloor = maxSpellbookFloorV1(comboTags);

  const signals: BracketRubricSignal[] = [
    {
      id: "game_changers",
      label: "Game Changers",
      count: gameChangerCount,
      bracketFloor: gameChangerFloor,
      evidence: toEvidence(gameChangers),
      detail:
        gameChangerCount === 0
          ? "No cards from the Game Changers list."
          : `${gameChangerCount} Game Changer${gameChangerCount === 1 ? "" : "s"}. ${fastCount} Permanent Fast Mana. Clash allows 3 total and no fast mana from the list. High-Power allows 6 total including up to 3 fast mana.`,
    },
    {
      id: "mass_land_denial",
      label: "Mass land denial",
      count: massLandDenial.length,
      bracketFloor: massLandDenial.length > 0 ? 5 : null,
      evidence: toEvidence(massLandDenial),
      detail:
        massLandDenial.length === 0
          ? "No mass land destruction or land lockout effects."
          : `${massLandDenial.length} mass land denial effect${massLandDenial.length === 1 ? "" : "s"}. Review these effects with the table. Only Unlimited expects mass land denial.`,
    },
    {
      id: "extra_turns",
      label: "Extra turns",
      count: extraTurnCards.length,
      bracketFloor: extraTurnFloor,
      evidence: toEvidence(extraTurnCards),
      detail: chainedExtraTurns
        ? "Review the plan for multiple extra turns. Brackets 1–3 expect at most one intentional extra turn."
        : "Check for intentional recursion even with just one extra-turn spell.",
    },
    {
      id: "two_card_infinite",
      label: "Two-card loops, locks or wins",
      count: twoCardCount,
      bracketFloor: twoCardFloor,
      evidence: comboEvidence(twoCardSets, () => true),
      detail: twoCardCount
        ? "Review these pairs. Intentional loops, locks or wins point to High-Power or above, regardless of speed."
        : "No two-card route detected in the available evidence.",
    },
    {
      id: "infinite_combo",
      label: "Infinite combos",
      count: liveSets.length,
      bracketFloor: anyComboFloor,
      evidence: comboEvidence(liveSets, () => true),
      detail:
        liveSets.length === 0
          ? "No complete infinite combos detected."
          : `${liveSets.length} complete combo${liveSets.length === 1 ? "" : "s"} after dropping template-only variants. For longer lines, Spellbook speed tags are a Professor heuristic.`,
    },
    {
      id: "tutor_density",
      label: "Tutors",
      count: unrestrictedTutors.length,
      bracketFloor: null,
      evidence: toEvidence(unrestrictedTutors),
      detail:
        `${unrestrictedTutors.length} unrestricted tutor${unrestrictedTutors.length === 1 ? "" : "s"} out of ${anyTutors.length} library search${anyTutors.length === 1 ? "" : "es"}. ` +
        `Tutor density alone does not raise the floor. Listed tutors count as Game Changers.`,
    },
  ];

  const measured = highestFloor(signals);
  let assignedBracket = measured;
  const exhibitionOk = isExhibitionEligibleV1({
    gameChangerCount,
    massLandDenialCount: massLandDenial.length,
    extraTurnCount: extraTurnCards.length,
    comboTags,
  });
  if (input.declared === 1 && measured === 2 && exhibitionOk) assignedBracket = 1;

  const determiningSignals =
    assignedBracket === BASE_BRACKET || assignedBracket === 1
      ? []
      : signals.filter((signal) => signal.bracketFloor === measured);

  const notes: string[] = [
    "December 14, 2026 guidance. This is an estimated floor. Discuss intent, setup speed and any exceptions with the table.",
  ];
  if (!combosSupplied) {
    notes.push("Only known name pairs were checked. Full Spellbook evidence was unavailable.");
  }
  if (input.declared === 1 && assignedBracket !== 1) {
    notes.push(
      "Exhibition was requested but the list still trips a measured floor, so it stays at the measured bracket.",
    );
  }

  return {
    version: COMMANDER_BRACKET_RUBRIC_V1_VERSION,
    assignedBracket,
    assignedBracketName: COMMANDER_BRACKET_META_V1[assignedBracket].name,
    determiningSignals,
    signals,
    nextBracketTriggers: nextBracketTriggers(measured, gameChangerCount),
    declaredOnlyBrackets: [
      {
        bracket: 1,
        reason: "Exhibition requires a theme-first declaration and a compatible deck.",
      },
    ],
    notes,
  };
}
