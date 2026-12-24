import {buildManaEvidence} from "./professor-build-mana";
import {rulesExample} from "./professor-rules-example";
import {selfMillOnly} from "./professor-review-integrity";
import {engineEvidence} from "./professor-engine-evidence";
import { combatError, checkClose, closePlanSchema, closeProtocol, type ClosePlan } from "./professor-close-check";
import {auditList} from "./professor-decision";
import {packageAudit} from "../semantic-visualization/access";
import { professorBrief } from "../professor-deck-editor/bulletins-server";
import { assessCommanderBracket } from "../bracket-policy/december-2026";
import { loadCommanderBracketPolicyV49 } from "./professor-bracket-policy-v4-9-v1";
import { parseProfessorBrewBracket } from "./professor-brew-bracket-v4-v1";
/**
 * P6 — Head Professor whole-deck adjudication for Sol-directed v1.1.1.
 */
import { PROFESSOR_PREDICTIVE_LAYER_PROMPT_CLAUSE } from "./professor-predictive-layer-boundary-v1";
import type { DeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import { combinedGoldenOracleText } from "../../../scripts/lib/load-golden-catalog-index";
import { callHeadProfessorJsonV48 } from "./professor-head-professor-caller-v4-8-v1";
import type { SolDirectedAgentFeedV111 } from "./professor-sol-directed-build-activity-v1-1-1";
import {
  formatAgentPromptOutForFeed,
  formatAgentSystemOutForFeed,
  formatHeadProfessorResponseInForFeed,
} from "./professor-sol-directed-build-activity-v1-1-1";
import { solDirectedModelCallOptions } from "./professor-sol-directed-model-config-v1-1-1";
import { createModelTelemetryCollector } from "./professor-model-telemetry-v4-15-1-v1";
import { resolveCanonicalCardTruthV4164 } from "./professor-canonical-card-truth-v4-16-4-v1";
import type { CommanderBlueprintV417 } from "./professor-brew-blueprint-v4-17-v1";
import type { SolDirectedModelCallRecordV1 } from "./professor-sol-directed-types-v1";
import type {
  ArchitectRawPlanV11,
  RetrievalContractV11,
  SolDirectedConstructedDeckV11,
} from "./professor-sol-directed-types-v1-1";
import type { SolDirectedValidationV111 } from "./professor-sol-directed-pre-head-professor-gate-v1-1-1";
import { collectSolDirectedDeckCardNames } from "./professor-sol-directed-deck-enrichment-v1-1-1";
import { normalizeOracleName } from "@/lib/deck-builder/golden-catalog/normalize-name";
import {
  buildGroundingCorrectionNoticeV1,
  checkVerdictCardGroundingV1,
  type VerdictCardGroundingV1,
} from "./professor-sol-directed-verdict-card-grounding-v1";

export const PROFESSOR_SOL_DIRECTED_HEAD_PROFESSOR_V1_1_1_VERSION =
  "professor-sol-directed-head-professor-v1-1-1";

export type SolDirectedHeadProfessorWholeDeckVerdictV111 = {
  closePlan?:ClosePlan;
  budget?:import("./professor-budget").BudgetReport;
  evidence?:ReturnType<typeof auditList>;
  classification: "CONSTRUCTION_SUCCESS" | "OPTIONAL_REFINEMENT" | "CONSTRUCTION_DEFECT";
  bracketFit: string;
  strategyCoherence: string;
  manaAssessment: string;
  earlyMidLateGameAssessment: string;
  winConditionAssessment: string;
  interactionAssessment: string;
  resilienceAssessment: string;
  offPlanCards: string[];
  requiredChanges: string[];
  optionalChanges: string[];
  grade: string;
  reasoningSummary: string;
  selfBuildQuestionAnswer: string;
};

const HEAD_PROFESSOR_WHOLE_DECK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    closePlan:closePlanSchema,
    classification: {
      type: "string",
      enum: ["CONSTRUCTION_SUCCESS", "OPTIONAL_REFINEMENT", "CONSTRUCTION_DEFECT"],
    },
    bracketFit: { type: "string" },
    strategyCoherence: { type: "string" },
    manaAssessment: { type: "string" },
    earlyMidLateGameAssessment: { type: "string" },
    winConditionAssessment: { type: "string" },
    interactionAssessment: { type: "string" },
    resilienceAssessment: { type: "string" },
    offPlanCards: { type: "array", items: { type: "string" } },
    requiredChanges: { type: "array", items: { type: "string" } },
    optionalChanges: { type: "array", items: { type: "string" } },
    grade: { type: "string" },
    reasoningSummary: { type: "string" },
    selfBuildQuestionAnswer: { type: "string" },
  },
  required: [
    "closePlan",
    "classification",
    "bracketFit",
    "strategyCoherence",
    "manaAssessment",
    "earlyMidLateGameAssessment",
    "winConditionAssessment",
    "interactionAssessment",
    "resilienceAssessment",
    "offPlanCards",
    "requiredChanges",
    "optionalChanges",
    "grade",
    "reasoningSummary",
    "selfBuildQuestionAnswer",
  ],
} as const;

