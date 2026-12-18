"use client";

import { useEffect, useRef, useState } from "react";
import type { CommanderBracketRubricResult } from "@/lib/commander-bracket-rubric/v1/types";
import { COMMANDER_BRACKET_META_V1 } from "@/lib/bracket-policy/commander-bracket-snapshot-v1";
import { BRACKET_SOURCE } from "@/lib/bracket-policy/december-2026";
import "./bracket-check.css";
import { BracketStamp } from "./BracketStamp";

type Report = {
  bracket: CommanderBracketRubricResult;
  unresolved: string[];
  stamped?: boolean;
  provisional?: boolean;
};
type Props = {
  storeSlug: string;
  commanderName: string;
  partnerName?: string | null;
  cards: Array<{ name: string; copies?: number }>;
  requestedBracket?: number | null;
  declared?: number;
  stamp?: { query: string; revision: number };
  onMeasured?: (bracket: number) => void;
};

export function useBracketCheck({
  storeSlug,
  commanderName,
  partnerName,
  cards,
  declared,
  stamp,
  onMeasured,
}: Props) {
  const count = 1 + Number(Boolean(partnerName)) + cards.reduce((n, c) => n + (c.copies ?? 1), 0);
  const payload = JSON.stringify({
    commander: commanderName,
    partner: partnerName || undefined,
    cards,
    declared,
  });
  const persist = count === 100 && stamp ? stamp : undefined;
  const endpoint =
    "/api/store/" +
    encodeURIComponent(storeSlug) +
    "/professor/" +
    (persist ? "deck-editor/measured-bracket?" + persist.query : "bracket");
  const body = persist ? JSON.stringify({ atRevision: persist.revision, declared }) : payload;
  const key = endpoint + "|" + body + "|" + payload;
  const [reply, setReply] = useState<{ key: string; result?: Report; error?: string } | null>(null);
  const [attempt, retry] = useState(0);
  const measured = useRef(onMeasured);
  useEffect(() => {
    measured.current = onMeasured;
  }, [onMeasured]);

  const valid = !!commanderName && cards.length > 0;
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok || !data?.bracket) {
          if (!controller.signal.aborted)
            setReply({
              key,
              error:
                res.status >= 400 && res.status < 500
                  ? data.error
                  : "No bracket available. Check the commander and card names, then try again.",
            });
          return;
        }
        if (controller.signal.aborted) return;
        setReply({
          key,
          result: {
            stamped:
              data.measuredBracket?.verified === true && data.measuredBracket?.atRevision === data.revision,
            bracket: data.bracket,
            unresolved: data.unresolved ?? [],
            provisional: data.provisional,
          },
        });
        if (!data.provisional && !data.unresolved?.length && count === 100)
          measured.current?.(data.bracket.assignedBracket);
      } catch {
        if (!controller.signal.aborted)
          setReply({ key, error: "The bracket check could not finish. Your list is still here." });
      }
    })();
    return () => controller.abort();
  }, [key, valid, endpoint, body, attempt, count]);

  return {
    valid,
    count,
    key,
    reply: reply?.key === key ? reply : null,
    retry: () => {
      setReply(null);
      retry((n) => n + 1);
    },
  };
}
export function ProfessorDeckBracketPanel(props: Props) {
  const check = useBracketCheck(props);
  return <BracketCheckResult check={check} requestedBracket={props.requestedBracket} />;
}
export function BracketCheckResult({
  check,
  requestedBracket,
}: {
  check: ReturnType<typeof useBracketCheck>;
  requestedBracket?: number | null;
}) {
  const { valid, count, key, reply, retry } = check;
  if (!valid) return <p className="brx-note">Choose a commander and add cards to check your bracket.</p>;
  if (reply?.key !== key)
    return (
      <p className="brx-note" role="status">
        Reading the deck and checking card interactions…
      </p>
    );
  if (!reply.result)
    return (
      <div className="brx-note" role="alert">
        {reply.error || "Check the card names."}{" "}
        <button type="button" onClick={retry}>
          Try again
        </button>
      </div>
    );
  return <BracketReport key={key} {...reply.result} count={count} requested={requestedBracket} />;
}

