import {landAndRamp} from "../professor-deck-editor/opening-odds";
import { winningLines } from "../semantic-visualization/finishes";
import {observed} from "../semantic-visualization/observed";
import {engineEvidence, landGoal, signalCard} from "./professor-engine-evidence";
/**
 * Constructor input builder + offline acceptance test.
 */
import type {
  ArchitectRawPlanV11,
  ConstructorSupplyGateV11,
  ConstructorInputAcceptanceV11,
  ConstructorInputBundleV11,
  RetrievalContractV11,
  RetrievalResultV11,
} from "./professor-sol-directed-types-v1-1";
import type { CommanderBlueprintV417 } from "./professor-brew-blueprint-v4-17-v1";
import {
  evaluateConstructorSupplyGateV11,
} from "./professor-sol-directed-supply-gate-v1-1";
import { CONSTRUCTOR_CANDIDATE_ORACLE_TEXT_MAX_V111 } from "./professor-card-semantic-functions-v1-1-1";
import { getSemanticOracleFactsForOracleId } from "./professor-semantic-oracle-facts-v1-1-1";
import { SOL_DIRECTED_CONSTRUCTOR_SYSTEM_V1_1 } from "./professor-sol-directed-constructor-system-prompt-v1-1-1";
import {
  userSemanticPreferencesForPromptV111,
  type UserSemanticPreferencesV111,
} from "./professor-user-semantic-preferences-v1-1-1";

export { SOL_DIRECTED_CONSTRUCTOR_SYSTEM_V1_1 };

export const PROFESSOR_SOL_DIRECTED_CONSTRUCTOR_INPUT_V1_1_VERSION =
  "professor-sol-directed-constructor-input-v1-1";

export const SOL_DIRECTED_CONSTRUCTED_DECK_JSON_SCHEMA_V1_1 = {
  type: "object",
  additionalProperties: false,
  properties: {
    landCount: { type: "number" },
    lands: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { name: { type: "string" }, copies: { type: "number" } },
        required: ["name", "copies"],
      },
    },
    nonlands: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          primaryArchitectRequirement: { type: "string" },
          primaryRole: { type: "string" },
          secondaryRoles: { type: "array", items: { type: "string" } },
          packageMembership: { type: "array", items: { type: "string" } },
          whyInThisDeck: { type: "string" },
          structuralNecessity: { type: "string", enum: ["REQUIRED", "FLEX"] },
        },
        required: [
          "name",
          "primaryArchitectRequirement",
          "primaryRole",
          "secondaryRoles",
          "packageMembership",
          "whyInThisDeck",
          "structuralNecessity",
        ],
      },
    },
    primaryWinPaths: { type: "array", items: { type: "string" } },
    secondaryWinPaths: { type: "array", items: { type: "string" } },
    expectedPlayPattern: { type: "string" },
    structuralNecessities: { type: "array", items: { type: "string" } },
    replaceableFlex: { type: "array", items: { type: "string" } },
  },
  required: [
    "landCount",
    "lands",
    "nonlands",
    "primaryWinPaths",
    "secondaryWinPaths",
    "expectedPlayPattern",
    "structuralNecessities",
    "replaceableFlex",
  ],
} as const;

