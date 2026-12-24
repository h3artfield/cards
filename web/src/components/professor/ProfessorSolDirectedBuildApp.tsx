"use client";
import {useCustomer} from "@/context/CustomerContext";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type {
  SolDirectedBuildJobRecordV111,
  SolDirectedBuildStatusV111,
} from "@/lib/deck-synthesis/professor-sol-directed-build-types-v1-1-1";
import {
  readSolDirectedPendingBuild,
  clearSolDirectedPendingBuild,
} from "@/lib/deck-synthesis/professor-sol-directed-pending-build-v1-1-1";
import type { SolDirectedHeadProfessorWholeDeckVerdictV111 } from "@/lib/deck-synthesis/professor-sol-directed-head-professor-v1-1-1";
import type { SolDirectedDeckEnrichmentV111 } from "@/lib/deck-synthesis/professor-sol-directed-deck-enrichment-v1-1-1";
import { ProfessorClientErrorBoundary } from "./ProfessorClientErrorBoundary";
import { ProfessorSolDirectedBuildProgressPanel } from "./ProfessorSolDirectedBuildProgressPanel";
import { ProfessorDeckEditorPanel } from "./deck-editor/ProfessorDeckEditorPanel";
import { DeckLoading } from "./deck-editor/DeckLoading";
import { ProfessorMtgPageShell } from "./ProfessorMtgPageShell";
import { CustomerDeckNavV1 } from "./CustomerDeckNavV1";
import {
  isAllowedSinglesParentOrigin,
  isEmbeddedSinglesFrame,
  openSinglesPageAtTop,
  postToSinglesParent,
  reportSinglesContentHeight,
  setEmbedViewport,
  TGL_SINGLES_SOURCE,
  type TglSinglesInboundMessage,
} from "@/lib/store-inventory/singles-embed-bridge";

