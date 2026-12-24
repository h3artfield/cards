import type { DeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import { buildManaEvidence, manaSwapRisk } from "./professor-build-mana";
import {drawComparison,functionsOf,candidateEvidence,decisionEvidence,playerBrief,screenChange} from "./professor-decision";
import {assignImportedCardRequirementV111} from "./professor-imported-optimize-plan-v1-1-1";
import {associations} from "../semantic-visualization/associations-server";
import {packageAudit} from "../semantic-visualization/access";
import {basicTargetPressure,engineEvidence,findLandFuel,landGoal} from "./professor-engine-evidence";
import {professorBrief} from "../professor-deck-editor/bulletins-server";
/**
 * Sol-directed deck Critic — post-construction refinement via candidate-pool swaps.
 */
import { PROFESSOR_PREDICTIVE_LAYER_PROMPT_CLAUSE } from "./professor-predictive-layer-boundary-v1";
import { callHeadProfessorJsonV48 } from "./professor-head-professor-caller-v4-8-v1";
import type { SolDirectedAgentFeedV111 } from "./professor-sol-directed-build-activity-v1-1-1";
import {
  formatAgentPromptOutForFeed,
  formatAgentSystemOutForFeed,
  formatCriticResponseInForFeed,
} from "./professor-sol-directed-build-activity-v1-1-1";
import { solDirectedModelCallOptions } from "./professor-sol-directed-model-config-v1-1-1";
import { createModelTelemetryCollector } from "./professor-model-telemetry-v4-15-1-v1";
import { normalizeCardNameForMatch } from "./professor-card-name-match-client-v4-15-1-v1";
import type { CommanderBlueprintV417 } from "./professor-brew-blueprint-v4-17-v1";
import type { SolDirectedModelCallRecordV1 } from "./professor-sol-directed-types-v1";
import type {
  ArchitectRawPlanV11,
  CanonicalCardFactsV11,
  LandPoolV11,
  RetrievalContractV11,
  SolDirectedConstructedDeckV11,
  SolDirectedSelectedNonlandV11,
} from "./professor-sol-directed-types-v1-1";
import type { SemanticRoleAuditFlagV111 } from "./professor-semantic-role-audit-v1-1-1";
import {
  userSemanticPreferencesForPromptV111,
  type UserSemanticPreferencesV111,
} from "./professor-user-semantic-preferences-v1-1-1";

export const PROFESSOR_SOL_DIRECTED_CRITIC_V1_1_1_VERSION = "professor-sol-directed-critic-v1-1-1";

const MAX_PRIMARY_CRITIC_SWAPS = 12;
const MAX_REPAIR_CRITIC_SWAPS = 16;

export type SolDirectedCriticSwapV111 = {
  cut: string;
  add: string;
  reason: string;
};

export type SolDirectedCriticVerdictV111 = {
  summary: string;
  proposedSwaps: SolDirectedCriticSwapV111[];
  appliedSwaps: SolDirectedCriticSwapV111[];
  rejectedSwaps: Array<{ swap: SolDirectedCriticSwapV111; reason: string }>;
};

const CRITIC_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string" },
    swaps: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          cut: { type: "string" },
          add: { type: "string" },
          reason: { type: "string" },
        },
        required: ["cut", "add", "reason"],
      },
    },
  },
  required: ["summary", "swaps"],
} as const;

