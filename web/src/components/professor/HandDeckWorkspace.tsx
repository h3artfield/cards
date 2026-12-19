"use client";

import Link from "next/link";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SolDirectedBuildStatusV111 } from "@/lib/deck-synthesis/professor-sol-directed-build-types-v1-1-1";
import type { ReviewProgress } from "@/lib/professor-deck-editor/review-swap-v1";
import { ProfessorDeckEditorPanel } from "./deck-editor/ProfessorDeckEditorPanel";
import type { BuildView } from "./ProfessorSolDirectedBuildApp";
import { ProfessorSolDirectedBuildProgressPanel } from "./ProfessorSolDirectedBuildProgressPanel";

type ReviewState = {
  review: ReviewProgress | null;
  revision: number;
  stale: boolean;
  mainboardNames: string[];
  view: BuildView | null;
};

const POLL_MS = 2000;

/**
 * A hand-built or imported deck stays on the same editor. Reports stay blank
 * until the Professor finishes an analysis, then that same page shows them.
 */
export function HandDeckWorkspace({ slug, deckId }: { slug: string; deckId: string }) {
  const endpoint = `/api/store/${slug}/professor/deck-review`;
  const [state, setState] = useState<ReviewState | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const sawComplete = useRef(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const res = await fetch(`${endpoint}?deckId=${encodeURIComponent(deckId)}`, { signal });
      const data = (await res.json().catch(() => null)) as (ReviewState & { error?: string }) | null;
      if (!res.ok || !data) throw new Error(data?.error ?? "Could not load the review");
      return data;
    },
    [deckId, endpoint],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setState(null);
      });
    return () => controller.abort();
  }, [load]);

  const running =
    state?.review?.status === "running" && !["COMPLETE", "FAILED"].includes(state.view?.job.status ?? "");

  useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      load(controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) setState(data);
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [load, running, state]);

  useEffect(() => {
    if (state?.review?.status !== "complete" || sawComplete.current) return;
    sawComplete.current = true;
    setEditorKey((key) => key + 1);
  }, [state?.review?.status]);

  const job = state?.view?.job;

  return (
    <>
      <div className="px-4 py-3 sm:px-5 lg:px-8">
        <Link
          href={`/s/${encodeURIComponent(slug)}/collection?view=decks`}
          className="professor-mtg-link text-sm"
        >
          ← My decks
        </Link>
      </div>
      {running && job ? (
        <ProfessorSolDirectedBuildProgressPanel
          status={job.status as SolDirectedBuildStatusV111}
          statusLabel={job.statusLabel}
          commanderName={job.commanderName}
          buildId={job.buildId}
          mode="optimize"
        />
      ) : null}
      <ProfessorDeckEditorPanel key={editorKey} slug={slug} deckId={deckId} />
    </>
  );
}
