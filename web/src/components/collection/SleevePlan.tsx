"use client";
import { useState, useMemo, useEffect } from "react";
import type { CollectionCard } from "@/lib/types";
import type { CustomerDeckListEntryV1 as Deck } from "@/lib/professor-deck-editor/deck-list-v1";
import { packDecks } from "@/lib/collection/packing";
import { normalizeCardName } from "@/lib/collection/owned-index";

export function SleevePlan({
  slug,
  decks,
  cards,
  question,
  spares,
}: {
  slug?: string;
  decks: Deck[];
  cards: CollectionCard[];
  question: string;
  spares: boolean;
}) {
  const [chosen, pick] = useState(() => {
    const names = decks.filter(
      (d) =>
        d.deckName &&
        (" " + normalizeCardName(question) + " ").includes(" " + normalizeCardName(d.deckName) + " "),
    );
    return new Set((names.length ? names : decks).map((d) => d.key));
  });
  const [show, setShow] = useState(spares ? "spares" : "conflicts");
  const [extra, save] = useState<Record<string, Deck["roster"]>>({});
  const [loading, busy] = useState(false);
  useEffect(() => {
    if (!slug) return;
    const cancel = new AbortController();
    async function load() {
      const unresolved = decks.filter(
        (d) => chosen.has(d.key) && !d.roster?.length && !Object.hasOwn(extra, d.key),
      );
      if (!unresolved.length) return;
      busy(true);
      const fresh: Record<string, Deck["roster"]> = {};
      for (const d of unresolved) {
        if (cancel.signal.aborted) return;
        const params = new URLSearchParams({ deckId: d.deckId, source: d.origin });
        try {
          const r = await fetch("/api/store/" + encodeURIComponent(slug!) + "/decks/structure?" + params, {
            cache: "no-store",
            signal: cancel.signal,
          });
          const data = r.ok ? await r.json() : null;
          fresh[d.key] = Array.isArray(data?.roster) ? data.roster : undefined;
        } catch {
          fresh[d.key] = undefined;
        }
      }
      if (!cancel.signal.aborted) {
        save((prev) => ({ ...prev, ...fresh }));
        busy(false);
      }
    }
    const timer = setTimeout(() => {
      busy(false);
      void load();
    }, 100);
    return () => {
      cancel.abort();
      clearTimeout(timer);
    };
  }, [decks, slug, chosen, extra]);
  const lists = useMemo(
    () =>
      decks
        .filter((d) => chosen.has(d.key))
        .map((d) => (d.roster?.length ? d : { ...d, roster: extra[d.key] })),
    [chosen, decks, extra],
  );
  const result = useMemo(() => packDecks(lists, cards), [lists, cards]);
  const names = new Map(decks.map((d) => [d.key, d.deckName || d.commanderName]));
  const mode = show === "conflicts" && !result.shared.length ? "missing" : show;
  const rows = mode === "spares" ? result.extras : mode === "missing" ? result.gaps : result.shared;
  const [size, more] = useState(8);
  if (!decks.length) return <p>Open or save a deck to start checking shared copies.</p>;
  return (
    <section className="binder-sleeve">
      <strong>Which decks can I sleeve together?</strong>
      <div className="sleeve-picks">
        {decks.map((d) => (
          <label key={d.key}>
            <input
              type="checkbox"
              checked={chosen.has(d.key)}
              onChange={() => {
                const next = new Set(chosen);
                if (next.has(d.key)) next.delete(d.key);
                else next.add(d.key);
                pick(next);
                more(8);
              }}
            />
            {names.get(d.key)}
          </label>
        ))}
      </div>
      <p aria-live="polite">
        {!lists.length
          ? "Choose decks to compare."
          : loading
            ? "Loading saved lists…"
            : !result.complete
              ? "Partial count. " +
                result.incomplete.length +
                " incomplete or unavailable lists and " +
                result.ambiguous +
                " unresolved card identities. Extra copies are hidden."
              : result.missing
                ? "You need " +
                  result.missing +
                  " more " +
                  (result.missing === 1 ? "copy" : "copies") +
                  " across " +
                  result.gaps.length +
                  " card names to sleeve " +
                  lists.length +
                  " selected " +
                  (lists.length === 1 ? "deck." : "decks.")
                : "You own enough copies to sleeve every selected deck."}
      </p>
      {!loading && !!lists.length && (
        <>
          <div className="sleeve-tabs">
            {[
              ["conflicts", "Shared shortages", result.shared.length],
              ["missing", "All shortages", result.gaps.length],
              ["spares", "Extra copies", result.extras.length],
            ].map(([id, title, num]) => (
              <button
                key={id}
                type="button"
                disabled={!num && id !== "missing"}
                aria-pressed={mode === id}
                onClick={() => {
                  setShow(String(id));
                  more(8);
                }}
              >
                {title} · {num}
              </button>
            ))}
          </div>
          {rows.slice(0, size).map((r, i) => (
            <article key={i}>
              <div>
                <b>{r.name}</b>
                <br />
                {r.owned} owned · {r.wanted} needed
              </div>
              <strong>{mode === "spares" ? r.extra + " extra" : "Short " + r.gap}</strong>
              {!!r.decks.size && (
                <small>{[...r.decks].map(([key, n]) => names.get(key) + " ×" + n).join(" · ")}</small>
              )}
            </article>
          ))}
          {rows.length > size && (
            <button type="button" onClick={() => more(size + 16)}>
              Show more
            </button>
          )}
          {mode === "spares" && !rows.length && result.complete && (
            <p>No extra copies after reserving the selected lists.</p>
          )}
        </>
      )}
      <p>
        Counts commanders and main decks together across printings. Only checked decks reserve copies in this
        preview. Bench cards and other decks are excluded. No cards move or get listed for sale.
      </p>
    </section>
  );
}