const CRITIC_SYSTEM_V111 = `You are GPT-5.6 Luna Deck Critic for Commander — the final optimization pass BEFORE a Head Professor grades this deck for a paying customer.

You receive the constructed library and strategic contract. Improve how the deck plays for the player's requested table. Check the actual abilities and numbers in engineEvidence. Protect scarce trigger sources. For each acceleration swap compare how the deck develops before the commander and after it. Respect separate land, nonland and combined costs. Do not replace a working engine with generic efficiency.

Think like a senior Commander brewer doing a pre-ship audit. The next step is grading; your swaps are the last chance to make the deck great.

For each scarce effect at risk, compare the deck after the proposed cut with at least one alternative cut. Check mapAccess.roleTradeoffs. If replacing an irreplaceable multiplier, explain why its lost output is worth the slot. A redundant effect with a cleaner role label can still weaken the list.
Before selecting cards, check the player's constraints against the commander’s actual trigger. If the request removes its normal enablers, explain the lost payoff and the commander-change option. Never silently solve a creature-type conflict by changing types. If the player explicitly keeps the commander despite a mismatch, respect the requested theme and use a win condition that works independently.
Separate casting a spell, copying a spell, and a permanent entering. A copied spell usually was never cast. Do not count an artifact spell copy toward an artifact-cast trigger. Count how many naturally eligible follow-ups remain after ramping, then check if one can be paid for on the next turn while holding interaction. Count mana from the actual colors and timing. Do not replace low-cost interaction or land drops with late ramp to improve a role total.
MANDATORY AUDIT — fix via swaps when gaps exist:
1. Requirement-slot honesty: Each card's primaryArchitectRequirement must match what the card ACTUALLY does (Oracle-level function). Cut misallocated engines/payoffs labeled as protection, ramp, donation, interaction, etc. Add in-pool cards that genuinely fill that slot.
2. Package density: Architect cardRequirements must be met with REAL fulfillers, not cards that only tangentially relate or were mis-tagged by Constructor.
3. Commander + thesis fit: Cut cards that don't advance the commander, strategicThesis, or winLines even if they are generically powerful.
4. Bracket fit: check intended experience, prohibited combinations, remaining costs and whether the plan can close across the whole table. Do not fill optional power slots just to hit a limit.
5. Structural holes: Ramp, draw, interaction, protection, recursion, win-con density — fill clear gaps from allowedCandidates.
6. Player intent: Honor deckPreferences, playstyle, deckTheme, winPreference, commanderStyle, comboAndPowerGuardrails, and optional userSemanticPreferences (soft prefer/avoid — not hard requirements).
7. Semantic Oracle audit: Review semanticRoleAuditFlags first. Those are suspected functional misallocations (the assigned role does not match what Semantic Oracle says the card does). Confirm against Oracle text and Semantic Oracle, then swap if the card does not actually perform the assigned function. A flag is not automatic proof and must not auto-replace a card.

SWAP DISCIPLINE:
- Swap nonlands for exact names from allowedCandidates. Swap lands only for exact names from allowedLandNames. Never change total land count.
- Check actual legal fetch targets and cheap colors. If land entries drive the deck, preserve burst and replay access. Never infer additional entries from ordinary mana fixing.
- Use up to 12 swaps when the audit finds multiple fixes — customer-ready beats conservative tuning
- Preserve the Architect's core win architecture and winLines; optimize execution, do not pivot strategy
- Prioritize misallocation fixes and package gaps over minor lateral upgrades

Success criterion: After your swaps, a Head Professor should grade CONSTRUCTION_SUCCESS or OPTIONAL_REFINEMENT with no required package corrections — only optional tweaks at most.

${PROFESSOR_PREDICTIVE_LAYER_PROMPT_CLAUSE}`;

const OPTIMIZE_EXISTING_CRITIC_SYSTEM_V111 = `You are GPT-5.6 Luna Deck Critic for Commander — optimizing a customer's ALREADY BUILT list.

Before selecting cards, check the player's constraints against the commander’s actual trigger. If the request removes its normal enablers, explain the lost payoff and the commander-change option. Never silently solve a creature-type conflict by changing types. If the player explicitly keeps the commander despite a mismatch, respect the requested theme and use a win condition that works independently.
Separate casting a spell, copying a spell, and a permanent entering. A copied spell usually was never cast. Do not count an artifact spell copy toward an artifact-cast trigger. Count how many naturally eligible follow-ups remain after ramping, then check if one can be paid for on the next turn while holding interaction. Count mana from the actual colors and timing. Do not replace low-cost interaction or land drops with late ramp to improve a role total.
This is not a Constructor draft. The customer imported a finished deck they want improved, not replaced. Keep the deck recognizable.

Your job:
1. Honor Bracket, playstyle, deckTheme, winPreference, commanderStyle, and deckPreferences.
2. Cut obvious misses: off-strategy cards, underpowered stand-ins, or holes in ramp / draw / interaction / protection.
3. Add only exact names from allowedCandidates.
4. Make the smallest effective change. Respect requestScope.limit. Never fill a quota. A request for a specific exchange means that one exchange alone.
5. Do not pivot the archetype or invent a new win condition unless the current one is illegal for the Bracket.
6. Lands are out of scope in this pass unless a repair context explicitly requires a land fix.

Success: the customer should still recognize their deck, with a tighter, better-executing version of the same plan.

${PROFESSOR_PREDICTIVE_LAYER_PROMPT_CLAUSE}`;

