"use client";
import { useEffect, useState } from "react";
import { isProfessorEndorsedV1 } from "@/lib/professor-deck-editor/legality-v1";
import type { EditableDeckV1 } from "@/lib/professor-deck-editor/types-v1";
import type { SolDirectedBuildResultV111 } from "@/lib/deck-synthesis/professor-sol-directed-build-types-v1-1-1";
import "./professor-reading.css";
type Result = SolDirectedBuildResultV111;
function text(value: unknown): string {
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join("\n");
  return typeof value === "string" ? value.trim() : "";
}
export function ProfessorReading({
  deck,
  slug,
  read,
  ask,
  disabled,
}: {
  deck: EditableDeckV1;
  slug: string;
  read: string;
  ask: (prompt: string) => void;
  disabled: boolean;
}) {
  const review = deck.professorReview?.status === "complete" ? deck.professorReview : null;
  const id = review?.buildId || deck.buildId;
  const [source, save] = useState<{ id: string; result?: Result }>();
  useEffect(() => {
    if (!id) return;
    const abort = new AbortController();
    fetch(
      "/api/store/" +
        encodeURIComponent(slug) +
        "/professor/sol-directed-build?buildId=" +
        encodeURIComponent(id),
      { cache: "no-store", signal: abort.signal },
    )
      .then(async (res) => {
        if (!res.ok) throw Error();
        const body = await res.json();
        if (!abort.signal.aborted) save({ id, result: body.result });
      })
      .catch(() => {
        if (!abort.signal.aborted) save({ id });
      });
    return () => abort.abort();
  }, [slug, id]);
  const current = source?.id === id ? source?.result : undefined;
  const verdict = current?.headProfessor;
  const list = current?.constructedDeck;
  const plan = current?.architectPlan?.gamePlan as
    { earlyGame?: string[]; midGame?: string[]; lateGame?: string[] } | undefined;
  const lands=list?.lands?.reduce((n,c)=>n+(c.copies??1),0);
  const total=lands==null?undefined:lands+(list?.nonlands?.length??0)+(deck.partner?2:1);
  const repaired=current?.professorRepairApplied&&total!=null;
  const rows = [
    ["The plan", current?.architectPlan?.strategicThesis],
    ["Opening turns", plan?.earlyGame],
    ["Building momentum", plan?.midGame],
    ["Closing the game", plan?.lateGame],
    ["Play pattern", list?.expectedPlayPattern],
    ["Primary finish", list?.primaryWinPaths],
    ["Backup lines", list?.secondaryWinPaths],
    ["Win conditions", verdict?.winConditionAssessment],
    ["Strategy", verdict?.strategyCoherence],
    ["Mana", repaired?"The finished build contains "+lands+" lands and "+(list?.nonlands?.length??0)+" nonland spells. The opening-hand guide below uses the current list.":verdict?.manaAssessment],
    ["Pacing", verdict?.earlyMidLateGameAssessment],
    ["Interaction", verdict?.interactionAssessment],
    ["Recovery", verdict?.resilienceAssessment],
    ["Bracket fit", verdict?.bracketFit],
    ["Critic’s notes", current?.critic?.summary],
    ["Options to consider", verdict?.optionalChanges],
    ["Required changes at review", current?.professorRepairApplied ? undefined : verdict?.requiredChanges],
  ]
    .map(([title, value]) => [String(title), text(value)])
    .filter(([, value]) => value);
  const original = review ? "Saved review · revision " + review.atRevision : "Original build";
  const changed = review
    ? deck.buildId
      ? !isProfessorEndorsedV1(deck)
      : review.atRevision !== deck.revision
    : deck.editedByUser;
  const reasons = (
    list?.nonlands ??
    deck.cards
      .filter((c) => c.board === "mainboard")
      .map((c) => ({ name: c.name, whyInThisDeck: c.professor?.whyInThisDeck }))
  ).filter((c) => c.whyInThisDeck);
  return (
    <article className="prof-reading">
      <small>The Professor’s field notes · revision {deck.revision}</small>
      <h3>{deck.commander.name.split(" // ")[0]}</h3>
      {read && (
        <div className="prof-essay">
          <small>Current list</small>
          {read.split(/\n+/).map((line, i, all) => (
            <div key={i}>
              {all.length === 5 && i > 0 && (
                <h4>
                  {
                    [
                      "",
                      "The opening hand",
                      "How you win",
                      "When the plan breaks",
                      "The first change I’d test",
                    ][i]
                  }
                </h4>
              )}
              <p>{line}</p>
            </div>
          ))}
        </div>
      )}
      {id && source?.id !== id && <p>Opening the saved assessment…</p>}
      {id && source?.id === id && !current && (
        <p>I couldn’t retrieve the saved assessment. You can still review the current cards.</p>
      )}
      {current && (
        <>
          <h4>
            {original}
            {verdict?.grade ? " · " + verdict.grade : ""}
          </h4>
          {repaired&&<p><strong>After revisions · {total} cards · {lands} lands</strong><br/>The Professor graded the draft before the final changes. These counts include the command zone.</p>}
          {changed && <p>The list has changed since these notes were written.</p>}
          <p>{verdict?.reasoningSummary}</p>
          {repaired && verdict?.manaAssessment&&<details><summary>Earlier mana assessment · before revisions</summary>
            <p>{verdict.manaAssessment}</p></details>}
          <div className="prof-notes">
            {rows.map(([title, value]) => (
              <div key={title}>
                <h4>{title}</h4>
                <p>{value}</p>
              </div>
            ))}
          </div>
        </>
      )}
      {!!reasons.length && (
        <details>
          <summary>Why these cards made the cut · {reasons.length}</summary>
          {reasons.map((c) => (
            <p key={c.name}>
              <strong>{c.name}</strong> · {c.whyInThisDeck}
            </p>
          ))}
        </details>
      )}
      {!read && !current && !id && (
        <p>
          Get a written review of this exact list, from opening decisions to a backup plan when your best
          threat gets removed.
        </p>
      )}
      <button
        type="button"
        className="pw-chip"
        disabled={disabled}
        onClick={() => ask("Write a full strategic report on my current deck.")}
      >
        {disabled
          ? "Review in progress…"
          : read
            ? "Refresh written review"
            : "Review this list"}{" "}
        ↗
      </button>
    </article>
  );
}
