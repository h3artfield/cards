"use client";
import { useEffect, useState, useRef, type CSSProperties } from "react";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { Redesign } from "@/lib/professor-deck-editor/retheme";
import type { diagnose } from "@/lib/professor-deck-editor/workshop";
import "./theme-preview.css";

import type { Plan } from "@/lib/professor-deck-editor/workshop";
export type Arrival = { revision: number; replaced: Record<string, string>; images: Record<string, string> };

export function swapFilm(plans: Plan[]) {
  return plans.flatMap((p) => (p.out ? [{ out: p.out.name, add: p.add.name }] : []));
}

type Report = ReturnType<typeof diagnose>;
export type Proposal = { draft: Redesign; after: Report; locks: string; target: number };
function Print({ name, images, leave }: { name: string; images: Record<string, string>; leave?: boolean }) {
  const fallback = scryfallNamedImageUrl(name);
  return (
    <div className={leave ? "rt-out" : "rt-in"}>
      <span>{name}</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={images[name] || fallback}
        alt=""
        referrerPolicy="no-referrer"
        onError={(e) => {
          if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
          else e.currentTarget.hidden = true;
        }}
      />
    </div>
  );
}

export function ExchangeHand({
  draft,
  images,
}: {
  draft: { changes: { out: string; add: string }[]; images?: Record<string, string> };
  images?: Record<string, string>;
}) {
  const [page, show] = useState(0);
  const [playing, play] = useState(false);
  const [cycle, replay] = useState(0);
  const group = 4;
  const end = Math.ceil(draft.changes.length / group) - 1;
  const current = draft.changes.slice(page * group, (page + 1) * group);
  const all = { ...images, ...draft.images };
  useEffect(() => {
    if (!playing || page >= end) return;
    const timer = setTimeout(() => show(page + 1), 3500);
    return () => clearTimeout(timer);
  }, [playing, page, end]);
  const advance = (n: number) => {
    play(false);
    show(n);
  };
  if (draft.changes.length === 1) {
    const { out, add } = current[0];
    return (
      <div className="rt-theatre rt-solo">
        <div className="rt-caption">
          <small>Swap preview</small>
          <button type="button" onClick={() => replay(cycle + 1)}>
            Replay ↻
          </button>
        </div>
        <div className="rt-duet" key={cycle}>
          <div>
            <div className="rt-place">
              <Print name={out} images={all} leave />
            </div>
            <small>Out</small>
            <b>{out}</b>
          </div>
          <span aria-hidden>→</span>
          <div>
            <div className="rt-place">
              <Print name={add} images={all} />
            </div>
            <small>In</small>
            <b>{add}</b>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="rt-theatre">
      <div className="rt-caption">
        <small>Swap preview</small>
        <span>
          {page * group + 1}–{page * group + current.length} of {draft.changes.length}
        </span>
      </div>
      <div className="rt-hand" key={cycle + "-" + page}>
        {current.map(({ out, add }, i) => (
          <div
            className="rt-place"
            key={i}
            style={
              {
                "--i": i,
                "--lean": (i - (current.length - 1) / 2) * 5 + "deg",
                "--drop": Math.abs(i - (current.length - 1) / 2) * 7 + "px",
              } as CSSProperties
            }
          >
            <Print name={out} images={all} leave />
            <Print name={add} images={all} />
          </div>
        ))}
      </div>
      <div className="rt-list">
        {current.map(({ out, add }, i) => (
          <div key={i}>
            <span>{out}</span>
            <b aria-hidden>→</b>
            <span>{add}</span>
          </div>
        ))}
      </div>
      <div className="rt-nav">
        <button type="button" disabled={page === 0} onClick={() => advance(page - 1)}>
          Prev
        </button>
        <button type="button" onClick={() => replay(cycle + 1)}>
          Replay
        </button>
        {end > 0 && (
          <button
            type="button"
            onClick={() => {
              if (page === end) {
                show(0);
                play(true);
              } else play(!playing);
            }}
          >
            {playing && page !== end ? "Pause" : "Play all"}
          </button>
        )}
        <button type="button" disabled={page === end} onClick={() => advance(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}

export function ThemePreview({
  proposal,
  before,
  images,
  apply,
  cancel,
  blocked,
  keep,
}: {
  proposal: Proposal;
  before: Report;
  images?: Record<string, string>;
  apply: () => void;
  cancel: () => void;
  blocked: string;
  keep: () => void;
}) {
  const { draft, after } = proposal;
  const section = useRef<HTMLElement>(null);
  const { request, changes } = draft;
  useEffect(() => {
    section.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const transition = changes.find((c) => c.slot === "Commander");
  const landChanges = changes.filter((c) => c.slot === "Mana").length;
  return (
    <section className="rt-panel" aria-label="Redesign preview" ref={section}>
      <div className="rt-plan">
        <small>Professor · redesign preview</small>
        <h3>
          {request.from} → {request.to}
        </h3>
        <p>
          {draft.count} {request.to} creatures in the library · {draft.retained} original cards kept ·{" "}
          {landChanges} lands changed
        </p>
        <ol>
          {draft.plan.map((line, i) => (
            <li key={line}>
              <strong>{["Command zone", "Build the engine", "Close the game"][i]}</strong>
              {line}
            </li>
          ))}
        </ol>
        <details>
          <summary>Review all {changes.length} changes and reasons</summary>
          <div className="rt-ledger">
            {changes.map((c, i) => (
              <div key={i}>
                <strong>
                  {c.out} → {c.add}
                </strong>
                <p>{c.reason}</p>
              </div>
            ))}
          </div>
        </details>
        <details>
          <summary>Check the new plan · {draft.considered} candidates</summary>
          <p>
            Verified 100 slots, color identity, singleton limits and an undo back to this list. Commander
            combos and bracket need a fresh check after applying.
          </p>
          <p>
            Average spell cost {before.avg.toFixed(1)} → {after.avg.toFixed(1)}. Chance of a two-mana or
            cheaper spell in seven {before.early}% → {after.early}%.
          </p>
          <div className="rt-roles">
            {after.groups.map((g, i) => (
              <span key={g.job}>
                {g.job} {before.groups[i].total} → {g.total}
              </span>
            ))}
          </div>
          {after.groups
            .filter((g) => g.total < g.target)
            .map((g) => (
              <p key={g.job}>
                {g.job} is {g.target - g.total} below the suggested {g.target}.
              </p>
            ))}
        </details>
      </div>
      <ExchangeHand draft={draft} images={images} />
      <div className="rt-commit">
        {blocked ? (
          <p role="alert">{blocked}</p>
        ) : (
          <p>
            {transition ? "Changes commander to " + transition.add + ". " : ""}Your saved deck stays unchanged
            until you apply.
          </p>
        )}
        <button type="button" disabled={!!blocked} className="pw-primary" onClick={apply}>
          Apply {changes.length} changes
        </button>
        {transition && !blocked && (
          <button type="button" onClick={keep}>
            Try keeping {transition.out.split(",")[0]}
          </button>
        )}
        <button type="button" onClick={cancel}>
          Dismiss
        </button>
      </div>
    </section>
  );
}