const REPAIR_CRITIC_SYSTEM_V111 = `You are GPT-5.6 Luna Deck Repair Critic for Commander.

The Head Professor graded this deck and listed REQUIRED fixes. Your job is to apply those fixes as concrete cut/add swaps — not describe them in prose.

This applies for CONSTRUCTION_DEFECT and for OPTIONAL_REFINEMENT when requiredChanges call out package misallocations, missing ETB creatures, missing ramp, wrong role tags, or similar structural gaps.

Prioritize in order:
1. Every requiredChange from Head Professor (translate each into one or more cut/add swaps)
2. Replace or cut offPlanCards when a better in-pool alternative exists
3. Fix strategic gaps called out in the Professor summary (mana, interaction, win paths, package density)

Rules:
- Every ADD must be an exact card name from allowedCandidates OR allowedLandNames
- Every CUT must be a card currently in the deck (nonland list OR lands list)
- Land swaps: cut/add one land copy at a time; ADD land must be in allowedLandNames
- Propose up to 16 swaps focused on required fixes (nonland and land combined). Use the full budget when Professor listed multiple package repairs.
- Preserve the architect's core win architecture unless a requiredChange explicitly demands otherwise
- Do not leave required package gaps unfixed when an in-pool card satisfies the requirement
- Never reverse an earlier repair pass: do not ADD a name in headProfessorRepair.previouslyCutNames, and do not CUT a name in headProfessorRepair.previouslyAddedNames. Those swaps are rejected. If you believe an earlier pass was wrong, say so in the summary instead of undoing it`;

export type SolDirectedCriticRepairContextV111 = {
  requiredChanges: string[];
  offPlanCards: string[];
  professorSummary: string;
  priorGrade: string;
  classification: string;
  /**
   * Names earlier repair passes already cut. Re-adding one undoes prior work,
   * so these are rejected at apply time — listing them here keeps the model
   * from spending its swap budget on swaps that cannot land.
   */
  previouslyCutNames?: string[];
  /** Names earlier repair passes already added. Cutting one undoes prior work. */
  previouslyAddedNames?: string[];
};

function findCandidateByName(
  name: string,
  dictionary: Record<string, CanonicalCardFactsV11>,
): CanonicalCardFactsV11 | null {
  const key = normalizeCardNameForMatch(name);
  return (
    Object.values(dictionary).find((facts) => normalizeCardNameForMatch(facts.name) === key) ?? null
  );
}

function cloneDeck(deck: SolDirectedConstructedDeckV11): SolDirectedConstructedDeckV11 {
  return {
    ...deck,
    lands: deck.lands.map((land) => ({ ...land })),
    nonlands: deck.nonlands.map((card) => ({ ...card })),
    primaryWinPaths: [...deck.primaryWinPaths],
    secondaryWinPaths: [...deck.secondaryWinPaths],
    structuralNecessities: [...deck.structuralNecessities],
    replaceableFlex: [...deck.replaceableFlex],
  };
}

function applySingleLandSwap(args: {
  deck: SolDirectedConstructedDeckV11;
  swap: SolDirectedCriticSwapV111;
  landPool: LandPoolV11;
}): { ok: true; deck: SolDirectedConstructedDeckV11 } | { ok: false; reason: string } {
  const cutKey = normalizeCardNameForMatch(args.swap.cut);
  const landRow = args.deck.lands.find((land) => normalizeCardNameForMatch(land.name) === cutKey);
  if (!landRow || landRow.copies <= 0) return { ok: false, reason: `CUT_LAND_NOT_IN_DECK:${args.swap.cut}` };

  const addEntry = args.landPool.entries.find(
    (entry) => normalizeCardNameForMatch(entry.name) === normalizeCardNameForMatch(args.swap.add),
  );
  if (!addEntry) return { ok: false, reason: `ADD_NOT_IN_LAND_POOL:${args.swap.add}` };

  const addRow = args.deck.lands.find(
    (land) => normalizeCardNameForMatch(land.name) === normalizeCardNameForMatch(addEntry.name),
  );
  const currentAddCopies = addRow?.copies ?? 0;
  if (currentAddCopies >= addEntry.maxCopies) {
    return { ok: false, reason: `ADD_LAND_AT_MAX_COPIES:${args.swap.add}` };
  }

  const next = cloneDeck(args.deck);
  const cutTarget = next.lands.find((land) => normalizeCardNameForMatch(land.name) === cutKey)!;
  cutTarget.copies -= 1;
  next.lands = next.lands.filter((land) => land.copies > 0);

  const addTarget = next.lands.find(
    (land) => normalizeCardNameForMatch(land.name) === normalizeCardNameForMatch(addEntry.name),
  );
  if (addTarget) addTarget.copies += 1;
  else next.lands.push({ name: addEntry.name, copies: 1 });

  next.landCount = next.lands.reduce((sum, land) => sum + land.copies, 0);
  return { ok: true, deck: next };
}