export type BuildView = {
  solDirected: true;
  job: SolDirectedBuildJobRecordV111;
  result?: {
    buildId: string;
    status: string;
    commander: { name: string; oracleId: string; colorIdentity: string[] };
    userInputs: {
      bracket: number;
      playstyle: string;
      commanderStyle: string;
      deckPreferences?: string;
    };
    architectPlan: Record<string, unknown> | null;
    retrievalSummary: {
      uniqueCandidateCount: number;
      requirementPoolCounts: Record<string, number>;
      supplyGatePass: boolean;
    } | null;
    constructedDeck: Record<string, unknown> | null;
    critic: {
      summary: string;
      appliedSwaps: Array<{ cut: string; add: string; reason: string }>;
      proposedSwaps?: Array<{ cut: string; add: string; reason: string }>;
      rejectedSwaps?: Array<{ swap: { cut: string; add: string }; reason: string }>;
    } | null;
    headProfessor: SolDirectedHeadProfessorWholeDeckVerdictV111 | null;
    deckEnrichment?: SolDirectedDeckEnrichmentV111 | null;
    professorRepairApplied?: boolean;
    failureCode: string | null;
    failureMessage: string | null;
    validation: {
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
    } | null;
    telemetry: {
      modelCallCount: number;
      architectTokens: number | null;
      constructorTokens: number | null;
      criticTokens: number | null;
      headProfessorTokens: number | null;
      nonlandCount: number | null;
      landCount: number | null;
      candidateUniqueCount: number | null;
    } | null;
    deckScore?: { display: string; w: number | null; reason: string | null; namedLineWins: number | null; trials: number | null } | null;
    suggestedSwaps?: Array<{ cut: string; add: string; reason: string }> | null;
  };
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Survives React Strict Mode remount so we only start one build POST per navigation. */
const pendingStartInflight = new Set<string>();

export function ProfessorSolDirectedBuildApp({ slug }: { slug: string }) {
  const {customer,loading:authLoading}=useCustomer();
  const handoff=JSON.stringify([slug,customer?.id]);
  const router = useRouter();
  const searchParams = useSearchParams();
  const buildIdParam = searchParams.get("buildId");
  const startPending = searchParams.get("start") === "1";
  const apiBase = `/api/store/${slug}/professor/sol-directed-build`;

  const [buildId, setBuildId] = useState<string | null>(buildIdParam);
  const [pendingCommanderName, setPendingCommanderName] = useState<string | null>(null);
  const [view, setView] = useState<BuildView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const poll = useCallback(async () => {
    if (!buildId) return null;
    const res = await fetch(`${apiBase}?buildId=${encodeURIComponent(buildId)}`);
    const data = (await res.json()) as BuildView & { error?: string };
    if (!res.ok) throw new Error(data.error ?? "Failed to load build");
    setView(data);
    return data;
  }, [apiBase, buildId]);

  useEffect(() => {
    if (!startPending || buildIdParam || authLoading) return;
    let cancelled=false;
    const frame=requestAnimationFrame(()=>{
      const inflightKey = `${handoff}:start`;
      if (pendingStartInflight.has(inflightKey)) return;
      pendingStartInflight.add(inflightKey);

      const pending = readSolDirectedPendingBuild(handoff);
      if (!pending) {
        pendingStartInflight.delete(inflightKey);
        setError("No build in progress — start a new deck from the setup page.");
        setLoading(false);
        return;
      }

      setPendingCommanderName(pending.commanderName);
      setLoading(false);

      void (async () => {
        try {
          const res = await fetch(apiBase, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ start: pending }),
          });
          const data = (await res.json()) as BuildView & { error?: string };
          if (!res.ok) throw new Error(data.error ?? "Failed to start build");
          clearSolDirectedPendingBuild(handoff);
          if(cancelled)return;
          setBuildId(data.job.buildId);
          setView(data);
          router.replace(`/s/${slug}/inventory/professor/build?buildId=${data.job.buildId}`);
        } catch (e) {
          if(!cancelled)setError(e instanceof Error ? e.message : "Unknown error");
        } finally {
          pendingStartInflight.delete(inflightKey);
        }
      })();
    });
    return ()=>{cancelled=true;cancelAnimationFrame(frame)};
  }, [apiBase, buildIdParam, router, slug, startPending, authLoading, handoff]);

  useEffect(() => {
    if (!buildId) return;

    let cancelled = false;
    void (async () => {
      try {
        let current = await poll();
        while (!cancelled && current && !["COMPLETE", "FAILED"].includes(current.job.status)) {
          await sleep(1500);
          current = await poll();
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Unknown error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [buildId, poll]);

  const status = (view?.job.status ?? "CREATED") as SolDirectedBuildStatusV111;
  const statusLabel = view?.job.statusLabel ?? "Starting build…";
  const commanderName = view?.job.commanderName ?? pendingCommanderName ?? undefined;
  const isComplete = view?.job.status === "COMPLETE";
  const isFailed = view?.job.status === "FAILED";
  const failureMessage = view?.result?.failureMessage ?? view?.job.failureMessage ?? null;
  const openingDeck = Boolean(buildId) && !view && !error;
  const showProgress = Boolean(view) && !isComplete && !isFailed;

  useLayoutEffect(() => {
    openSinglesPageAtTop();
    const frame = window.requestAnimationFrame(openSinglesPageAtTop);
    const timers = [0, 80, 240].map((ms) => window.setTimeout(openSinglesPageAtTop, ms));
    return () => {
      window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [buildId, showProgress, startPending]);

  useEffect(() => {
    if (!isEmbeddedSinglesFrame()) return;
    function onMessage(event: MessageEvent) {
      if (!isAllowedSinglesParentOrigin(event.origin)) return;
      const message = event.data as TglSinglesInboundMessage | null;
      if (!message || message.source !== TGL_SINGLES_SOURCE || message.type !== "viewport") return;
      if (Number.isFinite(message.top) && Number.isFinite(message.height)) {
        setEmbedViewport({ top: message.top, height: message.height });
      }
    }
    window.addEventListener("message", onMessage);
    postToSinglesParent({ source: TGL_SINGLES_SOURCE, type: "ready" });
    reportSinglesContentHeight(true);
    const timer = window.setInterval(() => reportSinglesContentHeight(), 500);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(timer);
    };
  }, [showProgress, openingDeck, isComplete]);

  if (!buildId && !startPending) {
    return (
      <ProfessorMtgPageShell identity>
        <div className="flex flex-1 items-center justify-center">
          <p className="text-red-400/90">Missing build ID — start a new deck from the Professor setup page.</p>
        </div>
      </ProfessorMtgPageShell>
    );
  }

  return (
    <ProfessorMtgPageShell identity>
      {/* Same column as the deck chamber: max width and page gutter. The menu
          then takes the commander card's own inline inset, so Dashboard lines
          up with the card instead of the viewport edge. */}
      <div className="mx-auto flex w-full max-w-[90rem] flex-1 flex-col px-3 sm:px-4">
      <header className="deck-chamber-align pt-1 pb-1">
        <CustomerDeckNavV1
          slug={slug}
          after={
            <Link
              href={`/s/${encodeURIComponent(slug)}/collection?view=decks`}
              className="professor-mtg-link inline-flex min-h-11 items-center text-xs"
            >
              ← Deck list
            </Link>
          }
        />
      </header>

      <main className="w-full flex-1 pb-16 pt-1">
        {openingDeck ? <DeckLoading label="Opening your deck…" /> : null}
        {showProgress ? (
          <ProfessorSolDirectedBuildProgressPanel
            status={status}
            statusLabel={statusLabel}
            commanderName={commanderName}
            buildId={buildId ?? undefined}
            mode={view?.job.userInputs?.mode === "optimize" ? "optimize" : "build"}
          />
        ) : null}

        {error ? (
          <div className="professor-mtg-card mx-auto max-w-2xl border-red-900/40 p-6 text-red-300/90">{error}</div>
        ) : null}

        {isFailed && failureMessage ? (
          <div className="professor-mtg-card mx-auto mb-8 max-w-2xl border-red-900/35 p-6">
            <p className="professor-mtg-label text-red-300/90">Build failed</p>
            <p className="mt-2 text-sm text-[var(--mtg-parchment-muted)]">{failureMessage}</p>
            {view?.result?.headProfessor?.requiredChanges?.length ? (
              <div className="mt-4">
                <p className="professor-mtg-label text-xs">Professor required fixes</p>
                <ul className="mt-2 space-y-1 text-xs text-[var(--mtg-parchment-muted)]">
                  {view?.result?.headProfessor?.requiredChanges.slice(0, 8).map((change) => (
                    <li key={change}>{change}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {view?.result?.validation?.violations?.length ? (
              <ul className="mt-4 space-y-1 text-xs text-neutral-400">
                {view.result.validation.violations.slice(0, 12).map((violation) => (
                  <li key={violation}>{violation}</li>
                ))}
              </ul>
            ) : null}
            <button
              type="button"
              className="professor-mtg-btn mt-6 px-4 py-2 text-sm"
              onClick={() => router.push(`/s/${slug}/inventory/professor`)}
            >
              Try again
            </button>
          </div>
        ) : null}

        {isComplete && !view?.result && !error ? (
          <div className="professor-mtg-card mx-auto max-w-2xl border-red-900/40 p-6">
            <p className="professor-mtg-label text-red-300/90">The build finished, but the list could not be recovered</p>
            <p className="mt-2 text-sm text-[var(--mtg-parchment-muted)]">
              Refresh this page to try again. The job was saved — the cards may still be on My decks.
            </p>
          </div>
        ) : null}

        {isComplete && view?.result ? (
          <ProfessorClientErrorBoundary>
            {view.result.deckScore ? (
              <details className="professor-mtg-card mx-auto mb-3 max-w-2xl p-3">
                <summary className="professor-mtg-label cursor-pointer">Original build · simulation score</summary>
                <p className="mt-2 text-3xl font-semibold tracking-wide">{view.result.deckScore.display}</p>
                <p className="mt-2 text-sm text-[var(--mtg-parchment-muted)]">{view.result.deckScore.w == null ? view.result.deckScore.reason : "The first digit is the original bracket. The remaining digits summarize unopposed trials with named cards. The live Structure score measures consistency separately."}</p>
                {view.result.deckScore.w != null ? (
                  <p className="mt-1 text-xs text-[var(--mtg-parchment-muted)]">
                    Wins involving named cards · {view.result.deckScore.namedLineWins} of {view.result.deckScore.trials} trials.
                  </p>
                ) : null}
              </details>
            ) : null}
            <ProfessorDeckEditorPanel slug={slug} buildId={buildId ?? view.job.buildId} />
          </ProfessorClientErrorBoundary>
        ) : null}

        {loading && !view && !error ? (
          <p className="professor-mtg-muted mt-4 text-center text-sm italic">Connecting…</p>
        ) : null}
      </main>
      </div>
    </ProfessorMtgPageShell>
  );
}
