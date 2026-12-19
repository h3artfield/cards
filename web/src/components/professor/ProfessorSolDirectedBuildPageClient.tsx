"use client";

import { Suspense, useLayoutEffect } from "react";
import { ProfessorSolDirectedBuildApp } from "@/components/professor/ProfessorSolDirectedBuildApp";
import { ProfessorMtgPageShell } from "@/components/professor/ProfessorMtgPageShell";
import { DeckLoading } from "@/components/professor/deck-editor/DeckLoading";
import { RequireCustomerForDeckBuild } from "@/components/store-inventory/RequireCustomerForDeckBuild";
import { deckBuildReturnPath } from "@/lib/store-inventory/deck-build-auth";
import { openSinglesPageAtTop } from "@/lib/store-inventory/singles-embed-bridge";

function OpensAtTop() {
  useLayoutEffect(() => {
    openSinglesPageAtTop();
    const frame = window.requestAnimationFrame(openSinglesPageAtTop);
    const timers = [0, 80, 240].map((ms) => window.setTimeout(openSinglesPageAtTop, ms));
    return () => {
      window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);
  return null;
}

function Loading() {
  return (
    <ProfessorMtgPageShell identity>
      <OpensAtTop />
      <DeckLoading label="Opening your deck…" />
    </ProfessorMtgPageShell>
  );
}

export function ProfessorSolDirectedBuildPageClient({ slug }: { slug: string }) {
  return (
    <RequireCustomerForDeckBuild
      slug={slug}
      returnPath={`${deckBuildReturnPath(slug, "professor/build")}?start=1`}
      fallback={<Loading />}
    >
      <OpensAtTop />
      <Suspense fallback={<Loading />}>
        <ProfessorSolDirectedBuildApp slug={slug} />
      </Suspense>
    </RequireCustomerForDeckBuild>
  );
}
