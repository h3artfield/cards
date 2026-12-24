import { isGameChanger, isFastMana, isMassLandDenial } from "../bracket-policy/december-2026";
import { commanderDemands, findLandFuel, fuelSlots, landFunction, landGoal, returnsCreatures } from "./professor-engine-evidence";
/**
 * Requirement-specific retrieval with global candidate dictionary, seeds, guardrails, land plan.
 */
import {
  paperMetaForOracle,
  type DeckResolutionCatalog,
} from "../../../scripts/lib/load-deck-resolution-catalog";

/** The catalog's card record, named locally so land ranking can be typed. */
type CatalogCardV11 = NonNullable<ReturnType<DeckResolutionCatalog["byOracleId"]["get"]>>;
import { isPlayableInCommanderFormat as isCurrentlyCommanderLegal } from "@/lib/deck-builder/commander-format-legality-snapshot-v1";
import { combinedGoldenOracleText } from "../../../scripts/lib/load-golden-catalog-index";
import { commanderLegalInIdentity } from "@/lib/semantic-visualization/filters-v1";
import {
  cardTruthAllowsIntelligenceParticipation,
  resolveCanonicalCardTruthV4164,
} from "./professor-canonical-card-truth-v4-16-4-v1";
import { isCanonicalLandForDeckPartition } from "./professor-canonical-deck-partition-v1";
import {
  classifyLandManaQualityV1,
  isLandUnusableInIdentityV1,
  landManaQualityRankV1,
  ordinaryFixingLand,
} from "./professor-sol-directed-land-mana-quality-v1";
import { basicLandColorIdentity, isBasicLandName } from "./professor-commander-legality-v4-9-v1";
import { resolveCanonicalCardIdentity } from "./professor-canonical-card-identity-v4-15-1-v1";
import { resolvePlayableExactNameInCatalog } from "./professor-playable-oracle-resolution-v1-1-1";
import type { CommanderBlueprintV417 } from "./professor-brew-blueprint-v4-17-v1";
import {
  cardMatchesDeckSetRestrictions,
  parseDeckSetRestrictions,
  type DeckSetRestrictionsV111,
} from "./professor-sol-directed-deck-preferences-v1-1-1";
import type {
  CanonicalCardFactsV11,
  LandPoolEntryV11,
  LandPoolV11,
  PreferredExampleResolutionV11,
  RequirementPoolV11,
  RetrievalContractRequirementV11,
  RetrievalContractV11,
  RetrievalResultV11,
  SemanticNeighborIndexV11,
} from "./professor-sol-directed-types-v1-1";
import { PROFESSOR_SOL_DIRECTED_TYPES_V1_1_VERSION } from "./professor-sol-directed-types-v1-1";
import { inferCardSemanticFunctions } from "./professor-card-semantic-functions-v1-1-1";
import { getSemanticOracleFactsForOracleId } from "./professor-semantic-oracle-facts-v1-1-1";
import { scoreRequirementSemanticFitV111 } from "./professor-requirement-semantic-profiles-v1-1-1";
import {
  scoreUserSemanticPreferencesV111,
  type UserSemanticPreferencesV111,
} from "./professor-user-semantic-preferences-v1-1-1";
import {
  bracketPowerAdjustmentV1,
  bracketPowerAppetiteV1,
  type BracketPowerAdjustmentV1,
  type BracketPowerAppetiteV1,
} from "./professor-sol-directed-bracket-power-ranking-v1";
import type { CommanderBracket } from "@/lib/bracket-policy/bracket-policy-v1";

export const PROFESSOR_SOL_DIRECTED_RETRIEVAL_V1_1_VERSION = "professor-sol-directed-retrieval-v1-1";

const BASIC_LAND_KINDS: Array<{
  kind: string;
  name: string;
  colors: string[];
}> = [
  { kind: "plains", name: "Plains", colors: ["W"] },
  { kind: "island", name: "Island", colors: ["U"] },
  { kind: "swamp", name: "Swamp", colors: ["B"] },
  { kind: "mountain", name: "Mountain", colors: ["R"] },
  { kind: "forest", name: "Forest", colors: ["G"] },
  { kind: "wastes", name: "Wastes", colors: [] },
];

type RoleSearchProfile = {
  extraTokens: string[];
  oraclePatterns: RegExp[];
  typeHints: string[];
};

