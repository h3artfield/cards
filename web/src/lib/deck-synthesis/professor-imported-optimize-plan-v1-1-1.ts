import { functionsOf } from "./professor-decision";
/**
 * Observed Architect contract for an imported list — describes the deck, does not invent one.
 */
import type {
  CanonicalCardFactsV11,
  RetrievalContractV11,
  SolDirectedConstructedDeckV11,
} from "./professor-sol-directed-types-v1-1";
import { PROFESSOR_SOL_DIRECTED_TYPES_V1_1_VERSION } from "./professor-sol-directed-types-v1-1";
import type { ArchitectRawPlanV11 } from "./professor-sol-directed-types-v1-1";

export const PROFESSOR_IMPORTED_OPTIMIZE_PLAN_V1_1_1_VERSION = "professor-imported-optimize-plan-v1-1-1";

const ROLE_META: Record<string, { primaryRole: string; description: string }> = {
  triggered_damage: {
    primaryRole: "Triggered damage",
    description: "Entry or attack triggers that turn board development into damage",
  },
  ramp_and_fixing: { primaryRole: "Ramp and fixing", description: "Mana acceleration and color fixing" },
  card_advantage_and_selection: { primaryRole: "Card advantage", description: "Draw, selection, and access" },
  interaction: { primaryRole: "Interaction", description: "Removal, counters, and answers" },
  protection: { primaryRole: "Protection", description: "Protection and stack defense" },
  recursion: { primaryRole: "Recursion", description: "Graveyard recovery and recursion" },
  repeatable_token_engines: { primaryRole: "Token engines", description: "Repeatable token production" },
  burst_token_production: { primaryRole: "Burst tokens", description: "Burst token production" },
  sacrifice_outlets: { primaryRole: "Sacrifice outlets", description: "Sacrifice outlets" },
  token_and_death_payoffs: { primaryRole: "Death payoffs", description: "Token and death payoffs" },
  combat_finishers: { primaryRole: "Combat finishers", description: "Combat finishers" },
  flex_and_synergy: {
    primaryRole: "Flex / synergy",
    description: "Synergy and flex pieces from the imported list",
  },
};