const HEAD_PROFESSOR_SYSTEM_V111 = `You are GPT-5.6 Luna Head Professor performing HEAD_PROFESSOR_WHOLE_DECK_ADJUDICATION.

You are evaluating whether a two-call Sol-directed construction (Architect + Constructor) produced a genuinely good Commander deck.
You are NOT rescuing construction. Do not propose rebuilding the deck from scratch unless classification is CONSTRUCTION_DEFECT.

Only the actual constructedDeck is authoritative. The architect plan, slot labels and earlier paths are hypotheses. Ignore absent cards, even aliases, except in explicit optional suggestions. Check every claimed role against Oracle facts. Explain whether the commander is essential, a multiplier or support (harmony). Describe what still works after removal, recast tax (+2 per prior command-zone cast), the moment opponents will want to intervene and a way to protect it.
Describe a realistic line and its failure cases in winConditionAssessment, using the separate closeProtocol for arithmetic. Prefer a small board by turns 4–7 with two or three supporting permanents over an implausibly full board. Count the commander itself if its type qualifies. A library search cannot find a commander in its command zone. Trigger doublers multiply the number of triggers, not their individual amount. A single-target trigger affects exactly one seat. Never count mill as a win without the failed draw. For mill count each target separately and distinguish targeted and table-wide triggers. Empty libraries usually lose on a failed draw. Halving a library rarely empties it. For sacrifices use actual power including 0, and subtract lost engine pieces. Avoid conflating land entries with spells cast. Mark incomplete lines as pressure and say which missing resource prevents a finish. Never claim a fallback is independent unless you can show the numbers without the commander. Pay attention to the player's bracket experience and budget. Role counts alone cannot earn a high grade.
Ignore legacyHeuristicAudit counts — they are NON_AUTHORITATIVE_DIAGNOSTIC and may disagree with Architect allocations.

Adjudicate the deck as a whole. Do not independently grade all 99 cards in isolation.

Answer explicitly whether, given the same Commander, Bracket, and player intent, this is substantially the deck you would have wanted constructed. Put that answer in selfBuildQuestionAnswer.

Classification guidance:
- CONSTRUCTION_SUCCESS: executes the plan with only minor quibbles
- OPTIONAL_REFINEMENT: same core strategy/win architecture with normal tuning suggestions
- CONSTRUCTION_DEFECT: requires substantial package replacement, changes fundamental win architecture, or >~10% of nonlands need required strategic corrections

requiredChanges vs optionalChanges:
- requiredChanges: ONLY blocking package/role failures that would embarrass a shipped customer deck (misallocated slots, missing package density, off-plan cards with no strategic excuse). Do NOT put "consider replacing X", marginal sidegrades, or reclassification notes here.
- optionalChanges: tuning suggestions, marginal upgrades, "could also run Y instead of Z", and soft improvements that do not block shipping.

When deckPreferences constrain the card pool (for example only Lord of the Rings or Hobbit sets), grade leniently on role-allocation perfection. If slot counts are met, cards are legal, and the list respects deckPreferences, prefer OPTIONAL_REFINEMENT over CONSTRUCTION_DEFECT unless the deck is fundamentally unplayable. Do not require off-preference staples that violate deckPreferences.

reasoningSummary is the customer-facing pilot brief — 2 to 4 short sentences for the player who will sit down with this list. Say how the deck wins, give one or two early/mid piloting tips, and name the key combo or variant lines if they are in the 99. Do not write a construction verdict, allocation recap, or a sentence that starts by describing what the deck "is built to" do.

Always use the complete name of each card in descriptive prose, even on second mention. Another card can share a word in a title. Use the same full name in the close setup, waves and answer window.

Every assessment field (bracketFit through resilienceAssessment, optionalChanges, selfBuildQuestionAnswer) is shown to the player. Write about the cards and how the deck plays. Never mention the Architect, the Constructor, requirement allocations, slot counts, or package density; those are build internals the player has never seen.

${PROFESSOR_PREDICTIVE_LAYER_PROMPT_CLAUSE}`;

