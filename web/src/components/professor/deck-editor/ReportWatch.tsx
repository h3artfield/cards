"use client";

import { OpeningHistory } from "./TrainingTable";
import { adviseHand } from "@/lib/professor-deck-editor/experiments";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import type { Bulletin } from "@/lib/professor-deck-editor/bulletins";
import type { BridgeRow } from "@/lib/professor-deck-editor/deck-bridge";
import { listKey } from "@/lib/professor-deck-editor/matched-hands";
import "./experiments.css";

export function HandCoach({
  first,
  held,
  bottom,
  owed,
  kept,
  library,
}: {
  first: boolean;
  held: Piece[];
  bottom: number[];
  owed: number;
  kept: boolean;
  library: Piece[];
}) {
  const a = adviseHand(held, bottom, owed, kept, library);
  return (
    <section className="ex-coach" aria-label="Opening hand coach">
      <small>
        Professor · {a.lands} land {a.lands === 1 ? "option" : "options"}
      </small>
      <b>{a.call}</b>
      {a.bottom && <p>Consider putting {a.bottom} back first. Check whether it’s essential to your plan.</p>}
      <p>
        {a.early
          ? "Your current colors cover " +
            a.early +
            " within two land drops. " +
            (a.reason === "Ramp"
              ? "Use it to accelerate if the table is quiet."
              : a.reason === "Answers"
                ? "Consider keeping mana open for a threat."
                : "Check the timing and any targets first.")
          : "I can’t confirm an early spell from these lands alone."}{" "}
        {a.blocked && "Check the land count, colors and alternate costs for " + a.blocked + "."}
      </p>
      {a.chance !== null && (
        <p>
          {a.chance}% to see another land option in the next two draws from the shuffled library.{" "}
          {a.lands >= 5
            ? "Watch for flooding."
            : a.lands < 3
              ? "Missing the next drop can delay your commander."
              : ""}
        </p>
      )}
      {first && !kept && <OpeningHistory hand={held} lands={a.lands} early={!!a.early} />}
      <details>
        <summary>Assumptions</summary>
        <p>
          This reads the cards you kept and the composition of the unseen library. It never looks at draw
          order. It counts modal lands as lands and ignores tap timing, conditional mana and extra costs.
        </p>
      </details>
    </section>
  );
}

export function ReportWatch({
  workspace,
  cards,
  feed,
  notices,
  floor,
  rows,
  ready,
  updates,
  experiment,
}: {
  workspace: import("@/hooks/usePlayerWorkspace").Workspace;
  cards: Piece[];
  feed: { latest: string | null };
  notices: Bulletin[];
  floor: number;
  rows: BridgeRow[];
  ready: boolean;
  updates: () => void;
  experiment: () => void;
}) {
  const old=workspace.values.watch;
  const version = listKey(cards);
  const current = notices.map((n) => [n.sourceUrl, n.cardName, n.type, n.effectiveAt, n.fact].join("|"));
  const news = notices.filter((n, i) => !old?.notices.includes(current[i]));
  const prices: Record<string, number> = Object.create(null);
  const moves: string[] = [];
  for (const row of rows) {
    for (const item of row.offers) {
      const id = item.inventoryItemId;
      prices[id] = item.unitPrice;
      const before = old?.prices[id];
      if (typeof before === "number" && before !== item.unitPrice)
        moves.push(
          row.card.name +
            (item.setCode ? " · " + item.setCode : "") +
            " $" +
            before.toFixed(2) +
            " → $" +
            item.unitPrice.toFixed(2),
        );
    }
  }
  function save() {
    const snap = { at: new Date().toISOString(), version, notices: current, floor, prices };
    workspace.put("watch",snap);
  }
  return (
    <section className="ex-watch">
      <small>
        Report watch · {old ? "Compared with " + new Date(old.at).toLocaleDateString() : "First review"}
      </small>
      <h3>
        {old && version !== old.version
          ? "Your list changed"
          : old && old.floor === floor && news.length + moves.length === 0 && ready
            ? "No new matches in this check"
            : "What changed for this list?"}
      </h3>
      {old && floor !== old.floor && (
        <p>
          Estimated bracket moved from {old.floor} to {floor}. Check the full assessment.
        </p>
      )}
      <p>
        {news.length} {old ? "new or updated" : "relevant"} notices · {Object.keys(prices).length} shop
        listings checked. {!ready && "Waiting for the latest list and inventory."}{" "}
        {feed.latest
          ? "Feed checked " + new Date(feed.latest).toLocaleString() + "."
          : "Recent feed verification is unavailable."}
      </p>
      {news.slice(0, 2).map((n, i) => (
        <p key={i}>
          <b>{n.cardName || n.title}</b> · {n.fact}
        </p>
      ))}
      {moves.length > 0 && (
        <details open>
          <summary>{moves.length} price changes on matching shop listings</summary>
          {moves.map((m, i) => (
            <p key={i}>{m}</p>
          ))}
        </details>
      )}
      <div className="ex-row">
        <button type="button" onClick={updates}>
          Review notices
        </button>
        <button type="button" onClick={experiment}>
          Test alternatives
        </button>
        <button type="button" disabled={!ready||!workspace.ready} onClick={save}>
          {old ? "Mark reviewed" : "Save baseline"}
        </button>
      </div>
      <p>
        This comparison is saved with your deck. Compares available listings for this list at review time. Unavailable
        listings and unverified prices are omitted.
      </p>
      {workspace.error && <p role="alert">{workspace.error}</p>}
    </section>
  );
}
