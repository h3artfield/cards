"use client";
import { OracleExplain } from "../OracleExplain";
import { useMemo, useState } from "react";
import { type Plan, type Piece, jobsOf, chance } from "@/lib/professor-deck-editor/workshop";
import { playLines } from "@/lib/professor-deck-editor/play-lines";
import { matchedHands } from "@/lib/professor-deck-editor/matched-hands";

export function Rematch({
  slug,
  cards,
  plans,
  onKeep,
  onTry,
}: {
  slug: string;
  cards: Piece[];
  plans: Plan[];
  onKeep: (n: string) => void;
  onTry: (p: Plan) => void;
}) {
  const [seed, shuffle] = useState(0),
    [turn, draw] = useState(0),
    [biased, force] = useState(true),
    [index, inspect] = useState(0);
  const [target, focusSwap] = useState("");
  const deck = useMemo(
    () => matchedHands(cards, plans, seed, biased, target),
    [cards, plans, seed, biased, target],
  );
  const lines = useMemo(() => playLines(cards), [cards]);
  const hand = deck.slice(0, 7 + turn),
    slot = hand[index] ?? hand[0];
  if (!slot || plans.some((p) => !p.out)) return null;
  const change = plans.find((p) => p.out?.key === slot.old.key);
  const risk = lines.lost(slot.old, slot.next);
  function scene(side: "old" | "next") {
    const current = hand.map((p) => p[side]);
    const lands = current.filter((c) => c.land || c.flexLand).length;
    const cheap = current.filter((c) => !c.land && !c.flexLand && c.mv !== null && c.mv <= 2);
    return (
      <div>
        <small>{side === "old" ? "Original" : "Proposed"}</small>
        <b>
          {lands} land options · {cheap.length} cheap spells
        </b>
        <p>
          {current.filter((c) => !c.land && jobsOf(c).includes("Protection")).length} protection ·{" "}
          {current.filter((c) => jobsOf(c).includes("Answers")).length} answers
        </p>
      </div>
    );
  }
  function deal() {
    shuffle(seed + 1);
    draw(0);
    inspect(0);
  }
  return (
    <details className="pw-trial">
      <summary>Play the same hand both ways</summary>
      <p>Same deck order, different cards in the changed slots. No mulligan or spells simulated.</p>
      <div className="pw-row">
        <button
          aria-pressed={biased}
          onClick={() => {
            force(true);
            inspect(0);
          }}
        >
          Force one swap
        </button>
        <button
          aria-pressed={!biased}
          onClick={() => {
            force(false);
            inspect(0);
          }}
        >
          Unbiased deal
        </button>
      </div>
      {biased && plans.length > 1 && (
        <div className="pw-row">
          <span>Practice with</span>
          <button
            aria-pressed={!target}
            onClick={() => {
              focusSwap("");
              inspect(0);
            }}
          >
            Rotate swaps
          </button>
          {plans.map((p) => (
            <button
              key={p.add.key}
              aria-pressed={target === p.add.key}
              onClick={() => {
                focusSwap(p.add.key);
                inspect(0);
              }}
            >
              {p.add.name}
            </button>
          ))}
        </div>
      )}
      <small>
        {biased ? "Practice hand · changed slot guaranteed" : "Random draw · shared shuffle"} ·{" "}
        {turn ? "Through turn " + turn : "First seven"}
      </small>
      <div className="trial-pair">
        {scene("old")}
        {scene("next")}
      </div>
      <div className="trial-slots">
        {hand.map((s, i) => (
          <button
            key={i}
            onClick={() => inspect(i)}
            aria-pressed={i === index}
            data-change={s.old !== s.next}
          >
            <span>{i < 7 ? i + 1 : "T" + (i - 6)}</span>
            <b>{s.old.name}</b>
            {s.old !== s.next && <b>→ {s.next.name}</b>}
          </button>
        ))}
      </div>
      <div className="pw-row">
        <button onClick={deal}>New hand</button>
        <button
          disabled={turn >= 6}
          onClick={() => {
            inspect(7 + turn);
            draw(turn + 1);
          }}
        >
          Draw turn {turn + 1}
        </button>
      </div>
      <b>
        {slot.old.name} {slot.old.manaCost}
      </b>
      <OracleExplain slug={slug} name={slot.old.name} oracleId={slot.old.oracleId} text={slot.old.oracleText || slot.old.typeLine} />
      {change && (
        <>
          <b>
            Instead · {slot.next.name} {slot.next.manaCost}
          </b>
          <OracleExplain slug={slug} name={slot.next.name} oracleId={slot.next.oracleId} text={slot.next.oracleText} />
          <p className="sky-condition">
            {risk[0]?.question ?? "What do you want this slot to do if your commander is removed?"}
          </p>
          <div className="pw-row">
            <button onClick={() => onKeep(slot.old.name)}>Keep {slot.old.name}</button>
            <button onClick={() => onTry(change)}>Find a different cut</button>
          </div>
        </>
      )}
      <p className="pw-fine">
        An unforced draw sees at least one changed slot in {chance(deck.length, plans.length, hand.length, 1)}
        % of these hands. Cheap spells cost two mana or less by mana value. Check colors, timing and tapped
        lands.
      </p>
    </details>
  );
}