function buildCanonicalDeckEvidence(args: {
  deck: SolDirectedConstructedDeckV11;
  catalog: DeckResolutionCatalog;
}) {
  return args.deck.nonlands.map((card) => {
    const truth = resolveCanonicalCardTruthV4164({
      name: card.name,
      oracleId: card.oracleId,
      catalog: args.catalog,
    });
    const golden = args.catalog.byOracleId.get(card.oracleId);
    return {
      name: card.name,
      oracleId: card.oracleId,
      primaryArchitectRequirement: card.primaryArchitectRequirement,
      primaryRole: card.primaryRole,
      secondaryRoles: card.secondaryRoles,
      packageMembership: card.packageMembership,
      whyInThisDeck: card.whyInThisDeck,
      structuralNecessity: card.structuralNecessity,
      typeLine: truth.typeLine,
      manaValue: truth.manaValue,
      manaCost: golden?.manaCost,
      power: golden?.power, toughness: golden?.toughness,
      colorIdentity: truth.colorIdentity,
      oracleText: golden ? combinedGoldenOracleText(golden) : truth.oracleText,
    };
  });
}

export function evidenceForList(args:Parameters<typeof buildCanonicalDeckEvidence>[0]){
 return auditList(args.deck.commander,buildCanonicalDeckEvidence(args).map(c=>({...c,manaValue:c.manaValue??null,typeLine:c.typeLine??"",oracleText:c.oracleText??""})),args.deck.landCount,args.deck.lands.map(c=>c.name));
}

export function interpretTwoCallConstructionProofV111(
  verdict: SolDirectedHeadProfessorWholeDeckVerdictV111,
): "PASS" | "FAIL" {
  return isSolDirectedHeadProfessorShippableV111(verdict) ? "PASS" : "FAIL";
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

const HEAD_PROFESSOR_CLASSIFICATIONS = new Set<
  SolDirectedHeadProfessorWholeDeckVerdictV111["classification"]
>(["CONSTRUCTION_SUCCESS", "OPTIONAL_REFINEMENT", "CONSTRUCTION_DEFECT"]);

/**
 * Storage artifacts and model retries can omit arrays the UI and repair loop
 * treat as required. A missing `requiredChanges` used to throw on
 * `.length` and take down the finished list — or fail the build with
 * MODEL_FAILURE. Fill the holes here so every caller sees a complete verdict.
 */
export function normalizeHeadProfessorVerdictV111(
  raw: unknown,
): SolDirectedHeadProfessorWholeDeckVerdictV111 | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const classification = HEAD_PROFESSOR_CLASSIFICATIONS.has(
    rec.classification as SolDirectedHeadProfessorWholeDeckVerdictV111["classification"],
  )
    ? (rec.classification as SolDirectedHeadProfessorWholeDeckVerdictV111["classification"])
    : "OPTIONAL_REFINEMENT";
  const e=rec.evidence as ReturnType<typeof auditList>|undefined;
  const verified=e&&Array.isArray(e.sequences)&&e.sequences.every(line=>line&&typeof line.title==="string"&&Array.isArray(line.steps)&&line.steps.every(s=>typeof s==="string")&&Array.isArray(line.names)&&typeof line.breakPoint==="string")&&(!e.trigger||Array.isArray(e.trigger.types))&&[e.library,e.lands,e.early,e.fast].every(Number.isFinite);
  return {
    ...(verified?{evidence:e}:{}),
    ...(rec.closePlan && typeof rec.closePlan==="object" ? {closePlan:rec.closePlan as ClosePlan}:{}),
    ...(rec.budget && typeof rec.budget==="object" ? {budget:rec.budget as import("./professor-budget").BudgetReport}:{}),
    classification,
    bracketFit: asString(rec.bracketFit),
    strategyCoherence: asString(rec.strategyCoherence),
    manaAssessment: asString(rec.manaAssessment),
    earlyMidLateGameAssessment: asString(rec.earlyMidLateGameAssessment),
    winConditionAssessment: asString(rec.winConditionAssessment),
    interactionAssessment: asString(rec.interactionAssessment),
    resilienceAssessment: asString(rec.resilienceAssessment),
    offPlanCards: asStringArray(rec.offPlanCards),
    requiredChanges: asStringArray(rec.requiredChanges),
    optionalChanges: asStringArray(rec.optionalChanges),
    grade: asString(rec.grade),
    reasoningSummary: asString(rec.reasoningSummary),
    selfBuildQuestionAnswer: asString(rec.selfBuildQuestionAnswer),
  };
}

