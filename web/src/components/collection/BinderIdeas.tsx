"use client";
import { useState, useEffect } from "react";
import type { CollectionCard } from "@/lib/types";
import { searchPairs, type Discovery } from "@/lib/collection/discovery";
export function BinderIdeas({
  cards,
  selected,
  onPick,
}: {
  cards: CollectionCard[];
  selected: Set<string>;
  onPick: (ids: string[]) => void;
}) {
  const [result, update] = useState<{ items: Discovery[]; done: boolean; percent: number }>({
    items: [],
    done: false,
    percent: 0,
  });
  useEffect(() => {
    const work = searchPairs(cards, selected);
    let timer = 0;
    function run() {
      const deadline = performance.now() + 12;
      let step = work.next();
      while (!step.done && performance.now() < deadline) step = work.next();
      if (step.done) {
        update({ items: step.value, done: true, percent: 100 });
        return;
      }
      update({ items: [], done: false, percent: step.value });
      timer = window.setTimeout(run, 8);
    }
    timer = window.setTimeout(run, 0);
    return () => window.clearTimeout(timer);
  }, [cards, selected]);
  return (
    <section className="binder-ideas">
      <p aria-live="polite">
        {!result.done
          ? "Checking your binder · " + result.percent + "%"
          : result.items.length
            ? selected.size
              ? "Connections to your selection"
              : "Start with a commander you own"
            : "No supported pair found. Select a different card with verified rules text and try again."}
      </p>
      {result.items.slice(0, 6).map((x) => (
        <article key={[x.from, x.to, x.lead].join("|")}>
          <small>{x.lead ? "Commander fit · " + x.lead : "Check commander colors"}</small>
          <strong>
            {x.from} → {x.to}
            {x.next && " → " + x.next}
          </strong>
          <p>{x.reason}</p>
          {x.follow && (
            <p>
              {x.to} → {x.next} · {x.follow}
            </p>
          )}
          <button type="button" onClick={() => onPick(x.ids)}>
            Select {x.ids.length} cards
          </button>
        </article>
      ))}
      <p>
        Uses owned Magic cards with rules text and color identity. These are inferred interactions. Check
        restrictions and legality before building.
      </p>
    </section>
  );
}
