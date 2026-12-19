"use client";

import { Suspense, useLayoutEffect } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { CustomerDeckNavV1 } from "@/components/professor/CustomerDeckNavV1";
import { ProfessorClientErrorBoundary } from "@/components/professor/ProfessorClientErrorBoundary";
import { ProfessorMtgPageShell } from "@/components/professor/ProfessorMtgPageShell";
import { HandDeckWorkspace } from "@/components/professor/HandDeckWorkspace";
import { DeckLoading } from "@/components/professor/deck-editor/DeckLoading";
import { RequireCustomerForDeckBuild } from "@/components/store-inventory/RequireCustomerForDeckBuild";

function Loading() {
  return (
    <ProfessorMtgPageShell identity>
      <DeckLoading label="Opening your deck…" />
    </ProfessorMtgPageShell>
  );
}

function DeckOpensAtTop({ deckId }: { deckId: string }) {
  useLayoutEffect(() => {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    const reset = () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    reset();
    const frame = window.requestAnimationFrame(reset);
    const timers = [0, 60].map((ms) => window.setTimeout(reset, ms));
    return () => {
      window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [deckId]);
  return null;
}

function Content() {
  const { slug, deckId } = useParams<{ slug: string; deckId: string }>();
  if (!slug || !deckId) {
    return (
      <ProfessorMtgPageShell identity>
        <div className="flex flex-1 items-center justify-center">
          <p className="text-red-400/90">Deck not found</p>
        </div>
      </ProfessorMtgPageShell>
    );
  }

  return (
    <ProfessorMtgPageShell identity>
      <RequireCustomerForDeckBuild
        slug={slug}
        returnPath={`/s/${slug}/decks/${deckId}`}
        fallback={<DeckLoading label="Opening your deck…" />}
      >
        <DeckOpensAtTop deckId={deckId} />
        <div className="mx-auto w-full flex-1 px-4 pt-1 pb-6 sm:px-6 lg:px-8">
          <div className="deck-chamber-align">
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
          </div>
          <div className="professor-mtg-chamber__inner professor-mtg-chamber__inner--wide professor-mtg-chamber__inner--art mt-1 overflow-hidden">
            <ProfessorClientErrorBoundary
              fallbackTitle="Could not open the editor"
              fallbackBody="The deck was saved. Refresh to try opening it again."
            >
              <HandDeckWorkspace slug={slug} deckId={deckId} />
            </ProfessorClientErrorBoundary>
          </div>
        </div>
      </RequireCustomerForDeckBuild>
    </ProfessorMtgPageShell>
  );
}

export default function HandDeckPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