const ROLE_SEARCH_PROFILES: Record<string, RoleSearchProfile> = {
  ramp_and_fixing: {
    extraTokens: ["ramp", "mana", "land", "add", "search your library for a basic", "rock", "signet", "sol ring"],
    oraclePatterns: [/\badd \{[WUBRGC]\}/, /search your library for a .* land/, /put .* land .* onto the battlefield/],
    typeHints: ["artifact", "creature", "instant", "sorcery"],
  },
  repeatable_token_engines: {
    extraTokens: ["token", "every upkeep", "each upkeep", "beginning of", "create", "persist", "engine"],
    oraclePatterns: [/create .* token/, /at the beginning of .* create/, /whenever .* create .* token/],
    typeHints: ["enchantment", "creature", "artifact", "planeswalker"],
  },
  burst_token_production: {
    extraTokens: ["create", "tokens", "multiple", "sweep", "storm", "instant", "sorcery"],
    oraclePatterns: [/create (two|three|four|five|six|seven|eight|nine|ten|\d+) .* token/, /create that many token/],
    typeHints: ["instant", "sorcery", "creature"],
  },
  sacrifice_outlets: {
    extraTokens: ["sacrifice", "outlet", "without paying", "free", "activate", "another creature"],
    oraclePatterns: [/\bsacrifice (a|another|target) creature/, /sacrifice a creature:/, /: sacrifice/],
    typeHints: ["creature", "artifact", "enchantment"],
  },
  token_and_death_payoffs: {
    extraTokens: ["whenever a creature dies", "whenever .* dies", "drain", "lose life", "token", "aristocrats"],
    oraclePatterns: [/whenever .* dies/, /whenever a creature dies/, /each opponent loses .* life/],
    typeHints: ["creature", "enchantment"],
  },
  card_advantage_and_selection: {
    extraTokens: ["draw", "draws", "draw a card", "draw cards", "selection", "scry", "surveil", "discover"],
    oraclePatterns: [/draw (a|one|two|three|\d+) card/, /draws .* card/, /draw cards equal to/],
    typeHints: ["instant", "sorcery", "enchantment", "artifact", "creature"],
  },
  interaction: {
    extraTokens: ["destroy", "exile", "remove", "counter target", "sweep", "destroy all", "toxic deluge"],
    oraclePatterns: [/destroy target/, /exile target/, /counter target/, /destroy all/, /each creature gets -/],
    typeHints: ["instant", "sorcery", "artifact", "enchantment", "creature"],
  },
  protection: {
    extraTokens: ["hexproof", "indestructible", "protection", "prevent", "regenerate", "shield", "save"],
    oraclePatterns: [/hexproof/, /indestructible/, /protection from/, /prevent all damage/, /regenerate/],
    typeHints: ["instant", "sorcery", "enchantment"],
  },
  recursion: {
    extraTokens: ["return", "graveyard", "from your graveyard", "recover", "reanimate", "flashback"],
    oraclePatterns: [/return .* from .* graveyard/, /from your graveyard to/, /cast .* from .* graveyard/],
    typeHints: ["instant", "sorcery", "enchantment", "creature"],
  },
  combat_finishers: {
    extraTokens: ["overrun", "trample", "power", "combat", "attacking", "double strike", "craterhoof", "stampede"],
    oraclePatterns: [/gets \+\d+\/\+\d+ until end of turn/, /gain .* trample/, /power .* attacking/, /double strike/],
    typeHints: ["instant", "sorcery", "enchantment", "creature"],
  },
};

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
}

function collectProhibitedNames(contract: RetrievalContractV11): Set<string> {
  const names = new Set<string>();
  const guardrails = contract.comboAndPowerGuardrails;
  const prohibitedCards = Array.isArray(guardrails.prohibitedCards) ? guardrails.prohibitedCards : [];
  for (const item of prohibitedCards) {
    if (item && typeof item === "object" && "name" in item && typeof (item as { name: string }).name === "string") {
      names.add((item as { name: string }).name.toLowerCase());
    }
  }
  const prohibitedPackages = Array.isArray(guardrails.prohibitedPackages) ? guardrails.prohibitedPackages : [];
  for (const pkg of prohibitedPackages) {
    if (pkg && typeof pkg === "object" && Array.isArray((pkg as { cards?: string[] }).cards)) {
      for (const name of (pkg as { cards: string[] }).cards) names.add(name.toLowerCase());
    }
  }
  return names;
}

function isExcludedByGuardrail(name: string, prohibitedNames: Set<string>): boolean {
  const lower = name.toLowerCase();
  for (const banned of prohibitedNames) {
    if (lower === banned || lower.includes(banned)) return true;
  }
  return false;
}

function toCardFacts(args: {
  oracleId: string;
  catalog: DeckResolutionCatalog;
}): CanonicalCardFactsV11 | null {
  const card = args.catalog.byOracleId.get(args.oracleId);
  if (!card) return null;
  const truth = resolveCanonicalCardTruthV4164({
    name: card.canonicalName,
    oracleId: card.oracleId,
    catalog: args.catalog,
  });
  if (!cardTruthAllowsIntelligenceParticipation(truth)) return null;
  const oracleText = combinedGoldenOracleText(card) || truth.oracleText;
  const typeLine = truth.typeLine;
  const power = card.power ?? card.cardFaces?.[0]?.power;
  const toughness = card.toughness ?? card.cardFaces?.[0]?.toughness;
  return {
    ...(/^-?\d+$/.test(power ?? "") ? {printedPower:Number(power)} : {}),
    ...(/^-?\d+$/.test(toughness ?? "") ? {printedToughness:Number(toughness)} : {}),
    oracleId: truth.oracleId!,
    name: truth.name,
    manaValue: truth.manaValue,
    manaCost: card.cardFaces?.[0]?.manaCost ?? card.manaCost,
    producedMana: card.producedMana,
    typeLine,
    colorIdentity: truth.colorIdentity,
    oracleText,
    semanticFunctions: inferCardSemanticFunctions(oracleText, typeLine),
    semanticOracle: getSemanticOracleFactsForOracleId(truth.oracleId!),
    commanderLegal: isCurrentlyCommanderLegal(card),
    isLand: isCanonicalLandForDeckPartition(truth),
  };
}

export function exactResolvePreferredExampleV11(args: {
  exampleName: string;
  requirementId: string;
  catalog: DeckResolutionCatalog;
  commanderColorIdentity: string[];
  prohibitedNames: Set<string>;
}): PreferredExampleResolutionV11 {
  const excluded = isExcludedByGuardrail(args.exampleName, args.prohibitedNames);
  const resolved = resolvePlayableExactNameInCatalog({
    name: args.exampleName,
    catalog: args.catalog,
    commanderColorIdentity: args.commanderColorIdentity,
  });
  if (!resolved.resolved || !resolved.oracleId) {
    return {
      exampleName: args.exampleName,
      requirementId: args.requirementId,
      oracleId: null,
      canonicalName: null,
      resolved: false,
      commanderLegal: false,
      colorLegal: false,
      excludedByGuardrail: excluded,
      exclusionReason: excluded ? "GUARDRAIL" : "NOT_IN_CATALOG",
    };
  }
  return {
    exampleName: args.exampleName,
    requirementId: args.requirementId,
    oracleId: resolved.oracleId,
    canonicalName: resolved.canonicalName,
    resolved: true,
    commanderLegal: resolved.commanderLegal,
    colorLegal: resolved.colorLegal,
    excludedByGuardrail: excluded,
    exclusionReason: excluded ? "GUARDRAIL" : null,
  };
}

