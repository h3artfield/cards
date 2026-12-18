"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CommanderBracket } from "@/lib/bracket-policy/commander-bracket-snapshot-v1";
import { bracketLabel } from "@/lib/deck-synthesis/professor-brew-bracket-v4-v1";
import { ProfessorDeckBracketPanel } from "./ProfessorDeckBracketPanel";
import { ProfessorDeckSwapPanel } from "./ProfessorDeckSwapPanel";
import { professorCartOffer } from "@/lib/professor-deck-editor/cart-stock";
import { useCart } from "@/hooks/useCart";
import {
  CardImageUrlsProviderV1,
  CardMentionTextV1,
  CardMentionV1,
  CardNameHoverPreview,
} from "./CardNameHoverPreview";
import { ProfessorDeckEditorPanel } from "./deck-editor/ProfessorDeckEditorPanel";
import { DeckActionsV1 } from "./deck-editor/DeckActionsV1";
import { DeckShopActionsV1, type DeckShoppingOfferV1 } from "./deck-editor/DeckShopActionsV1";
import { DeckTokensStrip } from "./deck-editor/DeckTokensStrip";
import type { DeckTokensV1 } from "@/lib/deck-tokens/deck-tokens-v1";
import { DeckSpotlightProvider } from "./deck-editor/deck-spotlight-v1";
import {
  classificationLabelV1,
  customerFacingProseV1,
  customerWinPathsV1,
  isInternalDeckNoteV1,
} from "@/lib/professor-deck-editor/customer-copy-v1";
import { ReviewSwapList } from "./ReviewSwapList";
import {
  DeckWorkspaceSummary,
  DeckWorkspaceTabs,
  type DeckWorkspaceTab,
} from "./DeckWorkspaceSummary";
import { ColorBalanceStrip } from "./deck-editor/ColorBalanceStrip";
import { DeckDistributionStrip } from "./deck-editor/DeckDistributionStrip";
import type { DeckWorkspaceProfileV1 } from "./deck-editor/ProfessorDeckEditorPanel";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { ProfessorDeckInventoryEntryV43 } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import { computeSolDirectedDeckGradeV111, formatProfessorVerdictForCustomer, parseHeadProfessorGradeText, headProfessorClassificationHint } from "@/lib/deck-synthesis/professor-sol-directed-deck-grade-v1-1-1";
import {
  formatThesisForCustomer,
  resolveCustomerGamePlanV111,
} from "@/lib/deck-synthesis/professor-sol-directed-deck-display-v1-1-1";
import type { SolDirectedHeadProfessorWholeDeckVerdictV111 } from "@/lib/deck-synthesis/professor-sol-directed-head-professor-v1-1-1";
import type { SolDirectedConstructedDeckV11 } from "@/lib/deck-synthesis/professor-sol-directed-types-v1-1";
import type { SolDirectedDeckEnrichmentV111 } from "@/lib/deck-synthesis/professor-sol-directed-deck-enrichment-v1-1-1";
import {
  groupSolDirectedDeckForDisplay,
  formatSolDirectedDeckListText,
  solDirectedDeckListDownloadFilename,
  SOL_DIRECTED_DECK_DISPLAY_SECTION_LABELS,
  type SolDirectedDeckDisplayCategory,
  type SolDirectedDeckDisplayCard,
} from "@/lib/deck-synthesis/professor-sol-directed-deck-display-v1-1-1";
import { downloadSolDirectedDeckReportPdf } from "@/lib/deck-synthesis/professor-sol-directed-deck-report-pdf-v1-1-1";
import { tcgPriceForCardName } from "@/lib/deck-synthesis/professor-brew-scryfall-prices-v1";
import type { CosV1Score } from "@/lib/commander-optimization-score/v1/types";

type ConstructedDeck = {
  commander?: { name: string; oracleId?: string; typeLine?: string };
  lands?: Array<{ name: string; copies: number; oracleId?: string }>;
  nonlands?: Array<{
    name: string;
    oracleId?: string;
    typeLine?: string;
    primaryArchitectRequirement?: string;
    primaryRole?: string;
    whyInThisDeck?: string;
  }>;
  primaryWinPaths?: string[];
  secondaryWinPaths?: string[];
  expectedPlayPattern?: string;
};

type UserInputs = {
  bracket: number;
  playstyle: string;
  commanderStyle: string;
  deckPreferences?: string;
};

type ValidationSummary = {
  pass: boolean;
  violations: string[];
  architectRequirementRealization?: {
    counts: Record<string, number>;
    expected: Record<string, number>;
    pass: boolean;
    mismatches: string[];
  };
  legacyHeuristicAudit?: {
    ramp: number;
    draw: number;
    interaction: number;
    protection: number;
    tutorsAccess: number;
    averageMv: number;
    note: string;
  };
};

type RetrievalSummary = {
  uniqueCandidateCount: number;
  requirementPoolCounts: Record<string, number>;
  supplyGatePass: boolean;
};

type BuildTelemetry = {
  modelCallCount: number;
  architectTokens: number | null;
  constructorTokens: number | null;
  criticTokens: number | null;
  headProfessorTokens: number | null;
  nonlandCount: number | null;
  landCount: number | null;
  candidateUniqueCount: number | null;
};

type CriticVerdict = {
  summary: string;
  appliedSwaps: Array<{ cut: string; add: string; reason: string }>;
};