function applySingleSwap(args: {
  deck: SolDirectedConstructedDeckV11;
  swap: SolDirectedCriticSwapV111;
  candidateDictionary: Record<string, CanonicalCardFactsV11>;
  landPool?: LandPoolV11;
  allowLandSwaps?: boolean;
  blockedAddKeys?: ReadonlySet<string>;
  protectedCutKeys?: ReadonlySet<string>;
}): { ok: true; deck: SolDirectedConstructedDeckV11 } | { ok: false; reason: string } {
  const cutKey = normalizeCardNameForMatch(args.swap.cut);

  // Repair passes grade independently, so a later pass will happily undo an
  // earlier one and burn the pass making no net change. Refuse the reversal.
  if (args.blockedAddKeys?.has(normalizeCardNameForMatch(args.swap.add))) {
    return { ok: false, reason: `ADD_REVERSES_EARLIER_CUT:${args.swap.add}` };
  }
  if (args.protectedCutKeys?.has(cutKey)) {
    return { ok: false, reason: `CUT_REVERSES_EARLIER_ADD:${args.swap.cut}` };
  }
  const cutIndex = args.deck.nonlands.findIndex(
    (card) => normalizeCardNameForMatch(card.name) === cutKey,
  );
  if (cutIndex < 0) {
    if (args.allowLandSwaps && args.landPool) {
      return applySingleLandSwap({ deck: args.deck, swap: args.swap, landPool: args.landPool });
    }
    return { ok: false, reason: `CUT_NOT_IN_DECK:${args.swap.cut}` };
  }

  const addFacts = findCandidateByName(args.swap.add, args.candidateDictionary);
  if (!addFacts) return { ok: false, reason: `ADD_NOT_IN_CANDIDATE_POOL:${args.swap.add}` };
  if (addFacts.isLand) return { ok: false, reason: `ADD_IS_LAND:${args.swap.add}` };

  const alreadyPresent = args.deck.nonlands.some(
    (card) => normalizeCardNameForMatch(card.name) === normalizeCardNameForMatch(addFacts.name),
  );
  if (alreadyPresent) return { ok: false, reason: `ADD_ALREADY_IN_DECK:${args.swap.add}` };

  const cutCard = args.deck.nonlands[cutIndex]!;
  const assigned=assignImportedCardRequirementV111(addFacts);
  const replacement: SolDirectedSelectedNonlandV11 = {
    oracleId: addFacts.oracleId,
    name: addFacts.name,
    typeLine: addFacts.typeLine,
    primaryArchitectRequirement: cutCard.primaryArchitectRequirement,
    primaryRole: assigned.primaryRole,
    secondaryRoles: addFacts.semanticFunctions,
    packageMembership: [],
    whyInThisDeck: args.swap.reason,
    structuralNecessity: cutCard.structuralNecessity,
  };

  const next = cloneDeck(args.deck);
  next.nonlands[cutIndex] = replacement;
  return { ok: true, deck: next };
}