export type RetrievalLaneV11 = "primary" | "expansion" | "below_expansion_threshold";

/** Expansion pass 1 / pass 2 score floors — used only after primary functional matches. */
export const RETRIEVAL_EXPANSION_MIN_SCORE_PASS1_V11 = 16;
export const RETRIEVAL_EXPANSION_MIN_SCORE_PASS2_V11 = 8;

/**
 * The RC8 artifact stores 20 neighbors per card; the far half of that list is already only loosely
 * related, so functional substitutes are looked for in the nearer half only.
 */
export const RETRIEVAL_NEIGHBOR_CANDIDATES_PER_SEED_V11 = 10;

/**
 * Pool-selected matches also seed neighbor expansion, but only the strongest few: the tail of a pool
 * is itself expansion-lane filler, and its neighbors drift another step away from the requirement.
 */
export const RETRIEVAL_NEIGHBOR_SEEDS_FROM_POOL_V11 = 5;

/**
 * Hard ceiling on neighbor-sourced ids per requirement pool. The smallest pool target is 12
 * (computeTargetPoolSize), so 6 leaves scored retrieval the majority source in every pool and bounds
 * how far one mis-seeded requirement can drag the constructor prompt away from the architect's plan.
 */
export const RETRIEVAL_NEIGHBOR_POOL_CAP_V11 = 6;

export function classifyRetrievalLaneV11(args: {
  functionalMatch: boolean;
  score: number;
}): RetrievalLaneV11 {
  if (args.functionalMatch) return "primary";
  if (args.score >= RETRIEVAL_EXPANSION_MIN_SCORE_PASS2_V11) return "expansion";
  return "below_expansion_threshold";
}

function scoreForRequirement(args: {
  facts: CanonicalCardFactsV11;
  requirement: RetrievalContractRequirementV11;
  profile: RoleSearchProfile;
  userSemanticPreferences?: UserSemanticPreferencesV111 | null;
}): { score: number; functionalMatch: boolean; lane: RetrievalLaneV11 } {
  const hay = `${args.facts.oracleText} ${args.facts.typeLine} ${args.facts.name}`.toLowerCase();
  let score = 0;
  const reqText = [
    args.requirement.primaryRole,
    ...args.requirement.naturalLanguageRequirements,
    ...args.profile.extraTokens,
  ].join(" ");
  for (const token of tokenize(reqText)) {
    if (hay.includes(token)) score += 2;
  }
  for (const pattern of args.profile.oraclePatterns) {
    if (pattern.test(hay)) score += 8;
  }
  for (const hint of args.profile.typeHints) {
    if (hay.includes(hint)) score += 1;
  }

  const semanticFit = scoreRequirementSemanticFitV111({
    facts: args.facts.semanticOracle,
    requirementId: args.requirement.requirementId,
    primaryRole: args.requirement.primaryRole,
  });
  score += semanticFit.score;
  score += scoreUserSemanticPreferencesV111({
    facts: args.facts.semanticOracle,
    typeLine: args.facts.typeLine,
    manaValue: args.facts.manaValue,
    preferences: args.userSemanticPreferences,
  });

  const functionalMatch = semanticFit.functionalMatch;
  return { score, functionalMatch, lane: classifyRetrievalLaneV11({ functionalMatch, score }) };
}

export function diagnoseRequirementRetrievalV11(args: {
  facts: CanonicalCardFactsV11;
  requirement: RetrievalContractRequirementV11;
  userSemanticPreferences?: UserSemanticPreferencesV111 | null;
}): { score: number; functionalMatch: boolean; lane: RetrievalLaneV11 } {
  const profile = ROLE_SEARCH_PROFILES[args.requirement.requirementId] ?? {
    extraTokens: tokenize(args.requirement.primaryRole),
    oraclePatterns: [],
    typeHints: [],
  };
  return scoreForRequirement({
    facts: args.facts,
    requirement: args.requirement,
    profile,
    userSemanticPreferences: args.userSemanticPreferences,
  });
}

function computeTargetPoolSize(requestedCount: number): number {
  return Math.max(12, requestedCount * 3);
}

function legalNonlandCorpus(args: {
  catalog: DeckResolutionCatalog;
  commanderColorIdentity: string[];
  commanderOracleId: string;
  prohibitedOracleIds: Set<string>;
  setRestrictions?: DeckSetRestrictionsV111 | null;
}): string[] {
  const ids: string[] = [];
  for (const card of args.catalog.byOracleId.values()) {
    if (card.oracleId === args.commanderOracleId) continue;
    if (/\b(?:Attraction|Contraption)\b/.test(card.typeLine ?? "")) continue;
    if (args.prohibitedOracleIds.has(card.oracleId)) continue;
    if (args.setRestrictions && !cardMatchesDeckSetRestrictions(card, args.setRestrictions)) continue;
    if (!isCurrentlyCommanderLegal(card)) continue;
    if (!paperMetaForOracle(args.catalog, card.oracleId).paperEligible) continue;
    if (!commanderLegalInIdentity(card.colorIdentity ?? [], args.commanderColorIdentity)) continue;
    const truth = resolveCanonicalCardTruthV4164({
      name: card.canonicalName,
      oracleId: card.oracleId,
      catalog: args.catalog,
    });
    if (!cardTruthAllowsIntelligenceParticipation(truth)) continue;
    if (isCanonicalLandForDeckPartition(truth)) continue;
    ids.push(card.oracleId);
  }
  ids.sort((a, b) => a.localeCompare(b));
  return ids;
}