export function buildConstructorInputBundleV11(args: {
  architectRawPlan: ArchitectRawPlanV11;
  retrievalContract: RetrievalContractV11;
  retrieval: RetrievalResultV11;
  commander: CommanderBlueprintV417;
  bracket: number;
  playstyle?: string;
  deckTheme?: string;
  winPreference?: string;
  commanderStyle?: string;
  deckPreferences?: string;
  userSemanticPreferences?: UserSemanticPreferencesV111 | null;
  supplyGate?: ConstructorSupplyGateV11;
}): ConstructorInputBundleV11 {
  const supplyGate = args.supplyGate ?? evaluateConstructorSupplyGateV11({
    contract: args.retrievalContract,
    retrieval: args.retrieval,
  });

  const requirementPoolRefs = args.retrieval.requirementPools.map((pool) => ({
    requirementId: pool.requirementId,
    primaryRole: pool.primaryRole,
    requestedCount: pool.requestedCount,
    candidateOracleIds: pool.oracleIds,
    seedOracleIds: pool.seedOracleIds,
  }));

  const landPoolPayload = {
    targetCount: args.retrieval.landPool.targetCount,
    basicForestSlots: args.retrieval.landPool.basicForestSlots,
    basicSwampSlots: args.retrieval.landPool.basicSwampSlots,
    entries: args.retrieval.landPool.entries.map((e) => ({
      name: e.name,
      oracleId: e.oracleId,
      isBasic: e.isBasic,
      maxCopies: e.maxCopies,
      category: e.category,
      bounce: e.bounce,
      priceUsd: e.priceUsd,
    })),
    nonBasicOracleIds: args.retrieval.landPool.nonBasicOracleIds,
  };

  const referencedOracleIds = new Set<string>();
  for (const pool of args.retrieval.requirementPools) {
    for (const oracleId of pool.oracleIds) referencedOracleIds.add(oracleId);
  }
  for (const oracleId of args.retrieval.landPool.nonBasicOracleIds) {
    referencedOracleIds.add(oracleId);
  }

  const eligibleRequirementPoolsByOracleId = new Map<string, string[]>();
  for (const pool of args.retrieval.requirementPools) {
    for (const oracleId of pool.oracleIds) {
      const existing = eligibleRequirementPoolsByOracleId.get(oracleId) ?? [];
      if (!existing.includes(pool.requirementId)) {
        existing.push(pool.requirementId);
      }
      eligibleRequirementPoolsByOracleId.set(oracleId, existing);
    }
  }

  const promptDictionary = Object.fromEntries(
    [...referencedOracleIds]
      .filter((id) => args.retrieval.candidateDictionary[id])
      .sort((a, b) => a.localeCompare(b))
      .map((id) => {
        const facts = args.retrieval.candidateDictionary[id]!;
        return [
          id,
          {
            name: facts.name,
            fitOption:facts.fitPick,
            manaValue: facts.manaValue,
            manaCost:facts.manaCost,
            producedMana:facts.producedMana?.length?facts.producedMana:undefined,
            printedPower: facts.printedPower,
            printedToughness: facts.printedToughness,
            priceUsd: facts.priceUsd,
            typeLine: facts.typeLine,
            colorIdentity: facts.colorIdentity,
            oracleText: facts.oracleText.slice(0, CONSTRUCTOR_CANDIDATE_ORACLE_TEXT_MAX_V111),
            semanticOracle: facts.semanticOracle,
            supplementaryInferredFunctions: facts.semanticFunctions,
            eligibleRequirementPools: eligibleRequirementPoolsByOracleId.get(id) ?? [],
            commanderLegal: facts.commanderLegal,
            isLand: facts.isLand,
          },
        ];
      }),
  );

  const commanderSemanticOracle =
    getSemanticOracleFactsForOracleId(args.commander.oracleId) ??
    args.retrieval.candidateDictionary[args.commander.oracleId]?.semanticOracle ??
    null;

  const menu=[args.commander,...[...referencedOracleIds].map(id=>args.retrieval.candidateDictionary[id]).filter(Boolean)];
  const signals=menu.map(signalCard);
  const goal = landGoal(args.retrievalContract,args.commander);
  const fuel = engineEvidence(menu,args.commander.colorIdentity,goal.landfall);
  const landLinks = (fuel.landEngine?.fetches ?? []).slice(0,2).flatMap(fetch=>{
    const replay=fuel.landEngine?.landRecovery[0];
    return replay && signals[0].uses.has("landfall") ? [{
      cards:[replay,fetch,args.commander.name],events:["land replay","landfall"],
      clause:"Recover or replay the spent search land. Check land plays, legal search targets, activation and trigger timing."
    }]:[];
  });
  const hypotheses=signals.flatMap(p=>p.relays.flatMap(r=>{
    const start=signals.find(c=>c!==p&&c.makes.has(r.input));
    const end=signals.find(c=>c!==start&&c!==p&&c.uses.has(r.output));
    return start&&end?[{cards:[start.name,p.name,end.name],events:[r.input,r.output],clause:r.clause.slice(0,180)}]:[];
  })).sort((a,b)=>Number(b.cards.includes(args.commander.name))-Number(a.cards.includes(args.commander.name))).slice(0,5);
  const userPayload = {
    mapEvidence:{...fuel,requestedFetches:goal.requestedFetches,hypotheses:[...landLinks,...hypotheses],observed:observed.filter(s=>s.names.every(n=>menu.some(c=>c.name===n))),
      candidateFinishes: winningLines(menu, [args.commander.name]).slice(0, 3)
        .map(({ names, title, steps, caveat }) => ({ names, title, steps, caveat })),
      finishGuidance: "These lines are possible from the menu. Prefer a complete line fitting the plan, budget, bracket and combo restrictions. Verify the commander role, prerequisites and mana. Only describe a finish if every required card is selected. State its limits and distinguish one opponent from the entire table.",
      instruction:"Place trigger doublers in payoff or multiplier slots rather than assigning them to the action they multiply. Validate inferred sequences against actual rules, costs, timing, and the requested game plan. Discard invalid links. Preserve useful bridges with redundant enablers, and explain the play in whyInThisDeck. Confirm full coverage after removing the commander. Never select cards solely because they form a pair."},
    task: "Construct exact 99-card Commander library",
    fitSelection:args.architectRawPlan.fitPolicy? "Follow architectRawPlan.fitPolicy. Compare fitOption evidence within eligible roles. Explain meaningful choices in whyInThisDeck. A print is optional and unpriced. Never cut mandatory support to chase a proposed illustration.":undefined,
    openingAccess: {
      draw: "At least two lands and one early ramp card among nine from this proposed 99. Count distinct slots. Conditional on neither mulligans nor tutors. Check mana colors and restrictions separately.",
      landCount:args.retrievalContract.landSlotsRequired,
      examples:[6,8,10,12,14].map(ramp=>({ramp,percent:landAndRamp(99,args.retrievalContract.landSlotsRequired,ramp)})),
      instruction:"For expensive commanders, compare early ramp density to the odds here before spending slots on expensive follow-ups. Count only ramp you can actually use by turn two, not combat or commander-dependent mana. Retain cheap interaction and sufficient eligible triggers. These are scenarios, not quotas."
    },
    retrievalEvidence: {
      requirementPoolMembership: "This card may satisfy this requirement.",
      semanticOracle: "This is what the card functionally does.",
      canonicalOracleTruth: "This is what the card legally says and is.",
      rule: "Use all three. Pool membership is not proof of strategic fitness.",
    },
    evidenceHierarchy: {
      eligibleRequirementPools: "This card may satisfy this requirement.",
      semanticOracle: "This is what the card functionally does.",
      canonicalOracleTruth: "This is what the card legally says and is.",
      constructorJudgment:
        "Among cards that genuinely perform the required function, choose the ones that make the entire 99 stronger.",
    },
    userSemanticPreferences: userSemanticPreferencesForPromptV111(args.userSemanticPreferences),
    commander: {
      name: args.commander.name,
      oracleId: args.commander.oracleId,
      typeLine: args.commander.typeLine,
      manaCost: args.commander.manaCost,
      printedPower: args.commander.printedPower,
      printedToughness: args.commander.printedToughness,
      colorIdentity: args.commander.colorIdentity,
      manaValue: args.commander.manaValue,
      oracleText: args.commander.oracleText,
      semanticOracle: commanderSemanticOracle,
      supplementaryInferredFunctions: args.commander.semanticFunctions,
    },
    bracket: args.bracket,
    playerIntent: {
      playstyle: args.playstyle?.trim() || null,
      deckTheme: args.deckTheme?.trim() || null,
      winPreference: args.winPreference?.trim() || null,
      commanderStyle: args.commanderStyle?.trim() || null,
      deckPreferences: args.deckPreferences?.trim() || null,
      userSemanticPreferences: userSemanticPreferencesForPromptV111(args.userSemanticPreferences),
    },
    architectRawPlan: args.architectRawPlan,
    retrievalContractSummary: {
      strategicThesis: args.retrievalContract.strategicThesis,
      earlyGamePlan: args.retrievalContract.earlyGamePlan,
      midGamePlan: args.retrievalContract.midGamePlan,
      lateGamePlan: args.retrievalContract.lateGamePlan,
      winLines: args.retrievalContract.winLines,
      nonlandSlotsRequired: args.retrievalContract.nonlandSlotsRequired,
      landSlotsRequired: args.retrievalContract.landSlotsRequired,
      cardRequirements: args.retrievalContract.cardRequirements,
      comboAndPowerGuardrails: args.retrievalContract.comboAndPowerGuardrails,
      retrievalRules: args.retrievalContract.retrievalRules,
    },
    candidateDictionary: promptDictionary,
    requirementPools: requirementPoolRefs,
    landPool: landPoolPayload,
    manaInstructions:"After choosing spells, count the actual colored symbols by turn. Reserve early untapped sources for the first colored ramp payments and repeat symbols. Keep a legal target for each fetch and each land-search spell. Do not count a filter as a first source, a tapped land on the turn it enters, or one dual twice for the same spell. Revisit the most demanding spell if the affordable land pool cannot support it.",
    supplyGate,
    constraints: {
      librarySize: 99,
      singletonNonlands: true,
      singletonNonBasicLands: true,
      basicLandCopiesAllowed: true,
      assignEachNonlandToExactlyOnePrimaryArchitectRequirement: true,
      requirementSlotSum: args.retrievalContract.nonlandSlotsRequired,
      landCountTarget: args.retrievalContract.landSlotsRequired,
    },
  };

  return {
    systemPrompt: SOL_DIRECTED_CONSTRUCTOR_SYSTEM_V1_1,
    userPrompt: JSON.stringify(userPayload),
    architectRawPlan: args.architectRawPlan,
    retrievalContract: args.retrievalContract,
    candidateDictionary: args.retrieval.candidateDictionary,
    requirementPools: args.retrieval.requirementPools,
    landPool: args.retrieval.landPool,
    supplyGate,
  };
}

