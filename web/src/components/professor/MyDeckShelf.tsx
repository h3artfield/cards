"use client";
import Link from "next/link";
import type { DeckOwnership } from "@/lib/collection/owned-index";

import { useCallback, useMemo, useRef, useState } from "react";
import type { CustomerDeckListEntryV1 } from "@/lib/professor-deck-editor/deck-list-v1";
import {
  applyDeckShelfOrderV1,
  reorderDeckShelfKeysV1,
  writeDeckShelfOrderV1,
} from "@/lib/professor-deck-editor/deck-shelf-order-v1";
import { useShelfCart } from "./useShelfCart";
import { DeckMagicCardTile, Structure, type ShelfDetails } from "./DeckMagicCardTile";
import {
  matchesShelfText,
  matchesShelfColors,
  sortShelfDecks,
  type ShelfView,
} from "@/lib/professor-deck-editor/deck-shelf-view";

function scoreKey(deck: CustomerDeckListEntryV1) {
  return JSON.stringify([deck.key, deck.updatedAt]);
}

const noDecks: CustomerDeckListEntryV1[] = [];
const DRAG_THRESHOLD_PX = 10;

type DragSession = {
  key: string;
  pointerId: number;
  startX: number;
  startY: number;
  armed: boolean;
};

export function MyDeckShelf({
  slug,
  decks,
  onPick,
  ownership,
  view,
  onRoster,
  onChanged,
}: {
  slug: string;
  decks: readonly CustomerDeckListEntryV1[];
  onPick?: (deck: CustomerDeckListEntryV1) => void;
  ownership: ReadonlyMap<string, DeckOwnership | null>;
  view: ShelfView;
  onRoster: (
    key: string,
    roster: NonNullable<CustomerDeckListEntryV1["roster"]>,
    colorIdentity?: string[],
  ) => void;
  onChanged?: () => void;
}) {
  const [scores, setScores] = useState(() => new Map<string, number | null>());
  const onDetails = useCallback(
    (deck: CustomerDeckListEntryV1, details: ShelfDetails) => {
      setScores((previous) => new Map(previous).set(scoreKey(deck), details.structureScore ?? null));
      if (!deck.roster?.length && details.roster?.length)
        onRoster(deck.key, details.roster, details.colorIdentity);
    },
    [onRoster],
  );
  const basket = useShelfCart(slug, onPick ? noDecks : decks, ownership);
  const [manual, setManual] = useState<{ slug: string; keys: string[] } | null>(null);
  const ordered = useMemo(() => {
    if (manual?.slug !== slug) return applyDeckShelfOrderV1(decks, slug);
    const byKey = new Map(decks.map((d) => [d.key, d]));
    const next: CustomerDeckListEntryV1[] = [];
    for (const key of manual.keys) {
      const deck = byKey.get(key);
      if (deck) {
        next.push(deck);
        byKey.delete(key);
      }
    }
    return [...next, ...byKey.values()];
  }, [decks, slug, manual]);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const dragSession = useRef<DragSession | null>(null);
  const didDrag = useRef(false);

  const reorder = useCallback(
    (from: string, to: string) => {
      const keys = ordered.map((d) => d.key);
      const next = reorderDeckShelfKeysV1(keys, keys.indexOf(from), keys.indexOf(to));
      writeDeckShelfOrderV1(slug, next);
      setManual({ slug, keys: next });
    },
    [slug, ordered],
  );

  const dropTargetFromPoint = (x: number, y: number): string | null => {
    const under = document.elementFromPoint(x, y);
    const item = under?.closest("[data-deck-key]");
    return item?.getAttribute("data-deck-key") ?? null;
  };

  const onPointerDown = (event: React.PointerEvent, deckKey: string) => {
    if (event.button !== 0 || !(event.target as HTMLElement).closest(".shelf-grip")) return;
    dragSession.current = {
      key: deckKey,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      armed: false,
    };
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const session = dragSession.current;
    if (!session || session.pointerId !== event.pointerId) return;

    const dx = event.clientX - session.startX;
    const dy = event.clientY - session.startY;
    if (!session.armed) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      session.armed = true;
      didDrag.current = true;
      setDragKey(session.key);
      event.currentTarget.setPointerCapture(event.pointerId);
    }

    if (!session.armed) return;

    event.preventDefault();
    const target = dropTargetFromPoint(event.clientX, event.clientY);
    setOverKey(target);
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const session = dragSession.current;
    if (!session || session.pointerId !== event.pointerId) return;

    if (session.armed) {
      const target = dropTargetFromPoint(event.clientX, event.clientY);
      if (target && target !== session.key) {
        reorder(session.key, target);
      }
    }

    dragSession.current = null;
    setDragKey(null);
    setOverKey(null);
    window.setTimeout(() => {
      didDrag.current = false;
    }, 80);

    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already be released.
    }
  };

  const onPointerCancel = (event: React.PointerEvent) => {
    if (dragSession.current?.pointerId === event.pointerId) {
      dragSession.current = null;
      setDragKey(null);
      setOverKey(null);
      didDrag.current = false;
    }
  };

  const candidates = ordered
    .filter((deck) => matchesShelfText(deck, view.query))
    .map((deck) => {
      const key = scoreKey(deck);
      return deck.structureScore === undefined && scores.has(key)
        ? { ...deck, structureScore: scores.get(key) }
        : deck;
    });
  // An unopened build may have no color metadata until its roster arrives.
  // It must be checked even when the current filter excludes its tile.
  const unknown = view.colors.length ? candidates.filter((deck) => !deck.colorIdentity) : [];
  const pending = unknown.filter((deck) => deck.structureScore === undefined);
  const hits = sortShelfDecks(
    candidates.filter((deck) => matchesShelfColors(deck.colorIdentity, view)),
    view,
    ownership,
  );
  const manualOrder = view.sort === "manual";
  return (
    <div className="shelf-list">
      {basket.drawer}
      {pending.map((deck) => (
        <Structure key={scoreKey(deck)} background eager deck={deck} slug={slug} onDetails={onDetails} />
      ))}
      {pending.length > 0 && (
        <p className="shelf-color-progress" role="status">
          Checking deck colors…
        </p>
      )}
      {unknown.length > pending.length && (
        <p role="status">Some decks have no color information. Clear colors to see them.</p>
      )}
      {decks.length > 0 && !hits.length && !pending.length && (
        <p role="status">
          {view.colors.length ? "No decks match these filters." : "No matching deck or commander."}
        </p>
      )}
      <ul className="shelf-grid">
        <li className="shelf-create">
          <Link
            className="shelf-create-link"
            href={`/s/${encodeURIComponent(slug)}/decks/new`}
            draggable={false}
          >
            <span className="shelf-create-icon" aria-hidden="true">
              <svg viewBox="0 0 32 32" width="32" height="32" fill="none">
                <path d="M16 3v26M3 16h26" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
            </span>
            Create new deck
          </Link>
        </li>
        {hits.map((deck, i) => {
          const isDragging = dragKey === deck.key;
          const isOver = overKey === deck.key && dragKey !== deck.key;
          return (
            <li
              key={deck.key}
              data-deck-key={deck.key}
              className={[
                "deck-shelf__item",
                isDragging ? "deck-shelf__item--dragging" : "",
                isOver ? "deck-shelf__item--over" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onPointerDown={(event) => onPointerDown(event, deck.key)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
            >
              {manualOrder && (
                <button
                  type="button"
                  className="shelf-grip"
                  aria-label={"Move " + deck.deckName + " with arrow keys"}
                  title="Drag or use arrow keys to reorder"
                  onKeyDown={(e) => {
                    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
                    e.preventDefault();
                    const neighbor = hits[i + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1)];
                    if (neighbor) reorder(deck.key, neighbor.key);
                  }}
                >
                  <svg width="16" height="20" viewBox="0 0 16 20" aria-hidden="true">
                    {[4, 10, 16].flatMap((y) =>
                      [5, 11].map((x) => (
                        <circle key={x + "-" + y} cx={x} cy={y} r={1.5} fill="currentColor" />
                      )),
                    )}
                  </svg>
                </button>
              )}
              <DeckMagicCardTile
                basket={basket}
                slug={slug}
                onDetails={onDetails}
                eager={view.sort === "structure" || (view.sort === "owned" && !deck.roster?.length)}
                deck={deck}
                onPick={onPick}
                isDragging={isDragging}
                suppressNavigation={() => didDrag.current}
                ownership={ownership.get(deck.key) ?? null}
                onChanged={onChanged}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