/**
 * Everything retrieval needs to let the requested bracket influence pool
 * ranking. Supplied by the caller so retrieval stays free of artifact loading.
 */
export type BracketPowerContextV11 = {
  appetite: BracketPowerAppetiteV1;
  gameChangerOracleIds: ReadonlySet<string>;
  /** Share of colour-eligible tournament decks playing each card. */
  playRateByOracleId: ReadonlyMap<string, number>;
};

/**
 * Resolves one card's bracket-power verdict. With no context supplied this is
 * a no-op, which is what keeps the feature inert until a caller opts in.
 */
function bracketPowerForOracleV11(
  context: BracketPowerContextV11 | null | undefined,
  oracleId: string,
): BracketPowerAdjustmentV1 {
  if (!context) return { excluded: false, bonus: 0 };
  return bracketPowerAdjustmentV1({
    appetite: context.appetite,
    isGameChanger: context.gameChangerOracleIds.has(oracleId),
    playRate: context.playRateByOracleId.get(oracleId) ?? null,
  });
}

/**
 * Neighbor ids ranked by seed priority then RC8 cosine distance, so architect-preferred examples
 * outrank pool-selected matches, which outrank the commander's generic neighborhood.
 */
function collectNeighborExpansionIdsV11(args: {
  requirementSeedOracleIds: string[];
  poolSelectedOracleIds: string[];
  commanderOracleId: string;
  neighbors: SemanticNeighborIndexV11;
  corpusOracleIdSet: Set<string>;
  alreadyInPool: Set<string>;
  limit: number;
  catalog: DeckResolutionCatalog;
  dictionary: Map<string, CanonicalCardFactsV11>;
  bracketPower?: BracketPowerContextV11 | null;
}): string[] {
  if (args.limit <= 0) return [];

  const seedTiers: string[][] = [
    args.requirementSeedOracleIds,
    args.poolSelectedOracleIds.slice(0, RETRIEVAL_NEIGHBOR_SEEDS_FROM_POOL_V11),
    [args.commanderOracleId],
  ];

  const ranked = new Map<string, { seedTier: number; distance: number }>();
  for (const [seedTier, seeds] of seedTiers.entries()) {
    for (const seedOracleId of seeds) {
      const seedNeighbors = args.neighbors.get(seedOracleId) ?? [];
      for (const neighbor of seedNeighbors.slice(0, RETRIEVAL_NEIGHBOR_CANDIDATES_PER_SEED_V11)) {
        if (args.alreadyInPool.has(neighbor.oracleId)) continue;
        // Membership in the legal corpus is the whole legality/color-identity/guardrail/non-land gate.
        if (!args.corpusOracleIdSet.has(neighbor.oracleId)) continue;
        const prior = ranked.get(neighbor.oracleId);
        const better =
          !prior ||
          seedTier < prior.seedTier ||
          (seedTier === prior.seedTier && neighbor.distance < prior.distance);
        if (better) ranked.set(neighbor.oracleId, { seedTier, distance: neighbor.distance });
      }
    }
  }

  const ordered = [...ranked.entries()].sort(
    (a, b) => a[1].seedTier - b[1].seedTier || a[1].distance - b[1].distance || a[0].localeCompare(b[0]),
  );

  const accepted: string[] = [];
  for (const [oracleId] of ordered) {
    if (accepted.length >= args.limit) break;
    if (bracketPowerForOracleV11(args.bracketPower, oracleId).excluded) continue;
    const facts = args.dictionary.get(oracleId) ?? toCardFacts({ oracleId, catalog: args.catalog });
    if (!facts || facts.isLand) continue;
    args.dictionary.set(facts.oracleId, facts);
    accepted.push(facts.oracleId);
  }
  return accepted;
}