export function applySolDirectedCriticSwapsV111(args: {
  catalog?:DeckResolutionCatalog;
  deck: SolDirectedConstructedDeckV11;
  swaps: SolDirectedCriticSwapV111[];
  candidateDictionary: Record<string, CanonicalCardFactsV11>;
  landPool?: LandPoolV11;
  allowLandSwaps?: boolean;
  maxSwaps?: number;
  decision?:{text?:string;bracket:number;review:boolean;repair?:boolean;landfall?:boolean};
  /** Names an earlier repair pass cut — adding them back is refused. */
  blockedAddNames?: readonly string[];
  /** Names an earlier repair pass added — cutting them is refused. */
  protectedCutNames?: readonly string[];
}): {
  deck: SolDirectedConstructedDeckV11;
  appliedSwaps: SolDirectedCriticSwapV111[];
  rejectedSwaps: Array<{ swap: SolDirectedCriticSwapV111; reason: string }>;
} {
  let deck = cloneDeck(args.deck);
  const appliedSwaps: SolDirectedCriticSwapV111[] = [];
  const rejectedSwaps: Array<{ swap: SolDirectedCriticSwapV111; reason: string }> = [];

  const blockedAddKeys = new Set((args.blockedAddNames ?? []).map(normalizeCardNameForMatch));
  const protectedCutKeys = new Set((args.protectedCutNames ?? []).map(normalizeCardNameForMatch));

  const policy=args.decision;
  const brief=playerBrief(policy?.text);
  const scoped=policy?.review&&!policy.repair;
  const cap=scoped?Math.min(brief.limit??Infinity,args.maxSwaps??MAX_PRIMARY_CRITIC_SWAPS):args.maxSwaps??MAX_PRIMARY_CRITIC_SWAPS;
  const evaluate=(before:SolDirectedConstructedDeckV11,swap:SolDirectedCriticSwapV111):{deck?:SolDirectedConstructedDeckV11;reason?:string;pickReason?:string;reject?:string;rank:number}=>{
    const result=applySingleSwap({
      deck:before,
      swap,
      candidateDictionary: args.candidateDictionary,
      landPool: args.landPool,
      allowLandSwaps: args.allowLandSwaps,
      blockedAddKeys,
      protectedCutKeys,
    });
    if(!result.ok)return {reject:result.reason,rank:0};
    if(args.landPool && before.lands.some(c=>c.name===swap.cut)){
      const lookup=new Map(Object.values(args.candidateDictionary).filter(c=>c.isLand).map(c=>[c.name,c]));
      const pressure=(deck:SolDirectedConstructedDeckV11)=>basicTargetPressure(deck.lands,args.landPool!.entries,lookup);
      const prior=pressure(before), next=pressure(result.deck);
      if(next.noPrintedTarget.length>prior.noPrintedTarget.length)return {reject:"UNUSABLE_FETCH_LAND",rank:0};
      if(next.deficit>prior.deficit)return {reject:"DEPLETES_BASIC_FETCH_TARGETS",rank:0};
    }
    if(args.catalog && !brief.named){
      const reject=manaSwapRisk(before,result.deck,args.catalog,swap);
      if(reject)return {reject,rank:0};
    }
    if(!policy)return {deck:result.deck,reason:swap.reason,rank:0};
    const audit=screenChange({...policy,original:args.deck,before,after:result.deck,swap,dict:args.candidateDictionary});
    return {deck:result.deck,...audit};
  };
  const choices=args.swaps.slice(0,args.maxSwaps??MAX_PRIMARY_CRITIC_SWAPS).map(swap=>({swap,rank:scoped?evaluate(args.deck,swap).rank:0}));
  if(scoped)choices.sort((a,b)=>b.rank-a.rank);
  for(const {swap} of choices){
    const result=evaluate(deck,swap);
    if(result.reject||!result.deck||appliedSwaps.length>=cap){
      rejectedSwaps.push({swap,reason:result.reject??"PLAYER_SCOPE_LIMIT"});continue;
    }
    deck=result.deck;
    const reason=result.reason??swap.reason;
    const incoming=deck.nonlands.find(c=>c.name===swap.add);
    if(incoming&&policy){
      // The comparison includes the previous card's abilities. Keep it in
      // the swap history, never in the incoming card's permanent role note.
      incoming.whyInThisDeck=result.pickReason?incoming.primaryRole+" — "+result.pickReason:reason;
      if(scoped)incoming.primaryArchitectRequirement=assignImportedCardRequirementV111(args.candidateDictionary[incoming.oracleId]).requirementId;
    }
    appliedSwaps.push({...swap,reason});
  }
  return { deck, appliedSwaps, rejectedSwaps };
}

