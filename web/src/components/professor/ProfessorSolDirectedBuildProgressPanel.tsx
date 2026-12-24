"use client";

import { useEffect, useState } from "react";
import type { SolDirectedBuildStatusV111 } from "@/lib/deck-synthesis/professor-sol-directed-build-types-v1-1-1";
import {
  solDirectedBuildProgressPercent,
  solDirectedBuildStageState,
  solDirectedBuildStatusLabel,
  solDirectedProgressStages,
} from "@/lib/deck-synthesis/professor-sol-directed-build-progress-v1-1-1";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import {
  MTG_WAIT_FACT_MS_V1,
  shuffledMtgWaitFactsV1,
  type MtgWaitFactV1,
} from "@/lib/professor-deck-editor/mtg-wait-facts-v1";
import { MorphingManaPips } from "./deck-editor/ManaPipMark";
import { openSinglesPageAtTop } from "@/lib/store-inventory/singles-embed-bridge";
import "./deck-editor/workshop.css";
import "./professor-build-wait.css";

function stageIcon(state: "active" | "done" | "pending"): string {
  if (state === "done") return "✓";
  if (state === "active") return "◆";
  return "○";
}

export function ProfessorSolDirectedBuildProgressPanel({
  status,
  statusLabel,
  commanderName,
  buildId,
  mode,
}: {
  status: SolDirectedBuildStatusV111;
  statusLabel?: string;
  commanderName?: string;
  buildId?: string;
  mode?: "build" | "optimize";
}) {
  const percent = solDirectedBuildProgressPercent(status, mode);
  const label = statusLabel ?? solDirectedBuildStatusLabel(status);
  const stages = solDirectedProgressStages(mode);
  const [facts] = useState<MtgWaitFactV1[]>(() => shuffledMtgWaitFactsV1());
  const [index, setIndex] = useState(0);
  const fact = facts[index % facts.length]!;

  useEffect(() => {
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % facts.length);
    }, MTG_WAIT_FACT_MS_V1);
    return () => window.clearInterval(timer);
  }, [facts.length]);

  useEffect(() => {
    openSinglesPageAtTop();
    const frame = window.requestAnimationFrame(openSinglesPageAtTop);
    const timers = [0, 80, 240].map((ms) => window.setTimeout(openSinglesPageAtTop, ms));
    return () => {
      window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [buildId, commanderName]);

  return (
    <div className="build-wait pw">
      <div className="build-wait__hero" role="status" aria-live="polite" aria-atomic="true">
        <MorphingManaPips />
        <div>
          {commanderName ? <p className="build-wait__commander">{commanderName}</p> : null}
          <p className="build-wait__label">{label}</p>
          <p className="build-wait__percent">{percent}%</p>
        </div>
      </div>

      <div className="build-wait__bar" role="progressbar" aria-label="Deck build" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${percent}%` }} />
      </div>

      <ol className="build-wait__stages">
        {stages
          .filter((stage) => stage.status !== "COMPLETE")
          .map((stage) => {
            const state = solDirectedBuildStageState({ status, stageStatus: stage.status, mode });
            return (
              <li key={stage.status} data-state={state}>
                <span aria-hidden="true">{stageIcon(state)}</span>
                {stage.label}
              </li>
            );
          })}
      </ol>

      <article className="build-wait__note" key={fact.title}>
        {fact.cardName ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            key={fact.cardName}
            src={scryfallNamedImageUrl(fact.cardName)}
            alt=""
            referrerPolicy="no-referrer"
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
          />
        ) : null}
        <div>
          <small>{fact.kind === "card" ? "Card" : fact.kind === "rule" ? "Rule" : fact.kind === "lore" ? "Lore" : "Fact"}</small>
          <h3>{fact.title}</h3>
          <p>{fact.body}</p>
        </div>
      </article>

      {buildId ? <p className="build-wait__id">{buildId}</p> : null}
    </div>
  );
}
