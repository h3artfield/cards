"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { deckOwnershipPercent, missingRosterCards } from "@/lib/collection/owned-index";
import type { OwnedCardIndex } from "@/lib/collection/owned-index";
import type { CustomerDeckListEntryV1 } from "@/lib/professor-deck-editor/deck-list-v1";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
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
  onShowInBinder,
  pickHint,
}: {
  slug: string;
  /** Renders under Collection instead of as its own page. */
  embedded?: boolean;
  ownedIndex?: OwnedCardIndex;
  /** A binder action is waiting on a deck. Clicking a card chooses it and returns. */
  onPickDeck?: (deck: CustomerDeckListEntryV1) => void;
  /** Opens the binder with this deck's missing cards listed first. */
  onShowInBinder?: (deck: CustomerDeckListEntryV1) => void;
  pickHint?: string | null;
}) {
  const [decks, setDecks] = useState<CustomerDeckListEntryV1[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Set when one of the two deck collections loaded and the other did not. */
  const [partial, setPartial] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/store/${encodeURIComponent(slug)}/decks`);
        const data = (await res.json().catch(() => null)) as
          | {
              decks?: CustomerDeckListEntryV1[];
              error?: string;
              partialFailure?: string | null;
            }
          | null;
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
  }, [slug]);

  const ownedPercentByDeckId = new Map(
    decks.map((deck) => [
      deck.deckId,
      !ownedIndex
        ? null
        : deck.libraryCount === 0
          ? 0
          : deckOwnershipPercent(deck.roster, ownedIndex),
    ]),
  );
  const missingNamesByDeckId = new Map(
    decks.map((deck) => [
      deck.deckId,
      !ownedIndex || deck.libraryCount === 0
        ? []
        : missingRosterCards(deck.roster, ownedIndex).map((card) => card.name),
    ]),
  );

  const body = (
      <div className={embedded ? "mt-6" : "mx-auto w-full max-w-[90rem] flex-1 px-4 pt-3 pb-10 sm:px-6 lg:px-10"}>
        {embedded ? null : <CustomerStoreNavV1 slug={slug} active="collection" />}

        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            {embedded ? (
              <p className="professor-mtg-muted text-sm">
                {pickHint ?? "The ring is how much of that deck is already in your binder."}
              </p>
            ) : (
              <>
                <h1 className="professor-mtg-title text-3xl">My decks</h1>
                <p className="professor-mtg-muted mt-2 text-sm">
                  The ring is how much of that deck is already in your binder.
                </p>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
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
            <Link
              href={`/s/${encodeURIComponent(slug)}/decks/new`}
              className="professor-mtg-btn professor-mtg-btn--primary shrink-0 px-4 py-2 text-xs no-underline"
            >
              Create new deck
            </Link>
          </div>
        </div>

        {partial ? (
          <p className="mt-6 text-sm text-[var(--bad)]">
            {partial} Some of your decks may be missing from this list.
          </p>
        ) : null}

        {loading ? (
          <p className="professor-mtg-muted mt-8 text-sm italic">Loading your decks…</p>
        ) : error ? (
          <p className="mt-8 text-sm text-[var(--bad)]">{error}</p>
        ) : decks.length === 0 ? (
          <div className="professor-mtg-card mt-8 px-5 py-6">
            <p className="professor-mtg-body text-sm">You have not made a deck here yet.</p>
            <p className="professor-mtg-muted mt-2 text-[12px] leading-snug">
              Have the Professor build one from a commander, or start an empty list and search for
              the cards yourself.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                href={`/s/${encodeURIComponent(slug)}/decks/import-moxfield`}
                className="professor-mtg-btn inline-block px-4 py-2 text-xs no-underline"
              >
                Import from Moxfield
              </Link>
              <Link
                href={`/s/${encodeURIComponent(slug)}/decks/import-deckcheck`}
                className="professor-mtg-btn inline-block px-4 py-2 text-xs no-underline"
              >
                Import from DeckCheck
              </Link>
              <Link
                href={`/s/${encodeURIComponent(slug)}/decks/new`}
                className="professor-mtg-btn professor-mtg-btn--primary inline-block px-4 py-2 text-xs no-underline"
              >
                Create new deck
              </Link>
            </div>
          </div>
        ) : (
          <MyDeckShelf
            slug={slug}
            decks={decks}
            onPick={onPickDeck}
            onShowInBinder={onShowInBinder}
            ownedPercentByDeckId={ownedPercentByDeckId}
            missingNamesByDeckId={missingNamesByDeckId}
          />
        )}
      </div>
  );

  if (embedded) return body;
  return <ProfessorMtgPageShell>{body}</ProfessorMtgPageShell>;
}