export function BracketReport({
  bracket,
  unresolved,
  count,
  requested,
  provisional: incomplete,
  stamped,
}: Report & {
  count: number;
  requested?: number | null;
}) {
  const floor = bracket.assignedBracket;
  const provisional = incomplete || count !== 100 || unresolved.length > 0;
  const [inspect, setInspect] = useState(floor);
  const reasons = new Set(bracket.determiningSignals.map((s) => s.id));
  const signals = [...bracket.signals].sort((a, b) => Number(reasons.has(b.id)) - Number(reasons.has(a.id)));
  return (
    <section className="brx" aria-label="Commander bracket result">
      <header className="brx-banner" role="status">
        {provisional ? (
          <div className="brx-seal" aria-hidden="true">
            {floor}
          </div>
        ) : (
          <BracketStamp value={floor} reveal />
        )}
        <div>
          <small>
            {provisional
              ? "Provisional estimate"
              : stamped
                ? "Saved deck · Professor check"
                : "Professor estimate · Unsaved list"}{" "}
            · {count} cards
          </small>
          <h2>
            {provisional ? "Bracket " + floor : "Deck qualifies for bracket " + floor} ·{" "}
            {bracket.assignedBracketName}
          </h2>
          <p>
            {reasons.size
              ? "Based on " + bracket.determiningSignals.map((s) => s.label).join(" and ") + "."
              : floor === 1
                ? "You declared a theme-first deck."
                : "No card signal raised the starting bracket. A theme-first deck may qualify for Exhibition."}
          </p>
          {requested != null && requested !== floor && <p>Original build goal · Bracket {requested}.</p>}
        </div>
      </header>
      {provisional && (
        <div className="brx-warning">
          {count !== 100 && <p>Counted {count} of 100 cards including the command zone.</p>}
          {unresolved.length > 0 && (
            <p>Unmatched cards can lower this estimate. Check {unresolved.join(", ")}.</p>
          )}
          {bracket.notes.some((note) => note.startsWith("Combo coverage")) && (
            <p>Combo coverage did not finish, so this stays an estimate.</p>
          )}
        </div>
      )}
      <div className="brx-body">
        <small>Explore the brackets · viewing a bracket leaves your result unchanged</small>
        <div className="brx-track">
          {([1, 2, 3, 4, 5] as const).map((n) => (
            <button
              type="button"
              key={n}
              aria-pressed={inspect === n}
              data-floor={n === floor}
              aria-label={"Bracket " + n + " · " + COMMANDER_BRACKET_META_V1[n].name}
              onClick={() => setInspect(n)}
            >
              <b>{n}</b>
              <span>{COMMANDER_BRACKET_META_V1[n].name}</span>
            </button>
          ))}
        </div>
        <p aria-live="polite">
          <strong>{COMMANDER_BRACKET_META_V1[inspect].name}</strong> ·{" "}
          {COMMANDER_BRACKET_META_V1[inspect].intentPhilosophy}
        </p>
        <h3>Why this bracket?</h3>
        {signals.map((signal) => (
          <details key={signal.id} open={reasons.has(signal.id)} className="brx-signal">
            <summary>
              <b>{signal.count}</b>
              <span>{signal.label}</span>
              {signal.bracketFloor && <em>B{signal.bracketFloor}</em>}
            </summary>
            <p>{signal.detail}</p>
            {signal.evidence.length > 0 && (
              <ul>
                {signal.evidence.map((c) => (
                  <li key={c.oracleId || c.name}>{c.name}</li>
                ))}
              </ul>
            )}
          </details>
        ))}
        {bracket.nextBracketTriggers.length > 0 && (
          <details className="brx-signal">
            <summary>
              <span>What could raise this bracket?</span>
            </summary>
            {bracket.nextBracketTriggers.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </details>
        )}
        <footer>
          {bracket.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
          <a href={BRACKET_SOURCE} target="_blank" rel="noreferrer">
            Wizards bracket guidance ↗
          </a>
        </footer>
      </div>
    </section>
  );
}