function retrieveRequirementPool(args: {
  requirement: RetrievalContractRequirementV11;
  contract: RetrievalContractV11;
  catalog: DeckResolutionCatalog;
  commander: CommanderBlueprintV417;
  prohibitedNames: Set<string>;
  prohibitedOracleIds: Set<string>;
  corpusOracleIds: string[];
  dictionary: Map<string, CanonicalCardFactsV11>;
  userSemanticPreferences?: UserSemanticPreferencesV111 | null;
  /** Both supplied together only when the caller enabled semantic-neighbor expansion. */
  semanticNeighbors?: SemanticNeighborIndexV11 | null;
  corpusOracleIdSet?: Set<string> | null;
  /** Supplied only when the caller enabled bracket-aware power ranking. */
  bracketPower?: BracketPowerContextV11 | null;
  matchFit?: (facts:CanonicalCardFactsV11)=>CanonicalCardFactsV11["fitPick"];
}): RequirementPoolV11 {
  const profile = ROLE_SEARCH_PROFILES[args.requirement.requirementId] ?? {
    extraTokens: tokenize(args.requirement.primaryRole),
    oraclePatterns: [],
    typeHints: [],
  };
  const poolTargetSize = computeTargetPoolSize(args.requirement.requestedCount);
  const seedOracleIds: string[] = [];
  const semanticOracleIds: string[] = [];

  for (const example of args.requirement.preferredExamples) {
    const resolution = exactResolvePreferredExampleV11({
      exampleName: example,
      requirementId: args.requirement.requirementId,
      catalog: args.catalog,
      commanderColorIdentity: args.commander.colorIdentity,
      prohibitedNames: args.prohibitedNames,
    });
    if (
      resolution.resolved &&
      resolution.oracleId &&
      resolution.commanderLegal &&
      resolution.colorLegal &&
      !resolution.excludedByGuardrail &&
      resolution.oracleId !== args.commander.oracleId &&
      args.corpusOracleIdSet?.has(resolution.oracleId) !== false &&
      !args.prohibitedOracleIds.has(resolution.oracleId) &&
      // An architect naming a Game Changer must not smuggle one into a bracket
      // whose hard rules allow none.
      !bracketPowerForOracleV11(args.bracketPower, resolution.oracleId).excluded &&
      paperMetaForOracle(args.catalog, resolution.oracleId).paperEligible
    ) {
      const facts = toCardFacts({ oracleId: resolution.oracleId, catalog: args.catalog });
      if (facts && !facts.isLand) {
        args.dictionary.set(facts.oracleId, facts);
        if (!seedOracleIds.includes(facts.oracleId)) seedOracleIds.push(facts.oracleId);
      }
    }
  }

  const scored: Array<{ oracleId: string; score: number; functionalMatch: boolean }> = [];
  for (const oracleId of args.corpusOracleIds) {
    if (seedOracleIds.includes(oracleId)) continue;
    const facts = args.dictionary.get(oracleId) ?? toCardFacts({ oracleId, catalog: args.catalog });
    if (!facts || facts.isLand) continue;
    args.dictionary.set(facts.oracleId, facts);
    const ranked = scoreForRequirement({
      facts,
      requirement: args.requirement,
      profile,
      userSemanticPreferences: args.userSemanticPreferences,
    });
    if (ranked.score <= 0 && !ranked.functionalMatch) continue;
    const power = bracketPowerForOracleV11(args.bracketPower, oracleId);
    if (power.excluded) continue;
    scored.push({
      oracleId,
      // An illustration cannot qualify a card for an otherwise unrelated slot.
      score: ranked.score + power.bonus + (ranked.functionalMatch ? args.matchFit?.(facts)?.bonus??0 : 0),
      functionalMatch: ranked.functionalMatch,
    });
  }
  scored.sort(
    (a, b) =>
      Number(b.functionalMatch) - Number(a.functionalMatch) ||
      b.score - a.score ||
      a.oracleId.localeCompare(b.oracleId),
  );

  for (const row of scored) {
    if (semanticOracleIds.length + seedOracleIds.length >= poolTargetSize) break;
    if (!row.functionalMatch) continue;
    if (!semanticOracleIds.includes(row.oracleId)) semanticOracleIds.push(row.oracleId);
  }

  let expansionPass = 0;
  while (seedOracleIds.length + semanticOracleIds.length < poolTargetSize && expansionPass < 2) {
    expansionPass += 1;
    const minScore = expansionPass === 1 ? 16 : 8;
    for (const row of scored) {
      if (seedOracleIds.includes(row.oracleId) || semanticOracleIds.includes(row.oracleId)) continue;
      if (row.score < minScore) continue;
      semanticOracleIds.push(row.oracleId);
      if (seedOracleIds.length + semanticOracleIds.length >= poolTargetSize) break;
    }
  }

  const neighborOracleIds: string[] = [];
  const filledPoolSize = seedOracleIds.length + semanticOracleIds.length;
  if (args.semanticNeighbors && args.corpusOracleIdSet && filledPoolSize < poolTargetSize) {
    neighborOracleIds.push(
      ...collectNeighborExpansionIdsV11({
        requirementSeedOracleIds: seedOracleIds,
        poolSelectedOracleIds: semanticOracleIds,
        commanderOracleId: args.commander.oracleId,
        neighbors: args.semanticNeighbors,
        corpusOracleIdSet: args.corpusOracleIdSet,
        alreadyInPool: new Set([...seedOracleIds, ...semanticOracleIds]),
        limit: Math.min(RETRIEVAL_NEIGHBOR_POOL_CAP_V11, poolTargetSize - filledPoolSize),
        catalog: args.catalog,
        dictionary: args.dictionary,
        bracketPower: args.bracketPower,
      }),
    );
  }

  return {
    requirementId: args.requirement.requirementId,
    primaryRole: args.requirement.primaryRole,
    requestedCount: args.requirement.requestedCount,
    targetPoolSize: poolTargetSize,
    oracleIds: [...seedOracleIds, ...semanticOracleIds, ...neighborOracleIds],
    seedOracleIds,
    semanticOracleIds,
    ...(neighborOracleIds.length > 0 ? { neighborOracleIds } : {}),
  };
}

function resolveLandName(args: {
  name: string;
  catalog: DeckResolutionCatalog;
  commanderColorIdentity: string[];
  category: LandPoolEntryV11["category"];
  maxCopies?: number;
}): LandPoolEntryV11 | null {
  const identity = resolveCanonicalCardIdentity({ name: args.name, catalog: args.catalog });
  if (!identity.oracleId) return null;
  const card = args.catalog.byOracleId.get(identity.oracleId)!;
  const truth = resolveCanonicalCardTruthV4164({
    name: card.canonicalName,
    oracleId: identity.oracleId,
    catalog: args.catalog,
  });
  if (!isCanonicalLandForDeckPartition(truth)) return null;
  if (card.layout !== "modal_dfc" && !/\bLand\b/.test((card.typeLine??"").split("//")[0])) return null;
  if (!isCurrentlyCommanderLegal(card)) return null;
  if (!paperMetaForOracle(args.catalog, identity.oracleId).paperEligible) return null;
  const landColorIdentity = isBasicLandName(truth.name)
    ? basicLandColorIdentity(truth.name)
    : truth.colorIdentity;
  if (!commanderLegalInIdentity(landColorIdentity, args.commanderColorIdentity)) return null;
  const lower = identity.canonicalName.toLowerCase();
  const isBasic = isBasicLandName(truth.name);
  return {
    name: identity.canonicalName,
    oracleId: identity.oracleId,
    isBasic,
    basicKind: lower === "forest" ? "forest" : lower === "swamp" ? "swamp" : null,
    maxCopies: args.maxCopies ?? (isBasic ? 99 : 1),
    category: args.category,
    resolved: true,
  };
}

