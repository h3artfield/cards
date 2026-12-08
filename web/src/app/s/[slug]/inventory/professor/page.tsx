"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { ProfessorBrewSetupApp } from "@/components/professor/ProfessorBrewSetupApp";
import { ProfessorMtgPageShell } from "@/components/professor/ProfessorMtgPageShell";
function Loading() {
  return (
    <ProfessorMtgPageShell>
      <div className="flex flex-1 items-center justify-center">
        <p className="professor-mtg-muted text-sm italic">Loading…</p>
      </div>
    </ProfessorMtgPageShell>
  );
}

function Content() {
  const { slug } = useParams<{ slug: string }>();
  const search = useSearchParams();
  if (!slug) {
    return (
      <ProfessorMtgPageShell>
        <div className="flex flex-1 items-center justify-center">
          <p className="text-red-400/90">Store not found</p>
        </div>
      </ProfessorMtgPageShell>
    );
  }
  // The Professor is the default builder. The 3D table is chosen on this page.
  // The table's "Advanced options" link returns here with its commander and the options open.
  return (
    <ProfessorBrewSetupApp
      slug={slug}
      initialCommander={search.get("commander")?.trim() || undefined}
      initialAdvanced={search.get("advanced") === "1"}
    />
  );
}

export default function ProfessorBrewPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
