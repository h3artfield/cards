"use client";
import {BudgetReceipt} from "../ProfessorBudget";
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
export function useSavedReview(deck:EditableDeckV1,slug:string,active:boolean) {
  const review = deck.professorReview?.status === "complete" ? deck.professorReview : null;
  const id = review?.buildId || deck.buildId;
  const [source, save] = useState<{ id: string; result?: Result }>();
  useEffect(() => {
    if (!id || !active || source?.id===id) return;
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
  }, [slug, id, active,source?.id]);
  const current = source?.id === id ? source?.result : undefined;
  const verdict = current?.headProfessor;
  const list = current?.constructedDeck;
  const original = review ? "Saved review · revision " + review.atRevision : "Original build";
  const changed = review
    ? review.atRevision !== deck.revision
    : deck.buildId ? !isProfessorEndorsedV1(deck) : deck.editedByUser;
  const differentLeader=list&&(list.commander.oracleId!==deck.commander.oracleId||!!deck.partner);
  const sameRows=(rows:[string,number][])=>JSON.stringify(rows.sort(([a],[b])=>a.localeCompare(b)));
  const differentCards=list&&sameRows(deck.cards.filter(c=>c.board==="mainboard").map(c=>[c.isLand?c.name:c.oracleId||c.name,c.copies]))!==
    sameRows([...list.nonlands.map(c=>[c.oracleId||c.name,1] as [string,number]),...list.lands.map(c=>[c.name,c.copies] as [string,number])]);
  const outdated=changed||differentLeader||differentCards||!!current?.reviewPending;

  return {id,source,current,original,outdated,list,verdict:outdated?null:verdict};
}
export function ProfessorReading({
  deck,
  assessment,
  read,
  ask,
  disabled,
}: {
  deck: EditableDeckV1;
  assessment: ReturnType<typeof useSavedReview>;
  read: string;
  ask: (prompt: string) => void;
  disabled: boolean;
}) {
  const {id,source,current,original,outdated,list,verdict}=assessment;
  const rows = [
    ["Win conditions", verdict?.winConditionAssessment],
    ["Strategy", verdict?.strategyCoherence],
    ["Mana",verdict?.manaAssessment],
    ["Pacing", verdict?.earlyMidLateGameAssessment],
    ["Interaction", verdict?.interactionAssessment],
    ["Recovery", verdict?.resilienceAssessment],
    ["Bracket fit", verdict?.bracketFit],
    ["Options to consider", verdict?.optionalChanges],
    ["Required changes at review", verdict?.requiredChanges],
  ]
    .map(([title, value]) => [String(title), text(value)])
    .filter(([, value]) => value);
  const reasons = outdated ? [] : (list?.nonlands??[]).filter(c=>c.whyInThisDeck);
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
      {outdated && <p role="status">This review does not match the current list. Run a fresh review for these cards.</p>}
      {current && !outdated && (
        <>
          <h4>
            {original}
            {verdict?.grade ? " · " + verdict.grade : ""}
          </h4>
          <p>{verdict?.reasoningSummary}</p>
          {verdict?.budget&&<BudgetReceipt data={verdict.budget}/>}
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
