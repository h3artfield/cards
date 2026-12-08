"use client";

import Link from "next/link";
import { useState } from "react";
import { scryfallNamedArtCropUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { CustomerDeckListEntryV1 } from "@/lib/professor-deck-editor/deck-list-v1";

/** Every deck in this product is Commander today; the ribbon leaves room for more formats. */
const DECK_FORMAT_LABEL = "Commander";

function formatDeckDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function eventAssignmentBannerLabel(
  assignments: NonNullable<CustomerDeckListEntryV1["eventAssignments"]>,
): string {
  if (assignments.length === 1) {
    return assignments[0].eventTitle;
  }
  const next = assignments[0];
  const eventDate = formatDeckDate(next.startAt);
  return `${assignments.length} events · next ${eventDate}`;
}

const MISSING_PREVIEW = 6;

export function DeckMagicCardTile({
  deck,
  onPick,
  onShowInBinder,
  suppressNavigation,
  isDragging = false,
  ownedPercent = null,
  missingNames = null,
}: {
  deck: CustomerDeckListEntryV1;
  /** Choosing a deck for the binder, instead of opening the editor. */
  onPick?: (deck: CustomerDeckListEntryV1) => void;
  /** Opens the binder on this deck so the missing cards can be added or bought. */
  onShowInBinder?: (deck: CustomerDeckListEntryV1) => void;
  suppressNavigation?: () => boolean;
  isDragging?: boolean;
  /** Share of this deck's card names already in the binder. Null until the list is known. */
  ownedPercent?: number | null;
  /** Card names in this deck that are not in the binder. Null until the list is known. */
  missingNames?: readonly string[] | null;
}) {
  const [showAllMissing, setShowAllMissing] = useState(false);
  const artUrl = scryfallNamedArtCropUrl(deck.commanderName, true);
  const bracket = deck.registrationBracket ?? deck.measuredBracket;
  const createdLabel = formatDeckDate(deck.createdAt);
  const eventAssignments = deck.eventAssignments ?? [];

  return (
    <div
      className={[
        "deck-magic-card deck-magic-card--tile group relative",
        isDragging ? "deck-magic-card--dragging" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {eventAssignments.length ? (
        <div
          className="deck-magic-card__event-banner"
          title={
            eventAssignments.length === 1
              ? `Registered for ${eventAssignments[0].eventTitle}`
              : eventAssignments.map((a) => a.eventTitle).join(", ")
          }
        >
          Registered · {eventAssignmentBannerLabel(eventAssignments)}
        </div>
      ) : null}
      <Link
        href={deck.href}
        scroll
        className="block no-underline"
        draggable={false}
        onClick={(event) => {
          if (suppressNavigation?.()) {
            event.preventDefault();
            return;
          }
          if (onPick) {
            event.preventDefault();
            onPick(deck);
            return;
          }
          window.scrollTo(0, 0);
        }}
      >
        <div className="deck-magic-card__frame deck-magic-card__frame--tile">
          <img src={artUrl} alt="" className="deck-magic-card__art" loading="lazy" />
          <div className="deck-magic-card__inner-border" />
          <span className="deck-magic-card__format-ribbon">{DECK_FORMAT_LABEL}</span>
        </div>
        <div className="deck-magic-card__title-block deck-magic-card__title-block--tile">
          <p className="deck-magic-card__deck-name">{deck.deckName}</p>
          <p className="deck-magic-card__commander-name">{deck.commanderName}</p>
          <div className="deck-magic-card__metrics">
            <div
              className="deck-own-ring"
              style={{ ["--own" as string]: ownedPercent ?? 0 }}
              title={
                ownedPercent == null
                  ? "Open this deck once to measure how much of it is in your binder."
                  : `${ownedPercent}% of these cards are in your binder.`
              }
            >
              <span>{ownedPercent == null ? "—" : `${ownedPercent}%`}</span>
            </div>
            {bracket != null ? (
              <p
                className="deck-magic-card__bracket"
                title={
                  deck.registrationBracketStale
                    ? "Edited since bracket was set"
                    : "Commander bracket"
                }
              >
                Bracket {bracket}
                {deck.registrationBracketStale ? "?" : ""}
              </p>
            ) : null}
          </div>

          <div className="deck-magic-card__footer">
            <p className="deck-magic-card__meta">
              {deck.origin === "hand" ? "Built by you" : "Professor build"}
              {deck.libraryCount != null ? ` · ${deck.libraryCount}/99` : ""}
            </p>
            {createdLabel ? (
              <time className="deck-magic-card__date" dateTime={deck.createdAt}>
                {createdLabel}
              </time>
            ) : null}
          </div>
        </div>
      </Link>
      {missingNames == null ? null : missingNames.length === 0 ? (
        ownedPercent === 100 ? (
          <p className="deck-magic-card__missing-done">All of these cards are in your binder.</p>
        ) : null
      ) : (
        <div className="deck-magic-card__missing">
          <p className="deck-magic-card__missing-label">
            Missing from your binder · {missingNames.length}
          </p>
          <ul>
            {(showAllMissing ? missingNames : missingNames.slice(0, MISSING_PREVIEW)).map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
          {missingNames.length > MISSING_PREVIEW ? (
            <button type="button" onClick={() => setShowAllMissing((open) => !open)}>
              {showAllMissing ? "Show fewer" : `Show all ${missingNames.length}`}
            </button>
          ) : null}
          {onShowInBinder ? (
            <button type="button" onClick={() => onShowInBinder(deck)}>
              See in binder
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