function asSubmittedGradeLetter(grade: string | null | undefined): string | null {
  if (typeof grade !== "string") return null;
  return grade.match(/^([A-F][+-]?)\s+as submitted/i)?.[1] ?? null;
}

/** Decks with CONSTRUCTION_DEFECT or an F "as submitted" grade must not ship to users. */
export function isSolDirectedHeadProfessorShippableV111(
  verdict: SolDirectedHeadProfessorWholeDeckVerdictV111,
): boolean {
  if (verdict.classification === "CONSTRUCTION_DEFECT") return false;
  const submitted = asSubmittedGradeLetter(verdict.grade);
  if (submitted?.startsWith("F")) return false;
  return true;
}

/** Run Critic repair when the deck cannot ship or the Professor listed required fixes. */
export function shouldRunProfessorRepairCriticV111(
  verdict: SolDirectedHeadProfessorWholeDeckVerdictV111,
): boolean {
  if (!isSolDirectedHeadProfessorShippableV111(verdict)) return true;
  return (verdict.requiredChanges ?? []).length > 0;
}

export function formatHeadProfessorQualityFailureDetailV111(
  verdict: SolDirectedHeadProfessorWholeDeckVerdictV111,
): string {
  const parts = [verdict.grade, verdict.classification.replace(/_/g, " ")];
  if ((verdict.requiredChanges ?? []).length > 0) {
    parts.push(`Required: ${verdict.requiredChanges.slice(0, 4).join("; ")}`);
  }
  if ((verdict.offPlanCards ?? []).length > 0) {
    parts.push(`Off-plan: ${verdict.offPlanCards.slice(0, 6).join(", ")}`);
  }
  return parts.join(" · ");
}