export async function runSolDirectedCriticV111(args: {
  catalog?:DeckResolutionCatalog;
  deck: SolDirectedConstructedDeckV11;
  architectRawPlan: ArchitectRawPlanV11;
  retrievalContract: RetrievalContractV11;
  candidateDictionary: Record<string, CanonicalCardFactsV11>;
  commander: CommanderBlueprintV417;
  bracket: number;
  playstyle: string;
  deckTheme?: string;
  winPreference?: string;
  commanderStyle: string;
  deckPreferences?: string;
  userSemanticPreferences?: UserSemanticPreferencesV111 | null;
  semanticRoleAuditFlags?: SemanticRoleAuditFlagV111[];
  repairContext?: SolDirectedCriticRepairContextV111;
  landPool?: LandPoolV11;
  maxSwaps?: number;
  optimizeExistingList?: boolean;
  onFeed?: SolDirectedAgentFeedV111;
}): Promise<{
  verdict: SolDirectedCriticVerdictV111;
  refinedDeck: SolDirectedConstructedDeckV11;
  record: SolDirectedModelCallRecordV1;
}> {
  const brief=playerBrief(args.deckPreferences);
  const role=args.optimizeExistingList&&!args.repairContext&&!brief.named?brief.role:undefined;
  const used=new Set(args.deck.nonlands.map(c=>c.oracleId));
  // For focused reviews, send exactly the cards the role gate can accept. Keep
  // the original dictionary available for background evidence and cut checks.
  const allowedCandidates = Object.values(args.candidateDictionary)
    .filter(c=>!c.isLand&&c.commanderLegal&&!used.has(c.oracleId)&&c.oracleId!==args.commander.oracleId&&(!role||functionsOf(c)[role]))
    .map((facts) => facts.name)
    .sort((a, b) => a.localeCompare(b));

  const isRepair = Boolean(args.repairContext);
  const systemPrompt = isRepair
    ? REPAIR_CRITIC_SYSTEM_V111
    : args.optimizeExistingList
      ? OPTIMIZE_EXISTING_CRITIC_SYSTEM_V111
      : CRITIC_SYSTEM_V111;
  const maxSwaps =
    args.maxSwaps ?? (isRepair ? MAX_REPAIR_CRITIC_SWAPS : MAX_PRIMARY_CRITIC_SWAPS);

  const allowedLandNames = (args.landPool?.entries ?? [])
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const partners=associations(args.deck.nonlands.map(c=>c.name),new Set(allowedCandidates));
  const goal=landGoal(args.retrievalContract,args.commander);
  const fuel=goal.landfall?findLandFuel(Object.values(args.candidateDictionary).filter(c=>!c.isLand&&!used.has(c.oracleId))).map(c=>c.name):[];
  const options=candidateEvidence(args.deck,args.candidateDictionary,args.deckPreferences,[...partners.map(p=>p.b),...fuel]);
  const byName=new Map(Object.values(args.candidateDictionary).map(c=>[c.name,c]));
  const current = [args.commander,...args.deck.nonlands.map(c=>args.candidateDictionary[c.oracleId]),...args.deck.lands.map(c=>byName.get(c.name))].filter(c=>!!c);
  const landSwaps=isRepair||!args.optimizeExistingList;
  const visiblePrices=Object.fromEntries([...current.map(c=>c.name),...options.map(c=>String(c[0])),...allowedLandNames]
    .filter(n=>byName.get(n)?.priceUsd!=null).map(n=>[n,byName.get(n)?.priceUsd]));
  for(const land of args.landPool?.entries??[])if(land.priceUsd!=null)visiblePrices[land.name]=land.priceUsd;
  const {deckFitEvidence}=await import("./build-fit-server");
  const userPrompt = JSON.stringify(
    {
      fitReview:deckFitEvidence(args.architectRawPlan,args.deck,current,args.deckPreferences),
      fitAlternatives:options.flatMap(([name])=>{
        const fit=byName.get(String(name))?.fitPick;
        return fit?[{name,...fit}]:[];
      }),
      engineEvidence:engineEvidence(current,args.commander.colorIdentity,goal.landfall,args.deck),
      manaEvidence:args.catalog?buildManaEvidence(args.deck,args.catalog):undefined,
      manaRule:"Before each swap compare early colored sources, repeated symbols, commander timing, ramp that can actually be cast and the fetch targets that survive. Reject a worse curve disguised as theme or recovery unless the player explicitly requests that trade.",
      requestedFetches:goal.requestedFetches,
      basicSearchCoverage:args.landPool?basicTargetPressure(args.deck.lands,args.landPool.entries,byName):undefined,
      candidateCosts:Object.fromEntries(options.map(([name])=>[name,byName.get(String(name))?.manaCost])),
      pricesUsd:visiblePrices,
      landFunctions:args.landPool?.entries.filter(e=>e.category==="fetch"||e.bounce).map(e=>[e.name,e.bounce?"bounce":"fetch",byName.get(e.name)?.oracleText]),
      evidence:decisionEvidence(args.deck,args.candidateDictionary),
      requestScope:args.optimizeExistingList&&!isRepair?brief:undefined,
      examplesWithRules:options,
      decisionRule:"First test the player's request against the actual ability. Respect locks, the named exchange and swap count. For each edit compare doing nothing and a different cut. Name both a gain and a cost. Do not cut cheap mana for late mana or a counter for creature removal without testing the window lost. Keep a fallback line for commander removal. Use only allowed names. If the player asks a question with no edit, return no swaps.",
      rulesCheck:"Additions inherit their cut's role, preserve required type counts even on repair. Check trigger count, cost, target limits and actual output per opponent. A library tutor cannot fetch a commander from the command zone. Name a target in the final library. Sol Ring is exempt from the permanent fast mana Game Changer rule, respect separate player exclusions.",
      archiveLeads:{rule:"Pairs observed more often than expected within commander colors in two disjoint samples. Shared themes can explain this. Verify a real mechanism in the current 99 and reject generic associations. Use only permitted candidate cards.",alreadyHere:associations(args.deck.nonlands.map(c=>c.name)).slice(0,3),possiblePartners:partners.slice(0,5)},
      mapAccess:packageAudit(args.commander,args.deck.nonlands.map(c=>args.candidateDictionary[c.oracleId]??c),Object.values(args.candidateDictionary).filter(c=>!c.isLand),args.deck.landCount),
      wizardsUpdates: await professorBrief([args.commander.name, ...args.deck.nonlands.map(c=>c.name), ...args.deck.lands.map(c=>c.name)]),
      purpose: isRepair
        ? "SOL_DIRECTED_DECK_REPAIR_CRITIC_V1_1_1"
        : args.optimizeExistingList
          ? "SOL_DIRECTED_IMPORTED_DECK_OPTIMIZE_CRITIC_V1_1_1"
          : "SOL_DIRECTED_DECK_CRITIC_V1_1_1",
      commander: args.commander,
      bracket: args.bracket,
      playstyle: args.playstyle,
      deckTheme: args.deckTheme?.trim() || null,
      winPreference: args.winPreference?.trim() || null,
      commanderStyle: args.commanderStyle,
      deckPreferences: args.deckPreferences?.trim() || null,
      userSemanticPreferences: userSemanticPreferencesForPromptV111(args.userSemanticPreferences),
      semanticRoleAuditFlags: args.semanticRoleAuditFlags ?? [],
      architectThesis: args.architectRawPlan.strategicThesis,
      architectGamePlan: args.architectRawPlan.gamePlan ?? null,
      architectCardRequirements: args.retrievalContract.cardRequirements,
      architectWinLines: args.architectRawPlan.winLines,
      comboAndPowerGuardrails: args.retrievalContract.comboAndPowerGuardrails,
      tutorPolicy: args.retrievalContract.tutorPolicy ?? null,
      headProfessorRepair: args.repairContext ?? null,
      primaryWinPaths: args.deck.primaryWinPaths,
      secondaryWinPaths: args.deck.secondaryWinPaths,
      currentNonlands: args.deck.nonlands.map((card) => ({
        name: card.name,
        manaValue:args.candidateDictionary[card.oracleId]?.manaValue,
        manaCost:args.candidateDictionary[card.oracleId]?.manaCost,
        printedPower:args.candidateDictionary[card.oracleId]?.printedPower,
        printedToughness:args.candidateDictionary[card.oracleId]?.printedToughness,
        oracleText:args.candidateDictionary[card.oracleId]?.oracleText,
        typeLine:args.candidateDictionary[card.oracleId]?.typeLine,
        primaryArchitectRequirement: card.primaryArchitectRequirement,
        primaryRole: card.primaryRole,
        packageMembership: card.packageMembership,
        whyInThisDeck: card.whyInThisDeck,
      })),
      lands: args.deck.lands,
      allowedCandidates,
      allowedLandNames: landSwaps ? allowedLandNames : [],
      maxSwaps,
      instructions: isRepair
        ? "Apply Head Professor requiredChanges as cut/add swaps (nonlands AND lands when the fix is mana-base related). CUT off-plan cards when required. ADD nonlands must match allowedCandidates; ADD lands must match allowedLandNames."
        : args.optimizeExistingList
          ? `This list is customer-imported. Preserve its identity. Propose up to ${maxSwaps} high-confidence cut/add upgrades for the requested bracket and playstyle. Do not rewrite the archetype. ADD names must match allowedCandidates exactly.`
          : `Audit every role against Oracle function. Compare each swap with leaving the slot alone. Propose up to ${maxSwaps} cut/add swaps only for justified improvements. ADD names must match allowedCandidates or allowedLandNames exactly.`,
    },
  );

  const { collector } = createModelTelemetryCollector({ plannedCalls: 1 });
  const startedAt = Date.now();
  const modelOpts = solDirectedModelCallOptions("CRITIC");
  await args.onFeed?.status(
    isRepair
      ? "Applying Professor's required fixes…"
      : "Checking engine support, protection and how the deck closes…",
  );
  await args.onFeed?.out(formatAgentSystemOutForFeed(systemPrompt));
  await args.onFeed?.out(formatAgentPromptOutForFeed(userPrompt));
  const { parsed, model, usage, callId } = await callHeadProfessorJsonV48<{
    summary: string;
    swaps: SolDirectedCriticSwapV111[];
  }>({
    system: systemPrompt,
    userContent: userPrompt,
    jsonSchema: CRITIC_SCHEMA,
    schemaName: isRepair ? "sol_directed_repair_critic_v1_1_1" : "sol_directed_critic_v1_1_1",
    useJsonSchema: true,
    ...modelOpts,
    onProgress: args.onFeed?.progress,
    telemetry: { collector, purpose: "OTHER", planned: true },
  });

  await args.onFeed?.in(formatCriticResponseInForFeed(parsed));

  const proposedSwaps = parsed.swaps.slice(0,maxSwaps);
  if(args.optimizeExistingList&&!isRepair&&brief.named){
    const cut=args.deck.nonlands.find(c=>normalizeCardNameForMatch(c.name)===normalizeCardNameForMatch(brief.named!.cut));
    const add=findCandidateByName(brief.named.add,args.candidateDictionary);
    if(cut&&add&&!proposedSwaps.some(s=>s.cut===cut.name&&s.add===add.name)){
      proposedSwaps.unshift({cut:cut.name,add:add.name,reason:"Requested by the player."});
    }
  }
  const evaluateProposals = () => applySolDirectedCriticSwapsV111({
    catalog:args.catalog,
    deck: args.deck,
    swaps: proposedSwaps,
    decision:{text:args.deckPreferences,bracket:args.bracket,review:!!args.optimizeExistingList,repair:isRepair,landfall:goal.landfall},
    candidateDictionary: args.candidateDictionary,
    landPool: args.landPool,
    allowLandSwaps: landSwaps,
    maxSwaps,
    blockedAddNames: args.repairContext?.previouslyCutNames,
    protectedCutNames: args.repairContext?.previouslyAddedNames,
  });

  let applied=evaluateProposals();
  if(role==="draw"&&proposedSwaps.length<maxSwaps){
    const alternative=drawComparison(args.deck,args.candidateDictionary,proposedSwaps,applied.appliedSwaps,args.deckPreferences);
    if(alternative){
      proposedSwaps.push(alternative);
      applied=evaluateProposals();
    }
  }
  return {
    verdict: {
      summary: applied.rejectedSwaps.length||args.optimizeExistingList?applied.appliedSwaps.length?"Each exchange lists the benefit and the ability it costs.":brief.redesign?"Preview the theme change in the workshop to choose a commander.":brief.informational?"Assessed the submitted list without proposing edits.":"No verified change matched the request and constraints.":parsed.summary,
      proposedSwaps: proposedSwaps,
      appliedSwaps: applied.appliedSwaps,
      rejectedSwaps: applied.rejectedSwaps,
    },
    refinedDeck: applied.deck,
    record: {
      purpose: isRepair ? "REPAIR" : "CRITIC",
      systemPrompt,
      userPrompt,
      rawResponse: parsed,
      model,
      callId,
      latencyMs: Date.now() - startedAt,
      inputTokens: usage?.inputTokens ?? null,
      outputTokens: usage?.outputTokens ?? null,
      reasoningTokens: usage?.reasoningTokens ?? null,
      totalTokens: usage?.totalTokens ?? null,
    },
  };
}
