"use client";

import { Suspense } from "react";
import { ProfessorSolDirectedBuildApp } from "@/components/professor/ProfessorSolDirectedBuildApp";
import { ProfessorMtgPageShell } from "@/components/professor/ProfessorMtgPageShell";
import { DeckLoading } from "@/components/professor/deck-editor/DeckLoading";
import { RequireCustomerForDeckBuild } from "@/components/store-inventory/RequireCustomerForDeckBuild";
import { deckBuildReturnPath } from "@/lib/store-inventory/deck-build-auth";

function Loading() {
  return (
    <ProfessorMtgPageShell identity>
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
      <Suspense fallback={<Loading />}>
        <ProfessorSolDirectedBuildApp slug={slug} />
      </Suspense>
    </RequireCustomerForDeckBuild>
  );
}