const COLUMN_GROUPS: SolDirectedDeckDisplayCategory[][] = [
  ["commander", "planeswalker", "creature"],
  ["instant", "sorcery", "artifact", "enchantment"],
  ["land"],
];

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function DeckCardRow({
  card,
  imageUrl,
  inventory,
  tcgPrice,
}: {
  card: SolDirectedDeckDisplayCard;
  imageUrl?: string;
  inventory?: ProfessorDeckInventoryEntryV43;
  tcgPrice?: number | null;
}) {
  const inStock = Boolean(inventory && inventory.quantity > 0);
  const shopPrice = inStock && inventory?.listPrice != null && inventory.listPrice > 0 ? inventory.listPrice : null;
  return (
    <div className="professor-mtg-card-row group flex items-center gap-2 py-1 sm:gap-2.5 sm:py-1.5 last:border-b-0">
      <span className="professor-mtg-muted w-4 shrink-0 text-right text-[11px] tabular-nums sm:w-5">{card.copies}</span>
      <CardNameHoverPreview name={card.name} imageUrl={imageUrl} />
      {shopPrice != null ? (
        <span className="professor-mtg-card-price shrink-0 text-right">
          ${shopPrice.toFixed(2)}
          {inventory?.onlineQty != null && (
            <small className="block text-[10px]">
              {inventory.quantity} available · {inventory.cartEligible
                ? inventory.onlineQty > 0 ? inventory.onlineQty + " online" : "Pickup only"
                : "Ask staff"}
            </small>
          )}
        </span>
      ) : tcgPrice != null && tcgPrice > 0 ? (
        <span className="professor-mtg-card-price professor-mtg-card-price--tcg shrink-0" title="TCGPlayer market">
          TCG ${tcgPrice.toFixed(2)}
        </span>
      ) : null}
    </div>
  );
}

function DeckTypeSection({
  category,
  cards,
  imageUrls,
  inventoryByName,
  tcgPricesByName,
}: {
  category: SolDirectedDeckDisplayCategory;
  cards: SolDirectedDeckDisplayCard[];
  imageUrls: Record<string, string>;
  inventoryByName: Record<string, ProfessorDeckInventoryEntryV43>;
  tcgPricesByName: Record<string, number>;
}) {
  if (!cards.length) return null;
  const cardCount = cards.reduce((sum, card) => sum + card.copies, 0);
  return (
    <section className="mb-6 last:mb-0">
      <div className="mb-2 flex items-baseline justify-between border-b border-[var(--mtg-stone-border)] pb-2">
        <h3 className="professor-mtg-label text-[13px]">{SOL_DIRECTED_DECK_DISPLAY_SECTION_LABELS[category]}</h3>
        <span className="professor-mtg-muted text-xs tabular-nums">{cardCount}</span>
      </div>
      <div>
        {cards.map((card) => (
          <DeckCardRow
            key={`${category}-${card.name}-${card.copies}`}
            card={card}
            imageUrl={imageUrls[card.name]}
            inventory={inventoryByName[card.name]}
            tcgPrice={tcgPriceForCardName(tcgPricesByName, card.name)}
          />
        ))}
      </div>
    </section>
  );
}

function CategoryScoreRow({ label, letter, score }: { label: string; letter: string; score: number }) {
  const width = `${Math.max(8, Math.min(100, score))}%`;
  return (
    <div className="professor-mtg-stat">
      <div className="flex items-baseline justify-between gap-2">
        <p className="professor-mtg-label text-[10px]">{label}</p>
        <p className="professor-mtg-body text-sm font-semibold tabular-nums">
          {letter} <span className="opacity-70">{score}</span>
        </p>
      </div>
      <div className="professor-mtg-bar mt-2">
        <div className="professor-mtg-bar-fill" style={{ width }} />
      </div>
    </div>
  );
}

function AssessmentBlock({
  label,
  text,
  cardNames,
}: {
  label: string;
  text?: string | null;
  cardNames: readonly string[];
}) {
  const prose = customerFacingProseV1(text);
  if (!prose) return null;
  return (
    <div>
      <p className="professor-mtg-label">{label}</p>
      <p className="professor-mtg-body mt-2 text-sm leading-relaxed">
        <CardMentionTextV1 text={prose} cardNames={cardNames} />
      </p>
    </div>
  );
}

