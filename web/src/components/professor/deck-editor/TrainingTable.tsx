"use client";
import { useState } from "react";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import study from "@/lib/professor-deck-editor/players-study.json";
import type { Piece } from "@/lib/professor-deck-editor/workshop";

type Group = (typeof study.cohorts)[keyof typeof study.cohorts];
function Spot({ group }: { group: Group }) {
  const [index, move] = useState(0);
  const [choice, decide] = useState<boolean>();
  const e = group.examples[index];
  if (!e) return null;
  return (
    <details className="ex-spot">
      <summary>Play a recorded opening hand</summary>
      <p>
        <strong>{e.leader}</strong> · First seven with a free mulligan
      </p>
      <p>{e.hand.join(" · ")}</p>
      {choice === undefined ? (
        <div className="ex-row">
          {[true, false].map((c) => (
            <button type="button" key={String(c)} onClick={() => decide(c)}>
              {c ? "Keep" : "Mulligan"}
            </button>
          ))}
        </div>
      ) : (
        <>
          <p>
            You chose to {choice ? "keep" : "mulligan"}. The teacher chose to {e.keep ? "keep" : "mulligan"}.
            Check what the first two turns accomplish and which draw would get the commander online. The rest
            of that table could differ from yours.
          </p>
          {group.examples.length > 1 && (
            <button
              type="button"
              onClick={() => {
                move((index + 1) % group.examples.length);
                decide(undefined);
              }}
            >
              Try the other hand →
            </button>
          )}
        </>
      )}
    </details>
  );
}
export function OpeningHistory({ lands, early, hand }: { lands: number; early: boolean; hand: Piece[] }) {
  if (hand.length !== 7 || hand.some((c) => c.unknown || !c.typeLine)) return null;
  const group = (study.cohorts as Record<string, Group>)[lands + "-" + Number(early)];
  if (!group) return null;
  return (
    <div className="ex-history">
      <small>From the training table · {group.games} games</small>
      <p>
        With {lands} land {lands === 1 ? "option" : "options"} and {early ? "a" : "no"} spell within reach by
        turn two, the teacher kept{" "}
        <strong>
          {group.kept} of {group.seen}
        </strong>{" "}
        first hands.{" "}
        {group.seen - group.clear === 1
          ? "One was a close call."
          : group.seen - group.clear + " were close calls."}{" "}
        The decks vary. The counts describe decisions only.
      </p>
      <Spot key={hand.map((c) => c.key).join("|")} group={group} />
    </div>
  );
}
const verbs: Record<string, string> = {
  attack: "Attack with",
  block: "Block with",
  priority: "Cast",
  target: "Target",
};
export function TableChoices({ cards, add, cut }: { cards: Piece[]; add: string; cut: string }) {
  const names = new Set([...cards.map((c) => c.name), add]);
  const rows = study.choices
    .filter((c) => names.has(c.name))
    .sort((a, b) => Number([cut, add].includes(b.name)) - Number([cut, add].includes(a.name)));
  if (!rows.length) return null;
  return (
    <details className="ex-draws">
      <summary>Decisions from the training table · {new Set(rows.map((r) => r.name)).size} cards</summary>
      <p>
        These cards appeared as legal choices in other games. Counts show how often the teacher selected an
        action when it was offered. Multiple decisions can occur in a turn. A target can be friendly or
        opposing. Use these examples to ask when a play is worth making.
      </p>
      <table>
        <thead>
          <tr>
            <th>Action</th>
            <th>Chosen / offered</th>
            <th>Games</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.kind + r.name}>
              <th>
                {r.name === add ? "+ " : r.name === cut ? "− " : ""}
                {verbs[r.kind]} {r.name}
              </th>
              <td>
                {r.selected} / {r.menus}
              </td>
              <td>{r.games}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Filtered to cards chosen at least once and offered across three or more games. The sample favors
        difficult decisions and cannot rank card strength.
      </p>
    </details>
  );
}
type Drill = (typeof study.drills)[number];
function battleQuestion(d: Drill) {
  const a = d.attack,
    b = d.defend;
  const check = [...new Set([...a.traits, ...b.traits])];
  if (check.includes("infect") || check.includes("deathtouch"))
    return "Before using life as a resource, check your poison counters and any deathtouch or combat damage triggers.";
  if (check.includes("trample"))
    return "Check how much damage can get past the blocker. Is preserving the creature more valuable than the life saved?";
  if (check.includes("double strike") || check.includes("first strike"))
    return "Resolve first-strike damage separately. Will the blocker still be there for normal damage?";
  if (a.power >= d.life)
    return "The attacker’s power covers your remaining life. Is there another way to survive if you pass?";
  if (b.power >= a.toughness && a.power >= b.toughness)
    return "On stats alone, both creatures can die. Compare the cost of losing your blocker with the attacker’s next turn.";
  if (a.power >= b.toughness)
    return "On stats alone, your blocker can die. Compare what it can do next turn with the cost of letting the hit through.";
  return "Your blocker has more toughness than the incoming power. Check combat tricks and triggers before deciding.";
}
function CombatFace({ c, label }: { c: Drill["attack"]; label: string }) {
  return (
    <div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={c.name}
        src={scryfallNamedImageUrl(c.name)}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={(e) => {
          e.currentTarget.hidden = true;
        }}
      />
      <span>
        <small>{label}</small>
        <strong>{c.name}</strong>
        <b>
          {c.power} / {c.toughness}
        </b>
      </span>
    </div>
  );
}
export function TrainingMatch({ cards }: { cards: Piece[] }) {
  const [index, next] = useState(0);
  const [choice, choose] = useState<boolean>();
  const names = new Set(cards.map((c) => c.name));
  const relevance = (d: Drill) =>
    Number(names.has(d.leader)) * 3 + Number(names.has(d.defend.name)) * 2 + Number(names.has(d.attack.name));
  const ordered = study.drills.slice().sort((a, b) => relevance(b) - relevance(a));
  const d = ordered[index];
  if (!d) return null;
  return (
    <details className="ex-combat">
      <summary>Practice a block · {ordered.length} league positions</summary>
      <div className="ex-row">
        <small>
          Turn the tables · {index + 1} of {ordered.length}
        </small>
        <button
          type="button"
          onClick={() => {
            next((index + 1) % ordered.length);
            choose(undefined);
          }}
        >
          Next position →
        </button>
      </div>
      <h3>You’re at {d.life} life. Block or take the hit?</h3>
      <p>
        Playing {d.leader}.{" "}
        {relevance(d) ? "A card here also appears in your list." : "Practice with another league deck."} The
        available block and stats come from the game. Printed stats can differ.
      </p>
      <div className="ex-duel">
        <CombatFace c={d.attack} label="Attacking" />
        <i>→</i>
        <CombatFace c={d.defend} label="Your blocker" />
      </div>
      <div className="ex-row">
        {[true, false].map((v) => (
          <button type="button" aria-pressed={choice === v} onClick={() => choose(v)} key={String(v)}>
            {v ? "Block" : "Take the hit"}
          </button>
        ))}
      </div>
      {choice !== undefined && (
        <div className="ex-history" aria-live="polite">
          <strong>
            {choice === d.block ? "You agreed. " : "You chose differently. "}The teacher{" "}
            {d.block ? "blocked" : "let it through"}
            {d.close ? " on a close call." : "."}
          </strong>
          <p>{battleQuestion(d)}</p>
        </div>
      )}
      <p>
        One combat decision from a recorded game. Other permanents, effects and cards in hand are omitted. The
        teaching label is one judgment.
      </p>
    </details>
  );
}