export function assignImportedCardRequirementV111(facts: CanonicalCardFactsV11): {
  requirementId: string;
  primaryRole: string;
} {
  const fns = new Set(facts.semanticFunctions);
  const text = facts.oracleText.replace(/\([^()]*\)/g, "").toLowerCase();
  if (/whenever [^.]*?(?:enters|attacks)[^.]*(?:deals? [^.]*damage|loses? [^.]*life)/i.test(text)) {
    return { requirementId: "triggered_damage", primaryRole: ROLE_META.triggered_damage!.primaryRole };
  }
  if (/(?:counter target (?:[a-z]+ ){0,3}spell|destroy target (?:nonland )?permanent)/i.test(text))
    return { requirementId: "interaction", primaryRole: ROLE_META.interaction!.primaryRole };

  if (
    /add (?:\{|one mana)|spells you cast cost .+ less|search your library for [^.]*?(?:land|forest|island|mountain|plains|swamp)[^.]*battlefield/.test(
      text,
    )
  ) {
    return { requirementId: "ramp_and_fixing", primaryRole: ROLE_META.ramp_and_fixing!.primaryRole };
  }
  if (fns.has("PROTECTION") || /hexproof|indestructible|protection from/.test(text)) {
    return { requirementId: "protection", primaryRole: ROLE_META.protection!.primaryRole };
  }
  if (
    fns.has("INTERACTION") ||
    fns.has("REMOVAL") ||
    /destroy target|exile target|counter target/.test(text)
  ) {
    return { requirementId: "interaction", primaryRole: ROLE_META.interaction!.primaryRole };
  }
  if (fns.has("GRAVEYARD_RECURSION") && functionsOf(facts).recovery) {
    return { requirementId: "recursion", primaryRole: ROLE_META.recursion!.primaryRole };
  }
  if (fns.has("SACRIFICE") && /sacrifice a creature/.test(text)) {
    return { requirementId: "sacrifice_outlets", primaryRole: ROLE_META.sacrifice_outlets!.primaryRole };
  }
  if (fns.has("TOKEN_GENERATION") && /whenever|at the beginning/.test(text)) {
    return {
      requirementId: "repeatable_token_engines",
      primaryRole: ROLE_META.repeatable_token_engines!.primaryRole,
    };
  }
  if (fns.has("TOKEN_GENERATION")) {
    return {
      requirementId: "burst_token_production",
      primaryRole: ROLE_META.burst_token_production!.primaryRole,
    };
  }
  if (fns.has("CARD_DRAW") || fns.has("TUTOR")) {
    return {
      requirementId: "card_advantage_and_selection",
      primaryRole: ROLE_META.card_advantage_and_selection!.primaryRole,
    };
  }
  if (fns.has("COMBAT") || /trample|overrun|double strike/.test(text)) {
    return { requirementId: "combat_finishers", primaryRole: ROLE_META.combat_finishers!.primaryRole };
  }
  return { requirementId: "flex_and_synergy", primaryRole: ROLE_META.flex_and_synergy!.primaryRole };
}

export function buildImportedOptimizePlanV111(args: {
  deck: SolDirectedConstructedDeckV11;
  facts?: CanonicalCardFactsV11[];
  playstyle: string;
  deckTheme?: string;
  winPreference?: string;
  commanderStyle: string;
  bracket: number;
}): { architectRawPlan: ArchitectRawPlanV11; retrievalContract: RetrievalContractV11 } {
  const counts = new Map<string, number>();
  for (const card of args.deck.nonlands) {
    const id = card.primaryArchitectRequirement || "flex_and_synergy";
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  const cardRequirements = [...counts.entries()].map(([requirementId, requestedCount]) => {
    const meta = ROLE_META[requirementId] ?? ROLE_META.flex_and_synergy!;
    const examples = args.deck.nonlands
      .filter((card) => card.primaryArchitectRequirement === requirementId)
      .slice(0, 8)
      .map((card) => card.name);
    return {
      id: requirementId,
      requirementId,
      count: requestedCount,
      requestedCount,
      primaryRole: meta.primaryRole,
      requirements: [meta.description],
      preferredExamples: examples,
    };
  });

  const landSlots = args.deck.landCount;
  const nonlandSlots = args.deck.nonlands.length;
  const theme = args.deckTheme?.trim() || "the imported list's existing strategy";
  const thesis = [
    `Customer-imported ${args.deck.commander.name} list aimed at Bracket ${args.bracket}.`,
    `Preserve this deck's identity and upgrade weak or off-bracket cards.`,
    `Playstyle: ${args.playstyle}.`,
    `Theme: ${theme}.`,
    args.winPreference?.trim() ? `Win preference: ${args.winPreference.trim()}.` : "",
    `Commander style: ${args.commanderStyle}.`,
  ]
    .filter(Boolean)
    .join(" ");

  const cards = args.facts ?? [];
  const candidates = (job: keyof ReturnType<typeof functionsOf>) =>
    cards
      .filter((c) => functionsOf(c)[job])
      .sort((a, b) => (a.manaValue ?? 99) - (b.manaValue ?? 99))
      .slice(0, 3)
      .map((c) => c.name);
  const mana = candidates("early"),
    answers = candidates("fast"),
    recovery = candidates("recovery"),
    shields = candidates("protection");
  const earlyGame = [
    mana.length
      ? "Look for lands that turn on early mana such as " +
        mana.join(", ") +
        ". Check the color requirements before keeping."
      : "Prioritize land drops and a playable opening. I couldn’t verify a cheap accelerator.",
  ];
  const midGame = [
    answers.length
      ? "Before committing " +
        args.deck.commander.name +
        ", check which answers you can leave up. Compare " +
        answers.join(", ") +
        " against the opposing threat."
      : "Check the cost of rebuilding before committing " + args.deck.commander.name + " into open mana.",
  ];
  const lateGame = args.deck.primaryWinPaths
    .filter((s) => !s.startsWith("Preserve the imported"))
    .slice(0, 2);
  if (!lateGame.length)
    lateGame.push(
      "Identify a concrete finish and its interruption point from the cards in this list. The library of known sequences has no exact match.",
    );
  const recoveryPlan = [
    ...args.deck.secondaryWinPaths,
    ...(shields.length
      ? ["Check what " + shields.join(", ") + " can protect before committing another threat."]
      : []),
    ...(recovery.length ? ["Check legal recovery targets for " + recovery.join(", ") + "."] : []),
  ];
  if (!recoveryPlan.length)
    recoveryPlan.push(
      "Test the first turn after losing the commander. Compare replaying it with holding a second threat in hand.",
    );
  const architectRawPlan: ArchitectRawPlanV11 = {
    strategicThesis: thesis,
    deckThesis: thesis,
    gamePlan: { earlyGame, midGame, lateGame },
    winLines: args.deck.primaryWinPaths,
    constructionBudget: {
      nonlandSlots,
      landSlots,
    },
    landPlan: {
      target: landSlots,
      minimum: landSlots,
      maximum: landSlots,
    },
    cardRequirements,
    comboAndPowerGuardrails: {
      source: "imported_optimize",
      honorBracket: args.bracket,
    },
    retrievalRules: [
      "Imported cards are already in the list and must remain legal swap-outs.",
      "Prefer upgrades that keep the imported strategy recognizable.",
    ],
  };

  const retrievalContract: RetrievalContractV11 = {
    version: PROFESSOR_SOL_DIRECTED_TYPES_V1_1_VERSION,
    strategicThesis: thesis,
    earlyGamePlan: earlyGame,
    midGamePlan: midGame,
    lateGamePlan: lateGame,
    winLines: args.deck.primaryWinPaths,
    failureRecoveryPlan: recoveryPlan,
    nonlandSlotsRequired: nonlandSlots,
    landSlotsRequired: landSlots,
    cardRequirements: cardRequirements.map((row) => ({
      requirementId: row.requirementId,
      requestedCount: row.requestedCount,
      primaryRole: row.primaryRole,
      naturalLanguageRequirements: row.requirements,
      preferredExamples: row.preferredExamples,
    })),
    landPlan: architectRawPlan.landPlan as Record<string, unknown>,
    comboAndPowerGuardrails: architectRawPlan.comboAndPowerGuardrails as Record<string, unknown>,
    retrievalRules: architectRawPlan.retrievalRules as string[],
    tutorPolicy: null,
    manaValueTargets: null,
    preservedTopLevelFields: Object.keys(architectRawPlan),
  };

  return { architectRawPlan, retrievalContract };
}