export function acceptanceTestConstructorInputV11(args: {
  bundle: ConstructorInputBundleV11;
  retrieval: RetrievalResultV11;
}): ConstructorInputAcceptanceV11 {
  const failures: string[] = [];
  const contract = args.bundle.retrievalContract;
  const checks: Record<string, boolean> = {};

  checks.strategicThesisNonempty = contract.strategicThesis.trim().length > 0;
  checks.earlyGamePlanNonempty = contract.earlyGamePlan.length > 0;
  checks.midGamePlanNonempty = contract.midGamePlan.length > 0;
  checks.lateGamePlanNonempty = contract.lateGamePlan.length > 0;
  checks.winLinesNonempty = contract.winLines.length > 0;

  const requirementIds = contract.cardRequirements.map((r) => r.requirementId);
  checks.realNamedRequirementIds =
    requirementIds.length > 0 && new Set(requirementIds).size===requirementIds.length &&
    !requirementIds.some((id) => !id.trim() || /^req-\d+$/.test(id));

  const nonlandSum = contract.cardRequirements.reduce((s, r) => s + r.requestedCount, 0);
  checks.requirementCountsMatchPlan = nonlandSum === contract.nonlandSlotsRequired;
  checks.librarySize99 = contract.nonlandSlotsRequired + contract.landSlotsRequired === 99;

  checks.guardrailsPreserved =
    Object.keys(contract.comboAndPowerGuardrails).length > 0 &&
    Array.isArray(contract.comboAndPowerGuardrails.prohibitedCards);

  checks.candidateUnionCoversLibrary = args.retrieval.uniqueNonlandCount >= contract.nonlandSlotsRequired;

  const poolPayload = JSON.parse(args.bundle.userPrompt).requirementPools as Array<{
    candidateOracleIds: string[];
  }>;
  const serialized = args.bundle.userPrompt;
  const dictionaryCount = Object.keys(args.retrieval.candidateDictionary).length;
  checks.noRepeatedFullCandidateObjectsAcrossPools =
    serialized.includes('"candidateDictionary"') &&
    poolPayload.every((p) => Array.isArray(p.candidateOracleIds) && p.candidateOracleIds.every((id) => typeof id === "string"));

  const landPool = args.retrieval.landPool;
  checks.landPoolFitsPlan = landPool.targetCount === contract.landSlotsRequired &&
    landPool.entries.reduce((total,e)=>total+e.maxCopies,0)>=contract.landSlotsRequired;
  checks.nonbasicPoolResolved = landPool.nonBasicOracleIds.every(id=>
    landPool.entries.some(entry=>entry.oracleId===id && !entry.isBasic && entry.resolved));

  checks.supplyGatePass = args.bundle.supplyGate.pass;
  checks.dictionaryNotEmpty = dictionaryCount > 0;

  const parsedPayload = JSON.parse(args.bundle.userPrompt) as {
    evidenceHierarchy?: Record<string, string>;
    candidateDictionary?: Record<
      string,
      {
        semanticOracle?: unknown;
        eligibleRequirementPools?: string[];
        supplementaryInferredFunctions?: string[];
      }
    >;
  };
  checks.evidenceHierarchyPresent =
    typeof parsedPayload.evidenceHierarchy?.semanticOracle === "string" &&
    typeof parsedPayload.evidenceHierarchy?.eligibleRequirementPools === "string";
  const dictionaryEntries = Object.values(parsedPayload.candidateDictionary ?? {});
  checks.candidateDictionaryHasSemanticOracleFields =
    dictionaryEntries.length > 0 &&
    dictionaryEntries.every(
      (entry) =>
        "semanticOracle" in entry &&
        Array.isArray(entry.eligibleRequirementPools) &&
        Array.isArray(entry.supplementaryInferredFunctions),
    );
  checks.someCandidatesHaveSemanticOracle =
    dictionaryEntries.some((entry) => entry.semanticOracle != null);

  for (const [key, ok] of Object.entries(checks)) {
    if (!ok) failures.push(`check failed: ${key}`);
  }

  return { pass: failures.length === 0, failures, checks };
}