function buildLandPool(args: {
  goal: ReturnType<typeof landGoal>;
  prohibitedOracleIds: Set<string>;
  contract: RetrievalContractV11;
  catalog: DeckResolutionCatalog;
  commanderColorIdentity: string[];
  setRestrictions?: DeckSetRestrictionsV111 | null;
}): LandPoolV11 {
  const landPlan = args.contract.landPlan;
  const targetCount = args.contract.landSlotsRequired || Number(landPlan.target ?? 36);
  const identity = args.commanderColorIdentity;
  const entries: LandPoolEntryV11[] = [];
  // The architecture describes a target mix. A legal basic remains available
  // for every slot so a price cap never forces a premium nonbasic.
  for (const basic of BASIC_LAND_KINDS) {
    if (!commanderLegalInIdentity(basic.colors, identity)) continue;
    if (basic.kind === "wastes" && identity.length > 0) continue;
    entries.push({
      name: basic.name,
      oracleId:
        resolveCanonicalCardIdentity({ name: basic.name, catalog: args.catalog }).oracleId ?? `basic:${basic.kind}`,
      isBasic: true,
      basicKind:
        basic.kind === "forest" ? "forest" : basic.kind === "swamp" ? "swamp" : null,
      maxCopies: targetCount,
      category: "basic",
      resolved: true,
    });
  }

  const addNamed = (names: unknown, category: LandPoolEntryV11["category"]) => {
    if (!Array.isArray(names)) return;
    for (const name of names) {
      if (typeof name !== "string") continue;
      const resolved = resolveLandName({
        name,
        catalog: args.catalog,
        commanderColorIdentity: args.commanderColorIdentity,
        category,
      });
      if (!resolved || entries.some(e=>e.oracleId===resolved.oracleId) || args.prohibitedOracleIds.has(resolved.oracleId)) continue;
      const card = args.catalog.byOracleId.get(resolved.oracleId)!;
      if (args.setRestrictions && !cardMatchesDeckSetRestrictions(card,args.setRestrictions)) continue;
      const func = landFunction(combinedGoldenOracleText(card),identity);
      if(func.offColor) continue;
      resolved.category = func.fetch ? "fetch" : category;
      if(func.bounce) resolved.bounce=true;
      entries.push(resolved);
    }
  };

  addNamed(landPlan.preferredDuals, "dual");
  addNamed(landPlan.preferredFlexibleLands, "other");
  addNamed(landPlan.preferredFetchlands, "other");
  addNamed(landPlan.preferredFetchLands, "other");
  addNamed(landPlan.preferredUtilityLands, "utility");

  const seen = new Set<string>();
  const nonBasicOracleIds: string[] = [];
  for (const entry of entries) {
    if (entry.isBasic) continue;
    if (seen.has(entry.oracleId)) continue;
    seen.add(entry.oracleId);
    nonBasicOracleIds.push(entry.oracleId);
  }

  // Expand by function even when the architect has already named many lands.
  {
    // Legality alone is not enough here. A colorless land has an empty color
    // identity, so it satisfies any identity check, and this backfill used to
    // walk the catalog in whatever order it happened to be in — which is how a
    // mono-black deck was handed Bant Panorama, whose only ability fetches a
    // basic Forest, Plains, or Island. Rank on whether the land can actually
    // cast the deck's spells, and drop the ones that never could.
    const backfill: Array<{ card: CatalogCardV11; rank: number }> = [];
    const fetches: typeof backfill = [];
    const bounce: typeof backfill = [];
    for (const card of args.catalog.byOracleId.values()) {
      if (!/\bLand\b/.test((card.typeLine ?? "").split("//")[0]) || isBasicLandName(card.canonicalName) || args.prohibitedOracleIds.has(card.oracleId)) continue;
      const truth = resolveCanonicalCardTruthV4164({
        name: card.canonicalName,
        oracleId: card.oracleId,
        catalog: args.catalog,
      });
      if (!isCanonicalLandForDeckPartition(truth)) continue;
      if (!isCurrentlyCommanderLegal(card)) continue;
      if (!paperMetaForOracle(args.catalog, card.oracleId).paperEligible) continue;
      if (!commanderLegalInIdentity(truth.colorIdentity, args.commanderColorIdentity)) continue;
      if (args.setRestrictions && !cardMatchesDeckSetRestrictions(card, args.setRestrictions)) continue;
      if (seen.has(card.oracleId)) continue;

      const profile = classifyLandManaQualityV1({
        name: card.canonicalName,
        oracleText: combinedGoldenOracleText(card),
        commanderColorIdentity: args.commanderColorIdentity,
      });
      if (isLandUnusableInIdentityV1(profile)) continue;

      const f = landFunction(combinedGoldenOracleText(card),identity);
      if (f.offColor) continue;
      if(f.fetch) {
        const simple = /\{T\}, Sacrifice this land: Search your library for a basic land card/i.test(card.oracleText??"");
        fetches.push({ card,rank:Number(f.free)*6 + Number(f.broad)*3 + f.colors.length*2 +
          Number(simple)*4 - Number(profile.entersTapped) - Number(/\bpay \d life\b[^.]*battlefield tapped/i.test(card.oracleText??""))*2 });
      } else if(f.bounce) {
        bounce.push({card,rank:profile.untappedIdentityColors.length});
      } else {
        const colors = new Set(profile.untappedIdentityColors.concat(profile.conditionalIdentityColors));
        const text=card.oracleText??"";
        const plain=ordinaryFixingLand(card.typeLine??"",text);
        const costly=/opponent gains control|deals [3-9] damage to you|sacrifice this land|sacrifice two/i.test(text);
        const premium=plain && !profile.entersTapped ? 90 : 0;
        backfill.push({ card, rank: landManaQualityRankV1(profile) + colors.size*20 + premium - (costly ? 120 : 0) });
      }
    }

    backfill.sort((a, b) => b.rank - a.rank || a.card.canonicalName.localeCompare(b.card.canonicalName));

    const goal = args.goal;
    const wanted = Math.max(goal.requestedFetches,goal.landfall ? 10 : 0);
    const countFetch = entries.filter(e=>e.category==="fetch").length;
    const desired = wanted ? Math.max(0,wanted+4-countFetch) : 0;
    const options = [
      ...fetches.sort((a,b)=>b.rank-a.rank||a.card.canonicalName.localeCompare(b.card.canonicalName)).slice(0,desired),
      ...bounce.sort((a,b)=>b.rank-a.rank||a.card.canonicalName.localeCompare(b.card.canonicalName)).slice(0,goal.landfall?4:0),
    ];
    const stop = Math.max(27, nonBasicOracleIds.length + options.length);
    for (const { card } of [...options,...backfill]) {
      if (nonBasicOracleIds.length >= stop) break;
      if (seen.has(card.oracleId)) continue;
      const f=landFunction(combinedGoldenOracleText(card),identity);
      seen.add(card.oracleId);
      entries.push({
        name: card.canonicalName,
        oracleId: card.oracleId,
        isBasic: false,
        basicKind: null,
        maxCopies: 1,
        category: f.fetch ? "fetch" : "other",
        ...(f.bounce?{bounce:true}:{}),
        resolved: true,
      });
      nonBasicOracleIds.push(card.oracleId);
    }
  }

  const basicForestSlots = entries.find((entry) => entry.basicKind === "forest")?.maxCopies ?? 0;
  const basicSwampSlots = entries.find((entry) => entry.basicKind === "swamp")?.maxCopies ?? 0;

  return {
    targetCount,
    basicForestSlots,
    basicSwampSlots,
    entries,
    nonBasicOracleIds,
  };
}

