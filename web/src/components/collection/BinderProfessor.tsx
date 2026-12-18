"use client";
import { AccountProfessor } from "./AccountProfessor";
import { SleevePlan } from "./SleevePlan";
import { packingIntent } from "@/lib/collection/packing";
import { BinderIdeas } from "./BinderIdeas";
import { useState } from "react";
import type { CollectionCard } from "@/lib/types";
import type { CustomerDeckListEntryV1 } from "@/lib/professor-deck-editor/deck-list-v1";
import { answerBinder, type BinderContext } from "@/lib/collection/binder-professor";
import "./binder-professor.css";

export function BinderProfessor({
  slug,
  cards,
  decks,
  prices,
  selected,
  onPick,
  onFilter,
  onCards,
}: {
  slug?: string;
  cards: CollectionCard[];
  decks: CustomerDeckListEntryV1[];
  prices: Record<string, number> | null;
  selected: Set<string>;
  onFilter?: (ids: string[] | null) => void;
  onCards?: (cards: CollectionCard[]) => void;
  onPick: (ids: string[]) => void;
}) {
  const [session, reset] = useState(0);
  const [turn, setTurn] = useState<{ slug?: string; question: string; previous?: BinderContext }>();
  const question = turn?.slug === slug ? (turn?.question ?? "") : "";
  const discovery =
    /^(?:(?:show|find|discover)(?: me)? )?(?:hidden )?(?:synergies|combos?|connections?|pairs?)(?: (?:in my binder|for (?:my selection|selected cards)))?[?!]*$/i.test(
      question,
    );
  const packing = packingIntent(question);
  const result =
    question && !packing && !discovery
      ? answerBinder(question, cards, decks, prices, selected, turn?.previous)
      : null;
  function ask(prompt: string) {
    setTurn({ slug, question: prompt, previous: result?.context });
  }
  return (
    <details className="binder-prof">
      <summary>
        ✧ Ask the Professor <span>Binder, prices &amp; deck matches</span>
      </summary>
      <AccountProfessor
        key={JSON.stringify([slug, session])}
        slug={slug ?? ""}
        cards={cards}
        selected={selected}
        prices={prices}
        onFilter={onFilter}
        onCards={onCards}
        onLocal={ask}
      />

      {[
        "Sleeve decks together",
        "Extras after reserving decks",
        "Discover hidden pairs",
        "Closest deck",
        "Show duplicates",
        "Most valuable cards",
        "Value of selected cards",
        "Show commanders",
      ].map((q) => (
        <button
          type="button"
          key={q}
          onClick={() => {
            reset((n) => n + 1);
            onFilter?.(null);
            ask(q);
          }}
        >
          {q}
        </button>
      ))}
      {packing && (
        <SleevePlan
          key={JSON.stringify([slug, question, decks.map((d) => [d.key, d.updatedAt])])}
          slug={slug}
          question={question}
          spares={packing === "spares"}
          cards={cards}
          decks={decks}
        />
      )}
      {discovery && <BinderIdeas cards={cards} selected={selected} onPick={onPick} />}
      {result && (
        <div aria-live="polite">
          <p>{result.message}</p>
          {result.links.map((l) => (
            <a key={l.href} href={l.href}>
              {l.label} ↗ {l.missing && <small>Missing · {l.missing}</small>}
            </a>
          ))}
          {result.missing && result.missing.length > 3 && (
            <details key={question}>
              <summary>All {result.missing.length} missing cards</summary>
              <ul>
                {result.missing.map(({ name, copies }, i) => (
                  <li key={i}>
                    {name} ×{copies}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {result.matches.length > 0 && (
            <button type="button" onClick={() => onPick(result.matches)}>
              Select {result.matches.length} matching rows
            </button>
          )}
        </div>
      )}
    </details>
  );
}