export async function runSolDirectedHeadProfessorWholeDeckV111(args: {
  deck: SolDirectedConstructedDeckV11;
  architectRawPlan: ArchitectRawPlanV11;
  retrievalContract: RetrievalContractV11;
  validation: SolDirectedValidationV111;
  commander: CommanderBlueprintV417;
  bracket: number;
  playstyle: string;
  deckTheme?: string;
  winPreference?: string;
  commanderStyle?: string;
  deckPreferences?: string;
  reviewingOriginal?:boolean;
  catalog: DeckResolutionCatalog;
  onFeed?: SolDirectedAgentFeedV111;
}): Promise<{
  reviewedDeck: SolDirectedConstructedDeckV11;
  verdict: SolDirectedHeadProfessorWholeDeckVerdictV111;
  /** Which cards the shipped review named that the deck does not contain. */
  grounding: VerdictCardGroundingV1;
  record: SolDirectedModelCallRecordV1;
}> {
  const reviewedDeck = structuredClone(args.deck);
  const evidence=evidenceForList(args);
  const rules=[args.commander,...buildCanonicalDeckEvidence(args),...args.deck.lands.map(c=>{
    const fact=args.catalog.byNormalizedName.get(normalizeOracleName(c.name))?.[0];
    return {name:c.name,typeLine:fact?.typeLine??"Land",oracleText:fact?.oracleText??""};
  })];
  const example=rulesExample(rules);
  const {deckFitEvidence}=await import("./build-fit-server");
  const userPrompt = JSON.stringify(
    {
      purpose: args.reviewingOriginal?"GRADE_UNCHANGED_LIST":"HEAD_PROFESSOR_WHOLE_DECK_ADJUDICATION",
      measuredEvidence:evidence,
      manaEvidence:buildManaEvidence(args.deck,args.catalog),
      manaRule:"In manaAssessment explain the most demanding early cost using the measured source counts, including delayed lands and real fetch targets. Check the ramp payment first. State the limits of any rehearsal. Do not present it as a guaranteed cast or a win rate.",
      fitReview:deckFitEvidence(args.architectRawPlan,args.deck,[args.commander,...buildCanonicalDeckEvidence(args).map(c=>({...c,typeLine:c.typeLine??""}))],args.deckPreferences),
      selfMillOnly:buildCanonicalDeckEvidence(args).filter(c=>selfMillOnly(c.oracleText??"")).map(c=>c.name),
      direction:"Self-mill fills your graveyard. Never count it as opponent library pressure. Confirm every named card against its actual type, targets, timing and owner, even if the plan or map disagrees. A partial example must identify omitted triggers. For mill assume 80 cards per seat unless earlier pressure is itemized.",
      closeProtocol,
      example,
      examplePolicy:example?"The supplied example will be shown verbatim. Set closePlan.metric to other with empty waves and starting. Use winConditionAssessment to explain development, a second route, disruption and how to scale from this exact board. Do not give a competing ledger or another count. When an effect allows any number of target players, include all legal opponents.":"Prefer a small, attainable board. Count cards needed compared with natural draws. Avoid claiming a typical setup turn without accounting for cards drawn. For damage, only record events that reduce life. Never include creation, setup or unspent mana as damage waves. For any token attack use kind token, source = the exact creator, never the anthem, check token subtypes. Trigger doublers create additional triggers, not larger effects. Once put on the stack, triggers generally remain even after removal. Describe alternatives in winConditionAssessment without repeating any count.",
      functionalEvidence: engineEvidence([args.commander,...buildCanonicalDeckEvidence(args).map(c=>({...c,oracleText:c.oracleText??"",printedPower:c.power??undefined})),...args.deck.lands.map(c=>({name:c.name,typeLine:"Land",oracleText:args.catalog.byNormalizedName.get(normalizeOracleName(c.name))?.[0]?.oracleText??""}))], args.commander.colorIdentity, /landfall/i.test(args.deckTheme??""),args.deck),
      gradingProtocol:"Grade A through F, allowing + or -. A requires a coherent finish, early development, interaction and recovery with a credible plan after commander removal. B has a coherent line but a material weakness. C has a repeated bottleneck. D or F requires a fundamental failure. Write the letter only in grade. Distinguish access from executing or winning. Cite one actual sequence, timing and answer window, and describe your alternative if interrupted. Use a real curve and support count. Explain the weakest dimension with evidence. An unmatched line is not proof a deck cannot win.",
      mapAccess:packageAudit(args.deck.commander,buildCanonicalDeckEvidence({deck:args.deck,catalog:args.catalog}),[],args.deck.landCount),
      wizardsUpdates: await professorBrief([args.deck.commander.name,...args.deck.nonlands.map(c=>c.name),...args.deck.lands.map(c=>c.name)]),
      bracketPolicy: loadCommanderBracketPolicyV49(parseProfessorBrewBracket(args.bracket)),
      bracketEvidence: assessCommanderBracket(
        [args.deck.commander.name, ...args.deck.nonlands.map(c=>c.name), ...args.deck.lands.map(c=>c.name)],
        parseProfessorBrewBracket(args.bracket),
      ),
      bracketReview: "Use the December 2026 policy supplied here. Explain likely conflicts in bracketFit. Verify intent from the deck plan, including recursion, two-card loops, locks or wins. This evidence is a name-based screen, separate from Commander format legality.",
      commander: args.commander,
      bracket: args.bracket,
      playstyle: args.playstyle,
      deckTheme: args.deckTheme?.trim() || null,
      winPreference: args.winPreference?.trim() || null,
      commanderStyle: args.commanderStyle?.trim() || null,
      deckPreferences:args.reviewingOriginal?null:args.deckPreferences?.trim()||null,
      intent: "The planned card menu is withheld. Only cards in constructedDeck and commander are in play.",
      retrievalContract: {
        requestedJobs:args.retrievalContract.cardRequirements.map(c=>({id:c.requirementId,count:c.requestedCount})),
      },
      constructedDeck: {
        landCount: args.deck.landCount,
        lands: args.deck.lands.map(land=>({...land,oracleText:args.catalog.byNormalizedName.get(normalizeOracleName(land.name))?.[0]?.oracleText})),
        // Grade from Oracle evidence, independent of the constructor's proposed interactions.
        nonlands: buildCanonicalDeckEvidence(args).map(({name,oracleId,typeLine,manaValue,manaCost,power,toughness,colorIdentity,oracleText})=>({name,oracleId,typeLine,manaValue,manaCost,power,toughness,colorIdentity,oracleText})),
      },
      deterministicLegality: {
        pass: args.validation.pass,
        violations: args.validation.violations,
      },
      architectRequirementRealization: args.validation.architectRequirementRealization,
      legacyHeuristicAudit: args.validation.legacyHeuristicAudit,
      question:args.reviewingOriginal?"Grade the saved cards as played, independently of the player’s next question or a requested future theme. Treat examples as hypotheses. A future upgrade is not a defect in the existing deck.":
        "If you had been given this Commander, Bracket, and player intent and were building the deck yourself, is this substantially the deck you would have wanted constructed?",
    },
    null,
    2,
  );

  const { collector } = createModelTelemetryCollector({ plannedCalls: 1 });
  const startedAt = Date.now();
  const modelOpts = solDirectedModelCallOptions("HEAD_PROFESSOR");
  await args.onFeed?.status("Grading the finished 99…");
  await args.onFeed?.out(formatAgentSystemOutForFeed(HEAD_PROFESSOR_SYSTEM_V111));
  await args.onFeed?.out(formatAgentPromptOutForFeed(userPrompt));
  const { parsed, model, usage, callId } =
    await callHeadProfessorJsonV48<SolDirectedHeadProfessorWholeDeckVerdictV111>({
      system: HEAD_PROFESSOR_SYSTEM_V111,
      userContent: userPrompt,
      jsonSchema: HEAD_PROFESSOR_WHOLE_DECK_SCHEMA,
      schemaName: "sol_directed_head_professor_whole_deck_v1_1_1",
      useJsonSchema: true,
      ...modelOpts,
      onProgress: args.onFeed?.progress,
      telemetry: { collector, purpose: "HEAD_PROFESSOR_REVIEW", planned: true },
    });

  await args.onFeed?.in(formatHeadProfessorResponseInForFeed(parsed as unknown as Record<string, unknown>));

  // A review that describes cards the deck does not contain cannot be acted
  // on, and the player has no way to tell which parts to trust. One corrective
  // re-ask, naming the offending cards, then ship whichever pass is grounded.
  const deckCardNames = collectSolDirectedDeckCardNames(args.deck);
  const printedNames=new Set(deckCardNames.flatMap(n=>[n,...n.split(" // ")]).map(n=>normalizeOracleName(n)));
  const isRealCardName = (name: string): boolean =>
    printedNames.has(normalizeOracleName(name)) ||
    args.catalog.byNormalizedName.has(normalizeOracleName(name));

  // A missing grade is a failed review. Never promote a partial answer to OPTIONAL_REFINEMENT.
  const usable=(v:SolDirectedHeadProfessorWholeDeckVerdictV111)=>typeof v?.grade==="string"&&!!v.grade.trim()&&HEAD_PROFESSOR_CLASSIFICATIONS.has(v.classification)&&typeof v.reasoningSummary==="string"&&!!v.reasoningSummary.trim();
  if(!usable(parsed))throw Error("The Professor returned an incomplete grade. No verdict was recorded.");
  let verdict = parsed;
  let grounding = checkVerdictCardGroundingV1({
    verdict: verdict as unknown as Record<string, unknown>,
    deckCardNames,
    isRealCardName,
  });
  let groundingRetryRecord: { model: string; callId: string | null } | null = null;

  const invalidMath=(v:typeof verdict)=>!!v.closePlan && v.closePlan.metric!=="other"&&(!checkClose(v.closePlan,deckCardNames)||!!combatError(v.closePlan,rules));
  if (!grounding.grounded || invalidMath(verdict)) {
    const offDeck = [...new Set(grounding.descriptiveViolations.map((v) => v.cited))];
    await args.onFeed?.status(
      !offDeck.length ? "Checking the distribution of effects across opponents…" : `Review cited ${offDeck.length} card(s) not in the deck (${offDeck.join(", ")}) — asking for a correction…`,
    );

    const correctedPrompt = `${userPrompt}\n\n${buildGroundingCorrectionNoticeV1(grounding)}\n${combatError(verdict.closePlan,rules)??""} Recalculate the close with only listed source names and whole attacker assignments. If an amount cannot be verified, use other instead.`;
    try {
      const retry = await callHeadProfessorJsonV48<SolDirectedHeadProfessorWholeDeckVerdictV111>({
        system: HEAD_PROFESSOR_SYSTEM_V111,
        userContent: correctedPrompt,
        jsonSchema: HEAD_PROFESSOR_WHOLE_DECK_SCHEMA,
        schemaName: "sol_directed_head_professor_whole_deck_v1_1_1",
        useJsonSchema: true,
        ...modelOpts,
        onProgress: args.onFeed?.progress,
        telemetry: { collector, purpose: "HEAD_PROFESSOR_REVIEW", planned: false },
      });

      const retryGrounding = checkVerdictCardGroundingV1({
        verdict: retry.parsed as unknown as Record<string, unknown>,
        deckCardNames,
        isRealCardName,
      });

      // Keep the retry only when it is actually better, so a correction pass
      // cannot make the review worse than the one it replaced.
      if (usable(retry.parsed) && (retryGrounding.descriptiveViolations.length < grounding.descriptiveViolations.length || (retryGrounding.grounded&&invalidMath(verdict)&&!invalidMath(retry.parsed)))) {
        verdict = retry.parsed;
        grounding = retryGrounding;
        groundingRetryRecord = { model: retry.model, callId: retry.callId ?? null };
        await args.onFeed?.in(
          formatHeadProfessorResponseInForFeed(verdict as unknown as Record<string, unknown>),
        );
      }
    } catch {
      // A failed correction leaves the original verdict in place; the grounding
      // report below still records what was wrong with it.
    }

    if (!grounding.grounded) {
      const remaining = [...new Set(grounding.descriptiveViolations.map((v) => v.cited))];
      await args.onFeed?.status(
        `Review still cites ${remaining.join(", ")} — not in this deck. Treat those statements as unreliable.`,
      );
    }
  }

  const modelAnswer=verdict;
  if(example) verdict={...verdict,closePlan:example};
  const calculation=checkClose(verdict.closePlan,deckCardNames);
  const publish = normalizeHeadProfessorVerdictV111(verdict) ?? verdict;
  if(!calculation||invalidMath(verdict)) delete publish.closePlan;
  if(calculation&&!invalidMath(verdict)) publish.winConditionAssessment += "\n"+calculation.text;
  else if(invalidMath(verdict)) publish.winConditionAssessment = "I couldn’t verify a legal distribution across the table. Treat this line as setup only.";
  // Do not pass unverified references into any published assessment.
  for(const v of grounding.descriptiveViolations){
    const key=v.field as keyof typeof publish;
    if(key==="winConditionAssessment"||key==="closePlan"){
      delete publish.closePlan;
      if(key==="closePlan" && !grounding.descriptiveViolations.some(v=>v.field==="winConditionAssessment"))publish.winConditionAssessment=verdict.winConditionAssessment;
    }
    if(key==="offPlanCards") publish.offPlanCards=[];
    else if(typeof publish[key]==="string") Object.assign(publish,{[key]:"This part of the review needs a new check against the final cards."});
  }
  return {
    reviewedDeck,
    verdict: {...publish,evidence},
    grounding,
    record: {
      purpose: "HEAD_PROFESSOR",
      systemPrompt: HEAD_PROFESSOR_SYSTEM_V111,
      userPrompt,
      rawResponse: modelAnswer,
      model: groundingRetryRecord?.model ?? model,
      callId: groundingRetryRecord?.callId ?? callId,
      latencyMs: Date.now() - startedAt,
      inputTokens: usage?.inputTokens ?? null,
      outputTokens: usage?.outputTokens ?? null,
      reasoningTokens: usage?.reasoningTokens ?? null,
      totalTokens: usage?.totalTokens ?? null,
    },
  };
}