export function runSolDirectedRetrievalV11(args: {
  matchFit?: (facts:CanonicalCardFactsV11)=>CanonicalCardFactsV11["fitPick"];
  contract: RetrievalContractV11;
  catalog: DeckResolutionCatalog;
  commander: CommanderBlueprintV417;
  deckPreferences?: string;
  userSemanticPreferences?: UserSemanticPreferencesV111 | null;
  /** OFF unless a caller opts in: neighbor expansion widens pools past the architect's own examples. */
  semanticNeighborExpansionEnabled?: boolean;
  /** From loadSemanticMapNeighbors(); expansion stays off when the artifact is unavailable. */
  semanticNeighbors?: SemanticNeighborIndexV11 | null;
  /** OFF unless a caller opts in: lets the requested bracket reorder pools by measured power. */
  bracketPowerRankingEnabled?: boolean;
  /** The bracket the player asked for. Power ranking stays off without it. */
  requestedBracket?: CommanderBracket | null;
  gameChangerOracleIds?: ReadonlySet<string> | null;
  playRateByOracleId?: ReadonlyMap<string, number> | null;
}): RetrievalResultV11 {
  const prohibitedNames = collectProhibitedNames(args.contract);
  const prohibitedOracleIds = new Set<string>();
  const exactResolutionHits: PreferredExampleResolutionV11[] = [];
  const setRestrictions = parseDeckSetRestrictions(args.deckPreferences ?? "");

  for (const requirement of args.contract.cardRequirements) {
    for (const example of requirement.preferredExamples) {
      const hit = exactResolvePreferredExampleV11({
        exampleName: example,
        requirementId: requirement.requirementId,
        catalog: args.catalog,
        commanderColorIdentity: args.commander.colorIdentity,
        prohibitedNames,
      });
      exactResolutionHits.push(hit);
      if (hit.resolved && hit.oracleId && hit.excludedByGuardrail) {
        prohibitedOracleIds.add(hit.oracleId);
      }
    }
  }

  for (const [oracleId, card] of args.catalog.byOracleId.entries()) {
    const target=args.requestedBracket;
    const blockedByBracket = target != null && (
      (target <= 2 && isGameChanger(card.canonicalName)) ||
      (target <= 3 && isFastMana(card.canonicalName)) ||
      (target <= 4 && isMassLandDenial(card.canonicalName))
    );
    if (blockedByBracket || isExcludedByGuardrail(card.canonicalName, prohibitedNames)) {
      prohibitedOracleIds.add(oracleId);
    }
  }

  const dictionary = new Map<string, CanonicalCardFactsV11>();
  const corpusOracleIds = legalNonlandCorpus({
    catalog: args.catalog,
    commanderColorIdentity: args.commander.colorIdentity,
    commanderOracleId: args.commander.oracleId,
    prohibitedOracleIds,
    setRestrictions,
  });

  const neighborExpansionActive =
    args.semanticNeighborExpansionEnabled === true &&
    !!args.semanticNeighbors &&
    args.semanticNeighbors.size > 0;
  const corpusOracleIdSet = new Set(corpusOracleIds);

  const bracketPower: BracketPowerContextV11 | null =
    args.bracketPowerRankingEnabled === true && args.requestedBracket != null
      ? {
          appetite: bracketPowerAppetiteV1(args.requestedBracket),
          gameChangerOracleIds: args.gameChangerOracleIds ?? new Set<string>(),
          playRateByOracleId: args.playRateByOracleId ?? new Map<string, number>(),
        }
      : null;

  const expansionPasses = 0;
  const requirementPools: RequirementPoolV11[] = [];
  for (const requirement of args.contract.cardRequirements) {
    requirementPools.push(
      retrieveRequirementPool({
        requirement,
        contract: args.contract,
        catalog: args.catalog,
        commander: args.commander,
        prohibitedNames,
        prohibitedOracleIds,
        corpusOracleIds,
        dictionary,
        userSemanticPreferences: args.userSemanticPreferences,
        matchFit:args.matchFit,
        semanticNeighbors: neighborExpansionActive ? args.semanticNeighbors : null,
        corpusOracleIdSet,
        bracketPower,
      }),
    );
  }

  const goal = landGoal(args.contract,args.commander);
  const slots = fuelSlots(args.contract.cardRequirements,goal.landfall);
  const demands=commanderDemands(args.commander);
  const recoverySlots = args.contract.cardRequirements.filter(r=>{
    const role=(r.requirementId+" "+r.primaryRole).replaceAll("_"," ");
    return /recovery|rebuild|reanimat|recursion/i.test(role) &&
      /creature|tribal|kindred/i.test([role,...r.naturalLanguageRequirements].join(" "));
  });
  if (slots.length || demands.length || recoverySlots.length) {
    const legal=[...dictionary.values()].filter(c=>corpusOracleIdSet.has(c.oracleId) && !bracketPowerForOracleV11(bracketPower,c.oracleId).excluded);
    const fuel=slots.length?findLandFuel(legal):[];
    const inputs=demands.map(d=>({...d,eligible:legal.filter(d.accepts)}));
    const resourceCost = (c: CanonicalCardFactsV11) => {
      const burden = /\b(?:as an additional cost|unless you|at the beginning of your upkeep, sacrifice|you lose the game)/i.test(c.oracleText);
      const zeroWithX = c.manaValue===0 && /\{X\}/.test(args.catalog.byOracleId.get(c.oracleId)?.manaCost??"");
      const value = /\b(?:draw a card|scry \d|add \{|create (?:a|two)\b|damage to each opponent)\b/i.test(c.oracleText);
      return (c.manaValue??20) + Number(burden)*3 + Number(zeroWithX)*3 - Number(value);
    };
    for (const pool of requirementPools) {
      const additional=slots.some(r=>r.requirementId===pool.requirementId)?[...fuel]:[];
      const needsRecovery=recoverySlots.some(r=>r.requirementId===pool.requirementId);
      if(needsRecovery){
        const recovery=legal.filter(returnsCreatures).sort((a,b)=>resourceCost(a)-resourceCost(b)||a.name.localeCompare(b.name));
        additional.push(...recovery.slice(0,5));
      }
      // Widen only if a requirement lacks directly matching options. Keep the
      // Architect's examples. Leave specific gates (mana/time) explicit.
      for(const d of inputs) {
        if(needsRecovery)continue;
        if(!d.role.test(pool.requirementId+" "+pool.primaryRole))continue;
        const existing = pool.oracleIds.filter(id=>d.accepts(dictionary.get(id)!)).length;
        const missing = Math.min(8,2*pool.requestedCount-existing);
        if(missing<=0)continue;
        const cheap = d.eligible.filter(c=>!pool.oracleIds.includes(c.oracleId))
          .sort((a,b)=>resourceCost(a)-resourceCost(b)||a.name.localeCompare(b.name));
        additional.push(...cheap.slice(0,missing));
      }
      for (const card of additional) {
        if(pool.oracleIds.includes(card.oracleId)) continue;
        pool.semanticOracleIds.push(card.oracleId);
        pool.oracleIds.push(card.oracleId);
      }
    }
  }
  const uniqueSet = new Set<string>();
  for (const pool of requirementPools) {
    for (const id of pool.oracleIds) {
      uniqueSet.add(id);
      const card=dictionary.get(id);
      if(card) (card.retrievedFor ??= []).push(pool.requirementId);
    }
  }

  const landPool = buildLandPool({
    goal,
    prohibitedOracleIds,
    contract: args.contract,
    catalog: args.catalog,
    commanderColorIdentity: args.commander.colorIdentity,
    setRestrictions,
  });

  landPool.entries = landPool.entries.filter(entry => !prohibitedOracleIds.has(entry.oracleId));
  landPool.nonBasicOracleIds = landPool.nonBasicOracleIds.filter(id => !prohibitedOracleIds.has(id));
  for (const oracleId of landPool.nonBasicOracleIds) {
    const card = args.catalog.byOracleId.get(oracleId);
    if (!card) continue;
    const oracleText = combinedGoldenOracleText(card).slice(0, 600);
    const typeLine = card.typeLine ?? "Land";
    dictionary.set(oracleId, {
      oracleId,
      name: card.canonicalName,
      manaValue: card.manaValue ?? card.cmc ?? 0,
      producedMana:card.producedMana,
      typeLine,
      colorIdentity: card.colorIdentity ?? [],
      oracleText,
      semanticFunctions: inferCardSemanticFunctions(oracleText, typeLine),
      semanticOracle: getSemanticOracleFactsForOracleId(oracleId),
      commanderLegal: isCurrentlyCommanderLegal(card),
      isLand: true,
    });
  }

  if(args.matchFit)for(const id of [...uniqueSet,...landPool.nonBasicOracleIds]){
    const card=dictionary.get(id);
    if(card){
      const evidence=args.matchFit(card);
      if(evidence)card.fitPick=evidence;
    }
  }
  return {
    version: PROFESSOR_SOL_DIRECTED_TYPES_V1_1_VERSION,
    candidateDictionary: Object.fromEntries(dictionary.entries()),
    requirementPools,
    landPool,
    uniqueNonlandOracleIds: [...uniqueSet],
    uniqueNonlandCount: uniqueSet.size,
    exactResolutionHits,
    expansionPasses,
    prohibitedOracleIds: [...prohibitedOracleIds],
  };
}
