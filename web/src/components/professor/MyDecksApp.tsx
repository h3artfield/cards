"use client";

import { usePlayerWorkspace } from "@/hooks/usePlayerWorkspace";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { buildOwnedCardIndex, rosterOwnership } from "@/lib/collection/owned-index";
import type { OwnedCardIndex } from "@/lib/collection/owned-index";
import type { CustomerDeckListEntryV1 } from "@/lib/professor-deck-editor/deck-list-v1";
import { cardMatchesCollectionGame } from "@/lib/collection/collection-binder";
import type { CollectionCard } from "@/lib/types";
import "./deck-shelf.css";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { DeckShelfControls } from "./DeckShelfControls";
import {
  defaultShelfView,
  matchesShelfColors,
  matchesShelfText,
} from "@/lib/professor-deck-editor/deck-shelf-view";
import { MyDeckShelf } from "./MyDeckShelf";
import { ProfessorMtgPageShell } from "./ProfessorMtgPageShell";

/**
 * Every deck a customer has at this store.
 *
 * A failed load says so. The saved-deck list used to swallow its errors and
 * render the empty state, which meant a missing Firestore index looked exactly
 * like having never built a deck — and the customer had eleven.
 */
export function MyDecksApp({
  slug,
  embedded = false,
  ownedIndex,
  onPickDeck,
  pickHint,
}: {
  slug: string;
  /** Renders under Collection instead of as its own page. */
  embedded?: boolean;
  ownedIndex?: OwnedCardIndex;
  /** A binder action is waiting on a deck. Clicking a card chooses it and returns. */
  onPickDeck?: (deck: CustomerDeckListEntryV1) => void;
  /** Opens the binder with this deck's missing cards listed first. */
  pickHint?: string | null;
}) {
  const [decks, setDecks] = useState<CustomerDeckListEntryV1[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Set when one of the two deck collections loaded and the other did not. */
  const [partial, setPartial] = useState<string | null>(null);

  const [binder, setBinder] = useState<{ slug: string; index: OwnedCardIndex | null } | null>(null);
  const [reload, retry] = useState(0);
  const {values,put}=usePlayerWorkspace(slug);
  const [search, setView] = useState(defaultShelfView);
  const view={...search, ...values.shelf};
  const count = decks.filter(
    (deck) => matchesShelfText(deck, view.query) && matchesShelfColors(deck.colorIdentity, view),
  ).length;

  useEffect(() => {
    function updateBracket(event: Event) {
      const { slug: store, id, value } = (event as CustomEvent).detail;
      if (store !== slug) return;
      setDecks((current) =>
        current.map((deck) =>
          deck.deckId === id
            ? { ...deck, checkedBracket: value, registrationBracketStale: false, measuredBracketStale: false }
            : deck,
        ),
      );
    }
    window.addEventListener("professor-stamp", updateBracket);
    return () => window.removeEventListener("professor-stamp", updateBracket);
  }, [slug]);
  useEffect(() => {
    if (ownedIndex || embedded) return;
    const controller = new AbortController();
    void fetch("/api/store/" + encodeURIComponent(slug) + "/collection", {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = (await r.json()) as { cards: CollectionCard[] };
        if (!Array.isArray(data.cards)) throw Error();
        if (!controller.signal.aborted)
          setBinder({
            slug,
            index: buildOwnedCardIndex(data.cards.filter((c) => cardMatchesCollectionGame(c, "magic"))),
          });
      })
      .catch(() => {
        if (!controller.signal.aborted) setBinder({ slug, index: null });
      });
    return () => controller.abort();
  }, [embedded, ownedIndex, slug, reload]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/store/${encodeURIComponent(slug)}/decks`);
        const data = (await res.json().catch(() => null)) as {
          decks?: CustomerDeckListEntryV1[];
          error?: string;
          partialFailure?: string | null;
        } | null;
        if (cancelled) return;
        if (!res.ok || !data?.decks) {
          setError(data?.error ?? "We couldn't load your decks just now. Please try again.");
          return;
        }
        setDecks(data.decks);
        setPartial(data.partialFailure ?? null);
      } catch {
        if (!cancelled) setError("We couldn't reach the server. Check your connection.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, reload]);

  const index = ownedIndex ?? (binder?.slug === slug ? binder.index : null);
  const ownership = useMemo(
    () => new Map(decks.map((deck) => [deck.key, index ? rosterOwnership(deck.roster, index) : null])),
    [decks, index],
  );
  const onRoster = useCallback(
    (key: string, roster: NonNullable<CustomerDeckListEntryV1["roster"]>, colorIdentity?: string[]) => {
      setDecks((decks) =>
        decks.map((deck) =>
          deck.key === key && !deck.roster?.length
            ? { ...deck, roster, colorIdentity: deck.colorIdentity ?? colorIdentity }
            : deck,
        ),
      );
    },
    [],
  );
  const body = (
    <div
      className={embedded ? "mt-6" : "mx-auto w-full max-w-[90rem] flex-1 px-4 pt-3 pb-10 sm:px-6 lg:px-10"}
    >
      {embedded ? null : <CustomerStoreNavV1 slug={slug} active="collection" />}

      <section className="shelf-page">
        <div className="shelf-intro">
          <div>
            {embedded ? <h2>{onPickDeck ? "Choose a deck" : "My decks"}</h2> : <h1>My decks</h1>}
            {pickHint && <p>{pickHint}</p>}
          </div>
          {!loading && !error && decks.length > 0 && (
            <span className="shelf-count">
              {count !== decks.length && count + " of "}
              {decks.length} {decks.length === 1 ? "deck" : "decks"}
            </span>
          )}
        </div>
        <div className="shelf-find">
          {!loading && !error && decks.length > 0 && (
            <DeckShelfControls
              view={view}
              change={patch=>{
                setView(current=>({...current,...patch}));
                if(patch.sort!==undefined||patch.ascending!==undefined)
                  put("shelf",{sort:patch.sort??view.sort,ascending:patch.ascending??view.ascending});
              }}
            />
          )}
          <div className="shelf-actions">
            <Link
              href={`/s/${encodeURIComponent(slug)}/decks/import-moxfield`}
              className="professor-mtg-btn shrink-0 px-4 py-2 text-xs no-underline"
            >
              Import from Moxfield
            </Link>
            <Link
              href={`/s/${encodeURIComponent(slug)}/decks/import-deckcheck`}
              className="professor-mtg-btn shrink-0 px-4 py-2 text-xs no-underline"
            >
              Import from DeckCheck
            </Link>
          </div>
        </div>

        {binder?.slug === slug && !index && !embedded && (
          <p role="status">
            Binder unavailable.{" "}
            <button
              className="shelf-retry"
              type="button"
              onClick={() => {
                setBinder(null);
                retry((v) => v + 1);
              }}
            >
              Retry
            </button>
          </p>
        )}
        {partial ? (
          <p className="mt-6 text-sm text-[var(--bad)]">
            {partial} Some of your decks may be missing from this list.
          </p>
        ) : null}

        {loading ? (
          <p className="professor-mtg-muted mt-8 text-sm italic">Loading your decks…</p>
        ) : error ? (
          <p className="mt-8 text-sm text-[var(--bad)]">
            {error}{" "}
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setError(null);
                retry((v) => v + 1);
              }}
            >
              Retry
            </button>
          </p>
        ) : decks.length === 0 ? (
          <p className="shelf-empty">Start your own list or ask the Professor to build one.</p>
        ) : null}
        {!loading && (
          <MyDeckShelf
            view={view}
            onRoster={onRoster}
            slug={slug}
            decks={error ? [] : decks}
            onPick={onPickDeck}
            ownership={ownership}
            onChanged={() => retry((value) => value + 1)}
          />
        )}
      </section>
    </div>
  );

  if (embedded) return body;
  return <ProfessorMtgPageShell>{body}</ProfessorMtgPageShell>;
}