function ScorePlaystyleModal({
  open,
  onClose,
  commanderName,
  userInputs,
  headProfessor,
  thesis,
  gamePlan,
  winPaths,
  validation,
  telemetry,
  validationPass,
  professorRepairApplied,
  cos,
  storeSlug,
  cardNames,
}: {
  open: boolean;
  onClose: () => void;
  commanderName: string;
  /** Names to make hoverable wherever the report mentions them. */
  cardNames: readonly string[];
  userInputs: UserInputs;
  headProfessor: SolDirectedHeadProfessorWholeDeckVerdictV111 | null;
  thesis: string;
  gamePlan: { earlyGame?: string[]; midGame?: string[]; lateGame?: string[] } | undefined;
  winPaths: { primary?: string[]; secondary?: string[] };
  validation: ValidationSummary | null;
  telemetry: BuildTelemetry | null;
  validationPass: boolean;
  professorRepairApplied?: boolean;
  cos: CosV1Score | null;
  storeSlug?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const deckGrade = useMemo(() => {
    if (!headProfessor) return null;
    return computeSolDirectedDeckGradeV111({
      headProfessor,
      bracket: userInputs.bracket,
      playstyle: userInputs.playstyle,
      thesis,
      primaryWinPaths: winPaths.primary,
      audit: validation?.legacyHeuristicAudit ?? null,
      landCount: telemetry?.landCount ?? null,
      validationPass,
    });
  }, [headProfessor, userInputs.bracket, userInputs.playstyle, thesis, winPaths.primary, validation, telemetry, validationPass]);

  const report=headProfessor?.evidence;
  const gradeParts = headProfessor ? parseHeadProfessorGradeText(headProfessor.grade) : null;
  const requiredChanges = headProfessor?.requiredChanges ?? [];
  const showRequiredChanges =
    headProfessor != null && requiredChanges.length > 0 && !professorRepairApplied;

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <button
        type="button"
        className="absolute inset-0 bg-black/75 backdrop-blur-sm"
        aria-label="Close"
        onClick={onClose}
      />
      <div className="professor-mtg-page professor-mtg-modal professor-mtg-chamber__inner relative z-10 max-h-[85vh] w-full max-w-4xl overflow-y-auto p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="professor-mtg-label">Score & playstyle</p>
            <h2 className="professor-mtg-title mt-1 text-xl">{commanderName}</h2>
          </div>
          <button
            type="button"
            className="professor-mtg-body text-2xl leading-none hover:text-[var(--mtg-gold)]"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {deckGrade && headProfessor ? (
          <div className="mt-6 border-b border-[var(--mtg-stone-border)] pb-6">
            <div className="flex flex-wrap items-end gap-8">
              <div>
                <p className="professor-mtg-label">Requested bracket</p>
                <p className="professor-mtg-stat-value text-5xl font-bold">{userInputs.bracket}</p>
                <p className="professor-mtg-body mt-1 text-sm">
                  {bracketLabel(userInputs.bracket as CommanderBracket).replace(/^B\d+\s*·\s*/, "")}
                </p>
              </div>
              {gradeParts?.potentialRange ? (
                <div>
                  <p className="professor-mtg-label">After suggested fixes</p>
                  <p className="professor-mtg-stat-value text-3xl font-bold">~{gradeParts.potentialRange}</p>
                </div>
              ) : null}
              <div>
                <p className="professor-mtg-label">Verdict</p>
                <p className="professor-mtg-body text-sm tracking-wide">
                  {classificationLabelV1(headProfessor.classification)}
                </p>
              </div>
            </div>
            <p className="professor-mtg-body mt-4 text-sm leading-relaxed">
              {headProfessorClassificationHint(headProfessor.classification, { professorRepairApplied })}
            </p>
            {showRequiredChanges ? (
              <p className="professor-mtg-muted mt-2 text-xs">
                {requiredChanges.length} required change
                {requiredChanges.length === 1 ? "" : "s"} — see below.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-6 space-y-5 border-t border-[var(--mtg-stone-border)] pt-6">
          <p className="professor-mtg-label">Professor explanation</p>
          {thesis ? (
            <div>
              <p className="professor-mtg-label">Strategy thesis</p>
              <p className="professor-mtg-body mt-2 text-sm leading-relaxed"><CardMentionTextV1 text={thesis} cardNames={cardNames} /></p>
            </div>
          ) : null}
          {report && report.library > 0 && (
            <section className="rounded-xl border border-[var(--mtg-stone-border)] bg-black/15 p-4 shadow-inner">
              <h3 className="professor-mtg-body text-base font-semibold">Can the plan get started?</h3>
              <div className="mt-3 grid gap-4 sm:grid-cols-3">
                {[
                  { odds:report.setup, label:"2+ lands and early ramp in 9", detail:report.lands+" lands · "+report.early+" cheap mana effects" },
                  { odds:report.interaction, label:"An early answer in 10", detail:report.fast+" answers costing 2 or less" },
                  ...(report.trigger?[{odds:report.trigger.seenIn13,label:report.trigger.types.join(" or ")+" in 13",detail:report.trigger.printed+" matching creature cards"}]:[])
                ].map(({odds,label,detail})=><div key={label}>
                  <p className="professor-mtg-stat-value text-xl font-semibold tabular-nums">{odds==null?"—":odds+"%"}</p>
                  <p className="professor-mtg-body text-sm">{label}</p>
                  <div aria-hidden className="my-2 h-1 overflow-hidden rounded bg-stone-500/20"><div className="h-full rounded bg-[var(--accent-hi)]" style={{width:(odds??0)+"%"}} /></div>
                  <p className="professor-mtg-muted text-xs">{detail}</p>
                </div>)}
              </div>
              {report.trigger?.joint!=null && <p className="professor-mtg-body mt-4 text-sm"><strong className="text-[var(--accent-hi)]">{report.trigger.joint}% together</strong> · Two lands and early ramp in nine, plus a separate {report.trigger.types.join(" or ")} by card thirteen. This counts {report.trigger.followUps} matching creatures outside the early ramp package.</p>}
              <p className="professor-mtg-muted mt-3 text-xs leading-relaxed">Chance to see these cards in your first draws before mulligans. Counts use printed rules and cost. Colors, timing and other conditions can prevent the play.</p>
              {report.sequences.map((line,i)=><details key={i} className="mt-3 border-t border-[var(--mtg-stone-border)] pt-3 text-sm">
                <summary className="professor-mtg-body cursor-pointer font-semibold">{line.title} <span className="professor-mtg-muted text-xs font-normal"> · {line.requiresCommander?"Uses commander":"No commander required"}</span></summary>
                <p className="my-2 text-[var(--accent-hi)]">{line.names.join(" + ")}</p>
                {line.steps.map((step,k)=><p key={k} className="professor-mtg-body my-2 leading-relaxed">{step}</p>)}
                <p className="professor-mtg-muted text-xs leading-relaxed">{line.breakPoint}</p>
              </details>)}
            </section>
          )}
          {headProfessor?.reasoningSummary ? (
            <div>
              <p className="professor-mtg-label">Professor review</p>
              <p className="professor-mtg-body mt-2 text-sm leading-relaxed"><CardMentionTextV1 text={headProfessor.reasoningSummary} cardNames={cardNames} /></p>
            </div>
          ) : null}
          {gamePlan?.earlyGame?.length || gamePlan?.midGame?.length || gamePlan?.lateGame?.length ? (
            <div>
              <p className="professor-mtg-label">How the deck plays</p>
              <div className="mt-3 space-y-4">
                {gamePlan?.earlyGame?.length ? (
                  <div>
                    <p className="professor-mtg-muted text-xs uppercase tracking-wide">Early game</p>
                    <ul className="professor-mtg-body mt-2 list-disc space-y-1 pl-5 text-sm">
                      {gamePlan.earlyGame.map((line) => (
                        <li key={line}><CardMentionTextV1 text={line} cardNames={cardNames} /></li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {gamePlan?.midGame?.length ? (
                  <div>
                    <p className="professor-mtg-muted text-xs uppercase tracking-wide">Mid game</p>
                    <ul className="professor-mtg-body mt-2 list-disc space-y-1 pl-5 text-sm">
                      {gamePlan.midGame.map((line) => (
                        <li key={line}><CardMentionTextV1 text={line} cardNames={cardNames} /></li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {gamePlan?.lateGame?.length ? (
                  <div>
                    <p className="professor-mtg-muted text-xs uppercase tracking-wide">Late game</p>
                    <ul className="professor-mtg-body mt-2 list-disc space-y-1 pl-5 text-sm">
                      {gamePlan.lateGame.map((line) => (
                        <li key={line}><CardMentionTextV1 text={line} cardNames={cardNames} /></li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
          {customerWinPathsV1(winPaths.primary).length ? (
            <div>
              <p className="professor-mtg-label">Primary win paths</p>
              <ul className="professor-mtg-body mt-2 list-disc space-y-1 pl-5 text-sm">
                {customerWinPathsV1(winPaths.primary).map((line) => (
                  <li key={line}><CardMentionTextV1 text={line} cardNames={cardNames} /></li>
                ))}
              </ul>
            </div>
          ) : null}
          {headProfessor ? (
            <>
              <AssessmentBlock cardNames={cardNames} label="Bracket fit" text={headProfessor.bracketFit} />
              <AssessmentBlock cardNames={cardNames} label="Strategy coherence" text={headProfessor.strategyCoherence} />
              <AssessmentBlock cardNames={cardNames} label="Mana base" text={headProfessor.manaAssessment} />
              <AssessmentBlock cardNames={cardNames} label="Early / mid / late game" text={headProfessor.earlyMidLateGameAssessment} />
              <AssessmentBlock cardNames={cardNames} label="Win conditions" text={headProfessor.winConditionAssessment} />
              <AssessmentBlock cardNames={cardNames} label="Interaction" text={headProfessor.interactionAssessment} />
              <AssessmentBlock cardNames={cardNames} label="Resilience" text={headProfessor.resilienceAssessment} />
              {headProfessor.selfBuildQuestionAnswer ? (
                <AssessmentBlock
                  cardNames={cardNames}
                  label="Professor verdict"
                  text={formatProfessorVerdictForCustomer(headProfessor.selfBuildQuestionAnswer)}
                />
              ) : null}
              {showRequiredChanges ? (
                <div>
                  <p className="professor-mtg-label text-red-300">Required changes</p>
                  <ul className="professor-mtg-body mt-2 list-disc space-y-1 pl-5 text-sm">
                    {requiredChanges.map((c) => (
                      <li key={c}><CardMentionTextV1 text={c} cardNames={cardNames} /></li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {(headProfessor.optionalChanges ?? []).length > 0 ? (
                <div>
                  <p className="professor-mtg-label">Optional tweaks</p>
                  <ul className="professor-mtg-body mt-2 list-disc space-y-1 pl-5 text-sm">
                    {(headProfessor.optionalChanges ?? []).map((c) => (
                      <li key={c}><CardMentionTextV1 text={c} cardNames={cardNames} /></li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function ProfessorSolDirectedDeckListPanel({
  slug,
  buildId,
  commander,
  constructedDeck,
  userInputs,
  architectPlan,
  critic,
  headProfessor,
  validation,
  retrievalSummary,
  telemetry,
  validationPass,
  deckEnrichment,
  professorRepairApplied,
  deckId,
  review,
}: {
  slug: string;
  /** Required to edit (or `deckId`). Without either the panel stays read-only. */
  buildId?: string;
  /** A hand-built deck the Professor reviewed; the editor opens it by its own id. */
  deckId?: string;
  /** Review mode: swaps are offered with Apply instead of listed as made. */
  review?: {
    suggestedSwaps: Array<{ cut: string; add: string; reason: string }>;
    isApplied: (swap: { cut: string; add: string }) => boolean;
    onApply: (swap: { cut: string; add: string }) => Promise<void>;
    notice?: ReactNode;
  };
  commander: { name: string; oracleId: string; colorIdentity: string[] };
  constructedDeck: Record<string, unknown> | null;
  userInputs: UserInputs;
  architectPlan: Record<string, unknown> | null;
  critic: CriticVerdict | null;
  headProfessor: SolDirectedHeadProfessorWholeDeckVerdictV111 | null;
  validation: ValidationSummary | null;
  retrievalSummary: RetrievalSummary | null;
  telemetry: BuildTelemetry | null;
  validationPass: boolean;
  deckEnrichment?: SolDirectedDeckEnrichmentV111 | null;
  professorRepairApplied?: boolean;
}) {
  const deck = constructedDeck as ConstructedDeck | null;
  const cosPayload = useMemo(() => {
    const commanderOracleIds = [commander.oracleId, deck?.commander?.oracleId].filter(
      (id, index, all): id is string => Boolean(id) && all.indexOf(id) === index,
    );
    const mainboard = [
      ...(deck?.nonlands ?? []).map((card) => ({
        oracleId: card.oracleId,
        name: card.name,
        quantity: 1,
      })),
      ...(deck?.lands ?? []).map((land) => ({
        oracleId: land.oracleId,
        name: land.name,
        quantity: land.copies ?? 1,
      })),
    ];
    return { commanderOracleIds, mainboard };
  }, [commander.oracleId, deck]);
  const bracketCards = useMemo(
    () => [
      ...(deck?.nonlands ?? []).map((card) => ({ name: card.name, copies: 1 })),
      ...(deck?.lands ?? []).map((land) => ({ name: land.name, copies: land.copies ?? 1 })),
    ],
    [deck],
  );
  const [scoreOpen, setScoreOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<DeckWorkspaceTab>("deck");
  const [measureBracket, setMeasureBracket] = useState(false);
  const [workspaceProfile, setWorkspaceProfile] = useState<DeckWorkspaceProfileV1 | null>(null);
  const [workspaceFocus, setWorkspaceFocus] = useState<string | null>(null);
  const addAllRef = useRef<() => void>(() => {});
  const [shopping, setShoppingState] = useState<DeckShoppingOfferV1 | null>(null);
  const [deckTokens, setDeckTokens] = useState<DeckTokensV1 | null>(null);
  const onShopping = useCallback((offer: DeckShoppingOfferV1) => {
    addAllRef.current = offer.addAll;
    setShoppingState((prev) =>
      prev && prev.buyHereCount === offer.buyHereCount && prev.needed === offer.needed
        ? prev
        : {
            buyHereCount: offer.buyHereCount,
            needed: offer.needed,
            addAll: () => {setWorkspaceTab("deck");addAllRef.current()},
          },
    );
  }, []);
  const cart = useCart(slug);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [cos, setCos] = useState<CosV1Score | null>(null);
  useEffect(() => {
    if (!scoreOpen) return;
    if (!cosPayload.commanderOracleIds.length || !cosPayload.mainboard.length) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      void fetch("/api/commander-optimization-score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commanderOracleIds: cosPayload.commanderOracleIds,
          mainboard: cosPayload.mainboard,
        }),
      })
        .then(async (res) => {
          const data = (await res.json().catch(() => null)) as CosV1Score | null;
          return data;
        })
        .then((data: CosV1Score | null) => {
          if (!cancelled) setCos(data);
        })
        .catch(() => {
          if (!cancelled) setCos(null);
        });
    }, 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cosPayload, scoreOpen]);
  const [fetchedImages, setImageUrls] = useState<Record<string,string>>({});
  const [fetchedInventory, setInventoryByName] = useState<Record<string,ProfessorDeckInventoryEntryV43>>({});
  const [fetchedPrices, setTcgPricesByName] = useState<Record<string,number>>({});
  const imageUrls=deckEnrichment?.imageUrls??fetchedImages;
  const inventoryByName=deckEnrichment?.inventoryByName??fetchedInventory;
  const tcgPricesByName=useMemo(()=>({...fetchedPrices,...deckEnrichment?.tcgPricesByName}),[fetchedPrices,deckEnrichment?.tcgPricesByName]);
  const tcgRequestedNames = useRef(new Set<string>());
  const tcgRequestedDeckKey = useRef("");

  const gamePlan = useMemo(() => {
    if (!deck?.commander?.name) return undefined;
    const resolved = resolveCustomerGamePlanV111({
      architectGamePlan: architectPlan?.gamePlan as
        | { earlyGame?: string[]; midGame?: string[]; lateGame?: string[] }
        | undefined,
      expectedPlayPattern: deck.expectedPlayPattern,
      deck: {
        commander: {
          name: deck.commander.name,
          oracleId: deck.commander.oracleId ?? commander.oracleId,
          colorIdentity: commander.colorIdentity ?? [],
          manaValue: null,
          oracleText: "",
          semanticFunctions: [],
          mechanics: [],
          resourcesProduced: [],
          resourcesConsumed: [],
          triggeredEvents: [],
          zoneRelationships: [],
          exploitOpportunities: [],
          provenance: [],
        },
        landCount: deck.lands?.reduce((sum, land) => sum + (land.copies ?? 1), 0) ?? 0,
        lands: deck.lands ?? [],
        nonlands: (deck.nonlands ?? []).map((card) => ({
          oracleId: card.oracleId ?? "",
          name: card.name,
          typeLine: card.typeLine ?? "",
          primaryArchitectRequirement: card.primaryArchitectRequirement ?? card.primaryRole ?? "flex",
          primaryRole: card.primaryRole ?? "",
          secondaryRoles: [],
          packageMembership: [],
          whyInThisDeck: card.whyInThisDeck ?? "",
          structuralNecessity: "FLEX" as const,
        })),
        primaryWinPaths: deck.primaryWinPaths ?? [],
        secondaryWinPaths: deck.secondaryWinPaths ?? [],
        structuralNecessities: [],
        replaceableFlex: [],
        expectedPlayPattern: deck.expectedPlayPattern ?? "",
      } satisfies SolDirectedConstructedDeckV11,
      deckPreferences: userInputs.deckPreferences,
      professorRepairApplied,
    });
    if (!resolved) return undefined;
    return {
      earlyGame: resolved.earlyGame,
      midGame: resolved.midGame,
      lateGame: resolved.lateGame,
    };
  }, [architectPlan?.gamePlan, commander.colorIdentity, commander.oracleId, deck, professorRepairApplied, userInputs.deckPreferences]);

  const thesis = useMemo(() => {
    if (!architectPlan) return "";
    const raw = String(architectPlan.strategicThesis ?? architectPlan.deckThesis ?? "");
    return formatThesisForCustomer({
      thesis: raw,
      deckPreferences: userInputs.deckPreferences,
      commanderColorIdentity: commander.colorIdentity ?? [],
    });
  }, [architectPlan, commander.colorIdentity, userInputs.deckPreferences]);

  const grouped = useMemo(() => {
    if (!deck?.commander?.name) return null;
    return groupSolDirectedDeckForDisplay({
      commander: {
        name: deck.commander.name,
        oracleId: deck.commander.oracleId,
        typeLine: deck.commander.typeLine,
      },
      constructedDeck: {
        nonlands: deck.nonlands ?? [],
        lands: deck.lands ?? [],
      },
    });
  }, [deck]);

  const allCardNames = useMemo(() => {
    if (!grouped) return [];
    return Object.values(grouped).flatMap((cards) => cards.map((card) => card.name));
  }, [grouped]);

  const finalNames = new Set(allCardNames);
  function swapOutcome(swap:{cut:string;add:string}){
    if(!finalNames.has(swap.add))return "The final review replaced this addition.";
    if(finalNames.has(swap.cut))return "Both cards appear in the final list.";
    return "";
  }
  const mentionNames = useMemo(
    () => [
      ...allCardNames,
      commander.name,
      ...(critic?.appliedSwaps ?? []).flatMap((swap) => [swap.cut, swap.add]),
      ...(review?.suggestedSwaps ?? []).flatMap((swap) => [swap.cut, swap.add]),
    ],
    [allCardNames, commander.name, critic?.appliedSwaps, review?.suggestedSwaps],
  );

  const instantImageUrls = useMemo(() => {
    const urls: Record<string, string> = { ...deckEnrichment?.imageUrls };
    if (commander.name && !urls[commander.name]) {
      urls[commander.name] = scryfallNamedImageUrl(commander.name);
    }
    return urls;
  }, [commander.name, deckEnrichment?.imageUrls]);

  const mergedImageUrls = useMemo(
    () => ({ ...instantImageUrls, ...imageUrls }),
    [instantImageUrls, imageUrls],
  );



  const editable = Boolean(buildId || deckId);

  useEffect(() => {
    if (editable) return;
    if (!slug || allCardNames.length === 0 || deckEnrichment != null) return;

    let cancelled = false;

    void (async () => {
      try {
        const [imagesRes, inventoryRes, pricesRes] = await Promise.all([
          fetch(`/api/store/${slug}/professor/card-images`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cardNames: allCardNames }),
          }),
          fetch(`/api/store/${slug}/professor/brew/inventory-match`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cardNames: allCardNames }),
          }),
          fetch(`/api/store/${slug}/professor/card-prices`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cardNames: allCardNames }),
          }),
        ]);

        if (cancelled) return;

        if (imagesRes.ok) {
          const imagesData = (await imagesRes.json()) as { imageUrls?: Record<string, string> };
          if (imagesData.imageUrls) {
            setImageUrls((prev) => ({ ...prev, ...imagesData.imageUrls }));
          }
        }

        if (inventoryRes.ok) {
          const inventoryData = (await inventoryRes.json()) as {
            inventoryByName?: Record<string, ProfessorDeckInventoryEntryV43>;
          };
          if (inventoryData.inventoryByName) setInventoryByName(inventoryData.inventoryByName);
        }

        if (pricesRes.ok) {
          const pricesData = (await pricesRes.json()) as { tcgPricesByName?: Record<string, number> };
          if (pricesData.tcgPricesByName) {
            setTcgPricesByName((prev) => ({ ...prev, ...pricesData.tcgPricesByName }));
          }
        }
      } catch {
        /* hover previews fall back to Scryfall redirect URLs */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [editable, slug, allCardNames, deckEnrichment]);

  useEffect(() => {
    if (editable) return;
    if (!slug || allCardNames.length === 0) return;
    const deckKey = allCardNames.join("\u0001");
    if (tcgRequestedDeckKey.current !== deckKey) {
      tcgRequestedDeckKey.current = deckKey;
      tcgRequestedNames.current = new Set(
        allCardNames.filter((name) => tcgPriceForCardName(tcgPricesByName, name) != null),
      );
    }
    const missing = allCardNames.filter((name) => {
      if (tcgRequestedNames.current.has(name)) return false;
      return tcgPriceForCardName(tcgPricesByName, name) == null;
    });
    if (missing.length === 0) return;
    missing.forEach((name) => tcgRequestedNames.current.add(name));
    let cancelled = false;
    void fetch(`/api/store/${slug}/professor/card-prices`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cardNames: missing }),
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { tcgPricesByName?: Record<string, number> };
      })
      .then((data) => {
        if (cancelled || !data?.tcgPricesByName) return;
        setTcgPricesByName((prev) => ({ ...prev, ...data.tcgPricesByName }));
      })
      .catch(() => {
        /* leave unpriced */
      });
    return () => {
      cancelled = true;
    };
  }, [editable, slug, allCardNames, tcgPricesByName]);

  const totalCards = useMemo(() => {
    if (!grouped) return 0;
    // The header reads "N/99", so the command zone is not part of the count.
    return Object.entries(grouped)
      .filter(([category]) => category !== "commander")
      .reduce((sum, [, cards]) => sum + cards.reduce((inner, card) => inner + card.copies, 0), 0);
  }, [grouped]);

  if (!deck || !grouped) return null;

  const inStockCount = [...new Set(allCardNames)].filter(
    (name) => inventoryByName[name]?.quantity > 0,
  ).length;

  // Older saved matches lack channel information. Keep their shelf prices
  // visible, but offer bulk cart additions only for verified listings.
  const copiesByItem = new Map<
    string,
    { name: string; copies: number; setName?: string; listPrice: number; maxQuantity: number; onlineQty: number }
  >();
  const addName = (name: string, copies: number) => {
    const entry = professorCartOffer(inventoryByName[name]);
    if (!entry) return;
    const existing = copiesByItem.get(entry.inventoryItemId);
    if (existing) existing.copies += copies;
    else {
      copiesByItem.set(entry.inventoryItemId, {
        name,
        copies,
        setName: entry.setName,
        listPrice: entry.unitPrice,
        maxQuantity: entry.maxQuantity,
        onlineQty: entry.onlineQty,
      });
    }
  };
  for (const card of deck.nonlands ?? []) addName(card.name, 1);
  for (const land of deck.lands ?? []) addName(land.name, land.copies ?? 1);
  const addInStockToCart = () => {
    for (const [inventoryItemId, line] of copiesByItem) {
      cart.add({
        inventoryItemId,
        name: line.name,
        setName: line.setName,
        imageUrl: mergedImageUrls[line.name],
        unitPrice: line.listPrice,
        maxQuantity: line.maxQuantity,
        onlineQty: line.onlineQty,
        quantity: Math.min(Math.max(1, line.copies), line.maxQuantity),
      });
    }
  };
  const requiredChangeCount = headProfessor?.requiredChanges?.length ?? 0;
  const openSuggestedSwaps = review?.suggestedSwaps.filter((swap) => !review.isApplied(swap)) ?? [];
  const changeCount = review
    ? openSuggestedSwaps.length
    : professorRepairApplied
      ? critic?.appliedSwaps?.length ?? 0
      : requiredChangeCount || critic?.appliedSwaps?.length || 0;

  return (
    <CardImageUrlsProviderV1 imageUrls={mergedImageUrls}>
      <div className="professor-mtg-chamber mb-8">
        <div className="professor-mtg-chamber__inner professor-mtg-chamber__inner--wide relative overflow-hidden p-0">
        <DeckSpotlightProvider>
        <DeckWorkspaceSummary
          commanderName={commander.name}
          commanderImageUrl={mergedImageUrls[commander.name] ?? scryfallNamedImageUrl(commander.name)}
          playstyle={userInputs.playstyle}
          bracket={null}
          grade={null}
          libraryCount={totalCards}
          libraryLegal={validationPass}
          inStockCount={inStockCount}
          buyHereCount={editable?(shopping?.buyHereCount??0):copiesByItem.size}
          onAddInStockToCart={editable?shopping?.addAll:copiesByItem.size > 0 ? addInStockToCart : undefined}
          assessment={headProfessor?.reasoningSummary ?? thesis}
          weakness={headProfessor?.winConditionAssessment}
          requiredChange={
            !professorRepairApplied ? headProfessor?.requiredChanges?.[0] ?? null : null
          }
          changeCount={changeCount}
          onOpenReport={() => setScoreOpen(true)}
          onOpenChanges={() => setWorkspaceTab("changes")}
          profileSpokes={workspaceProfile?.spokes}
          focusedProfile={workspaceFocus}
          onFocusProfile={(key) => {
            setWorkspaceFocus(key);
            setWorkspaceTab("deck");
          }}
          cosProfile={cos?.profile}
          colorBalance={workspaceProfile?.colorBalance}
          primaryWinPaths={customerWinPathsV1(deck?.primaryWinPaths)}
          winSummary={headProfessor?.winConditionAssessment}
          secondaryWinPaths={deck?.secondaryWinPaths}
          earlyTips={gamePlan?.earlyGame}
          midTips={gamePlan?.midGame}
          comboNames={(deck?.primaryWinPaths ?? []).filter((path) => path.includes("+"))}
          deckActions={
            <div className="flex flex-col">
              {editable ? (
                <DeckActionsV1
                  slug={slug}
                  deckKey={deckId ? { deckId } : { buildId }}
                  deckName={commander.name}
                  commanderName={commander.name}
                />
              ) : null}
              {shopping ? (
                <DeckShopActionsV1
                  slug={slug}
                  commanderName={commander.name}
                  buyHereCount={shopping.buyHereCount}
                  needed={shopping.needed}
                  onAddAll={shopping.addAll}
                />
              ) : null}
            </div>
          }
          tokens={
            deckTokens ? (
              <DeckTokensStrip tokens={deckTokens} slug={slug} deckId={deckId} embedded />
            ) : null
          }
          overflow={
            <details className="deck-workspace-more">
              <summary className="professor-mtg-link cursor-pointer text-[11px]">More</summary>
              <div className="deck-workspace-more__menu">
                <button
                  type="button"
                  className="professor-mtg-btn px-3 py-1.5 text-[11px]"
                  onClick={() => {
                    const text = formatSolDirectedDeckListText(grouped);
                    const filename = solDirectedDeckListDownloadFilename(commander.name);
                    downloadTextFile(filename, text);
                  }}
                >
                  Download .txt
                </button>
                <button
                  type="button"
                  className="professor-mtg-btn px-3 py-1.5 text-[11px]"
                  disabled={pdfBusy}
                  onClick={() => {
                    setPdfBusy(true);
                    setPdfError(null);
                    void downloadSolDirectedDeckReportPdf({
                      commanderName: commander.name,
                      bracket: userInputs.bracket,
                      playstyle: userInputs.playstyle,
                      headProfessor,
                      grade: headProfessor
                        ? computeSolDirectedDeckGradeV111({
                            headProfessor,
                            bracket: userInputs.bracket,
                            playstyle: userInputs.playstyle,
                            thesis,
                            primaryWinPaths: deck.primaryWinPaths,
                            audit: validation?.legacyHeuristicAudit ?? null,
                            landCount: telemetry?.landCount ?? null,
                            validationPass,
                          })
                        : null,
                      deckListText: formatSolDirectedDeckListText(grouped),
                      cos,
                      thesis,
                      gamePlan,
                      winPaths: {
                        primary: deck.primaryWinPaths,
                        secondary: deck.secondaryWinPaths,
                      },
                      nonlands: (deck.nonlands ?? []).map((card) => ({
                        name: card.name,
                        primaryArchitectRequirement: card.primaryArchitectRequirement,
                        primaryRole: card.primaryRole,
                        typeLine: card.typeLine,
                      })),
                      lands: deck.lands ?? [],
                      grouped,
                    })
                      .catch(() => {
                        setPdfError("Could not build the PDF. Try again.");
                      })
                      .finally(() => {
                        setPdfBusy(false);
                      });
                  }}
                >
                  {pdfBusy ? "Building PDF…" : "Download PDF"}
                </button>
              </div>
              {pdfError ? <p className="mt-2 text-xs text-red-300">{pdfError}</p> : null}
            </details>
          }
        />

        {review?.notice}

        {editable ? (
          <>
            <DeckWorkspaceTabs
              active={workspaceTab}
              onChange={setWorkspaceTab}
              changeCount={changeCount}
              changesLabel={review ? "Professor swaps" : undefined}
            />

            <div hidden={workspaceTab !== "deck"}>
              <ProfessorDeckEditorPanel
                slug={slug}
                {...(deckId ? { deckId } : { buildId: buildId! })}
                hideHeroTitle
                onShopping={onShopping}
                onTokens={setDeckTokens}
                onWorkspaceProfile={setWorkspaceProfile}
                externalFocus={workspaceFocus}
                onFocusGroupChange={setWorkspaceFocus}
              />
            </div>

            {workspaceTab === "analysis" ? (
              <div className="space-y-5 px-4 py-5 sm:px-6">
                <div className="deck-workspace-analysis-id">
                  <img
                    src={mergedImageUrls[commander.name] ?? scryfallNamedImageUrl(commander.name)}
                    alt=""
                    className="deck-workspace-analysis-id__art"
                  />
                  <dl className="deck-workspace-analysis-id__stats">
                    <div>
                      <dt>Library</dt>
                      <dd>
                        {totalCards}
                        <span className="deck-editor-hero__stat-dim">/99</span>
                      </dd>
                    </div>
                    <div>
                      <dt>In store</dt>
                      <dd className={inStockCount > 0 ? "text-[var(--ok)]" : undefined}>
                        {inStockCount}
                      </dd>
                    </div>
                    <div>
                      <dt>Legality</dt>
                      <dd className={validationPass ? "text-[var(--ok)]" : "text-[var(--bad)]"}>
                        {validationPass ? "Commander legal" : "Needs review"}
                      </dd>
                    </div>
                  </dl>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className={`professor-mtg-tag ${validationPass ? "professor-mtg-tag--ok" : ""}`}>
                    {validationPass ? "Commander OK" : "Review"}
                  </span>
                </div>
                {workspaceProfile?.distribution ? (
                  <DeckDistributionStrip
                    embedded
                    compact
                    distribution={workspaceProfile.distribution}
                    axisLabel="What it does"
                    focused={workspaceFocus}
                    onFocus={(key) => {
                      setWorkspaceFocus(key);
                      if (key) setWorkspaceTab("deck");
                    }}
                  />
                ) : null}
                {workspaceProfile?.colorBalance ? (
                  <ColorBalanceStrip balance={workspaceProfile.colorBalance} />
                ) : null}
                {measureBracket ? (
                  <ProfessorDeckBracketPanel
                    storeSlug={slug}
                    commanderName={commander.name}
                    cards={bracketCards}
                    requestedBracket={userInputs.bracket}
                  />
                ) : (
                  <button
                    type="button"
                    className="professor-mtg-btn px-4 py-2 text-[11px]"
                    onClick={() => setMeasureBracket(true)}
                  >
                    Measure bracket
                  </button>
                )}
                <button
                  type="button"
                  className="professor-mtg-btn px-4 py-2 text-[11px]"
                  onClick={() => setScoreOpen(true)}
                >
                  Open full report
                </button>
              </div>
            ) : null}

            {workspaceTab === "suggestions" ? (
              <div className="px-4 py-5 sm:px-6">
                <ProfessorDeckSwapPanel
                  storeSlug={slug}
                  commanderName={commander.name}
                  commanderColorIdentity={commander.colorIdentity ?? []}
                  cards={bracketCards}
                  requestedBracket={userInputs.bracket}
                />
              </div>
            ) : null}

            {workspaceTab === "changes" && review ? (
              <ReviewSwapList
                summary={critic?.summary}
                requiredChanges={headProfessor?.requiredChanges ?? []}
                swaps={review.suggestedSwaps}
                isApplied={review.isApplied}
                onApply={review.onApply}
              />
            ) : null}

            {workspaceTab === "changes" && !review ? (
              <div className="px-4 py-5 sm:px-6">
                {requiredChangeCount && !professorRepairApplied ? (
                  <ul className="professor-mtg-body mb-4 space-y-1 text-sm">
                    {(headProfessor?.requiredChanges ?? [])
                      .filter((change) => !isInternalDeckNoteV1(change))
                      .map((change) => (
                      <li key={change}>{change}</li>
                    ))}
                  </ul>
                ) : null}
                {critic?.appliedSwaps?.length ? (
                  <ul className="professor-mtg-body space-y-1 text-sm">
                    {critic.appliedSwaps.map((swap) => (
                      <li key={`${swap.cut}->${swap.add}`}>
                        <span className="text-[var(--text-lo)]">
                          <CardMentionV1 name={swap.cut} />
                        </span>
                        {" → "}
                        <span className="text-[var(--accent-hi)]">
                          <CardMentionV1 name={swap.add} /> {swapOutcome(swap)&&<strong>{swapOutcome(swap)}</strong>}
                        </span>
                        {swap.reason ? (
                          <span className="professor-mtg-muted"> — {swap.reason}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="professor-mtg-muted text-sm">No Professor changes on this list.</p>
                )}
              </div>
            ) : null}
          </>
        ) : (
          <>
        <div className="professor-mtg-panel-status flex items-center justify-between gap-3 px-4 py-2 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-[var(--mtg-emerald)] text-xs">✦</span>
            <span className="text-xs tracking-wide text-[var(--mtg-emerald)]">Deck complete</span>
            <span className="professor-mtg-muted hidden text-[10px] sm:inline">
              Green = shop stock · TCG = market price
            </span>
          </div>
          <button type="button" className="professor-mtg-link shrink-0 text-[11px]" onClick={() => setScoreOpen(true)}>
            View results
          </button>
        </div>

        <div className="border-t border-[var(--mtg-stone-border)] px-4 py-4 sm:px-5">
          <ProfessorDeckBracketPanel
            storeSlug={slug}
            commanderName={commander.name}
            cards={bracketCards}
            requestedBracket={userInputs.bracket}
          />
        </div>

        <div className="border-t border-[var(--mtg-stone-border)] px-4 py-4 sm:px-5">
          <ProfessorDeckSwapPanel
            storeSlug={slug}
            commanderName={commander.name}
            commanderColorIdentity={commander.colorIdentity ?? []}
            cards={bracketCards}
            requestedBracket={userInputs.bracket}
          />
        </div>

        <div className="grid grid-cols-1 gap-0 divide-y divide-[var(--mtg-stone-border)] md:grid-cols-2 md:divide-x md:divide-y-0 xl:grid-cols-3">
          {COLUMN_GROUPS.map((categories, colIndex) => (
            <div key={colIndex} className="min-w-0 px-4 py-4 sm:px-5">
              {categories.map((category) => (
                <DeckTypeSection
                  key={category}
                  category={category}
                  cards={grouped[category]}
                  imageUrls={mergedImageUrls}
                  inventoryByName={inventoryByName}
                  tcgPricesByName={tcgPricesByName}
                />
              ))}
            </div>
          ))}
        </div>

        {critic?.appliedSwaps?.length ? (
          <div className="border-t border-[var(--mtg-stone-border)] px-5 py-4 sm:px-6">
            <p className="professor-mtg-label">
              Build history · {critic.appliedSwaps.length} swap
              {critic.appliedSwaps.length === 1 ? "" : "s"}
            </p>
            {critic.summary ? (
              <p className="professor-mtg-muted mt-2 text-xs leading-relaxed">{critic.summary}</p>
            ) : null}
            <ul className="professor-mtg-body mt-3 space-y-1 text-sm">
              {critic.appliedSwaps.slice(0, 16).map((swap) => (
                <li key={`${swap.cut}->${swap.add}`}>
                  <span className="text-[var(--mtg-parchment-muted)]">
                    <CardMentionV1 name={swap.cut} />
                  </span>
                  {" → "}
                  <span className="text-[var(--mtg-gold-bright)]">
                    <CardMentionV1 name={swap.add} /> {swapOutcome(swap)&&<strong>{swapOutcome(swap)}</strong>}
                  </span>
                  {swap.reason ? (
                    <span className="professor-mtg-muted"> — {swap.reason}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
          </>
        )}
        </DeckSpotlightProvider>
      </div>
      </div>

      <ScorePlaystyleModal
        open={scoreOpen}
        onClose={() => setScoreOpen(false)}
        commanderName={commander.name}
        userInputs={userInputs}
        headProfessor={headProfessor}
        thesis={thesis}
        gamePlan={gamePlan}
        winPaths={{
          primary: deck.primaryWinPaths,
          secondary: deck.secondaryWinPaths,
        }}
        validation={validation}
        telemetry={telemetry}
        validationPass={validationPass}
        professorRepairApplied={professorRepairApplied}
        cos={cos}
        storeSlug={slug}
        cardNames={mentionNames}
      />
    </CardImageUrlsProviderV1>
  );
}
