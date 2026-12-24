"use client";
import { usePlayerWorkspace } from "@/hooks/usePlayerWorkspace";
import Link from "next/link";
import type { DeckOwnership } from "@/lib/collection/owned-index";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CustomerDeckListEntryV1 } from "@/lib/professor-deck-editor/deck-list-v1";
import {
  readDeckShelfOrderV1,
  reorderDeckShelfKeysV1,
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
const HOLD_MS = 280;

type DeckFolder = { id: string; name: string };
type ShelfFolders = { folders: DeckFolder[]; membership: Record<string, string> };

function folderStorageKey(slug: string) {
  return "tgl-deck-folders:" + slug;
}

function readFolders(slug: string): ShelfFolders {
  try {
    const saved = JSON.parse(localStorage.getItem(folderStorageKey(slug)) || "") as ShelfFolders;
    if (!saved || !Array.isArray(saved.folders) || !saved.membership) return { folders: [], membership: {} };
    return saved;
  } catch {
    return { folders: [], membership: {} };
  }
}

type DragSession = {
  key: string;
  pointerId: number;
  startX: number;
  startY: number;
  armed: boolean;
  timer: number;
  element: HTMLElement;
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
  const [scores, setScores] = useState(() => new Map<string, Pick<ShelfDetails,"structureScore"|"fit">>());
  const onDetails = useCallback(
    (deck: CustomerDeckListEntryV1, details: ShelfDetails) => {
      setScores((previous) => new Map(previous).set(scoreKey(deck), {structureScore:details.structureScore??null,fit:details.fit??null}));
      if (!deck.roster?.length && details.roster?.length)
        onRoster(deck.key, details.roster, details.colorIdentity);
    },
    [onRoster],
  );
  const basket = useShelfCart(slug, onPick ? noDecks : decks, ownership);
  const {values,ready,owner,put,error,saving}=usePlayerWorkspace(slug);
  const manual=values.order;
  const ordered = useMemo(() => {
    if(!manual?.length)return [...decks];
    const byKey = new Map(decks.map((d) => [d.key, d]));
    const next: CustomerDeckListEntryV1[] = [];
    for (const key of manual) {
      const deck = byKey.get(key);
      if (deck) {
        next.push(deck);
        byKey.delete(key);
      }
    }
    return [...next, ...byKey.values()];
  }, [decks, manual]);
  const folders=values.folders??{folders:[],membership:{}};
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  useEffect(()=>{
    if(!ready||!owner||!decks.length)return;
    // The old keys were store-wide. Import only memberships tied to this player's own lists.
    const own=new Set(decks.map(deck=>deck.key));
    const order=[...new Set(readDeckShelfOrderV1(slug).filter(key=>own.has(key)))];
    if(order.length)put("order",order,true);
    const previous=readFolders(slug);
    const membership=Object.fromEntries(Object.entries(previous.membership).filter(([key])=>own.has(key)));
    const mine=new Set(Object.values(membership));
    const linked=previous.folders.filter(f=>f && mine.has(f.id) && typeof f.name==="string");
    if(linked.length)put("folders",{folders:linked,membership},true);
  },[slug,decks,owner,ready,put]);
  function writeFolders(next:ShelfFolders){put("folders",next)}
  function assignFolder(deckKey: string, folderId: string | null) {
    const membership = { ...folders.membership };
    if (folderId) membership[deckKey] = folderId;
    else delete membership[deckKey];
    writeFolders({ ...folders, membership });
  }
  function createFolder(deckKey?: string) {
    const name = window.prompt("Folder name")?.trim();
    if (!name) return;
    const id = "folder-" + Date.now();
    const membership = deckKey ? { ...folders.membership, [deckKey]: id } : folders.membership;
    writeFolders({ folders: [...folders.folders, { id, name }], membership });
    if (deckKey) setOpenFolder(id);
  }
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const dragSession = useRef<DragSession | null>(null);
  const didDrag = useRef(false);

  const reorder = useCallback(
    (from: string, to: string) => {
      const keys = ordered.map((d) => d.key);
      const next = reorderDeckShelfKeysV1(keys, keys.indexOf(from), keys.indexOf(to));
      put("order",next);
    },
    [put, ordered],
  );

  const dropTargetFromPoint = (x: number, y: number): string | null => {
    const under = document.elementFromPoint(x, y);
    const item = under?.closest("[data-deck-key]");
    return item?.getAttribute("data-deck-key") ?? null;
  };

  const onPointerDown = (event: React.PointerEvent, deckKey: string) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, summary, input, textarea, select, .shelf-dots")) return;
    const timer = window.setTimeout(() => {
      const session = dragSession.current;
      if (!session || session.timer !== timer) return;
      session.armed = true;
      didDrag.current = true;
      setDragKey(session.key);
      session.element.setPointerCapture(session.pointerId);
    }, HOLD_MS);
    dragSession.current = {
      key: deckKey,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      armed: false,
      timer,
      element: event.currentTarget as HTMLElement,
    };
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const session = dragSession.current;
    if (!session || session.pointerId !== event.pointerId) return;

    const dx = event.clientX - session.startX;
    const dy = event.clientY - session.startY;
    if (!session.armed) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      window.clearTimeout(session.timer);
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

    window.clearTimeout(session.timer);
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
      window.clearTimeout(dragSession.current.timer);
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
      return scores.has(key)
        ? { ...deck, ...scores.get(key) }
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
  const visible = openFolder ? hits.filter((deck) => folders.membership[deck.key] === openFolder) : hits;
  const currentFolder = folders.folders.find((folder) => folder.id === openFolder);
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
      <div className="shelf-folders">
        {error ? <span role="alert">{error}</span> : saving && <span role="status">Saving…</span>}
        {openFolder ? (
          <button type="button" onClick={() => setOpenFolder(null)}>
            ← All decks
          </button>
        ) : (
          <button type="button" aria-pressed="true" onClick={() => setOpenFolder(null)}>
            All decks
          </button>
        )}
        {folders.folders.map((folder) => (
          <button
            type="button"
            key={folder.id}
            aria-pressed={openFolder === folder.id}
            onClick={() => setOpenFolder(folder.id)}
          >
            {folder.name}
          </button>
        ))}
        <button type="button" onClick={() => createFolder()}>
          New folder
        </button>
        {currentFolder && <strong>{currentFolder.name}</strong>}
      </div>
      {openFolder && visible.length === 0 && <p role="status">No decks in this folder yet.</p>}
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
        {visible.map((deck) => {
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
              <DeckMagicCardTile
                basket={basket}
                slug={slug}
                onDetails={onDetails}
                eager={view.sort === "structure" || view.sort === "fit" || (view.sort === "owned" && !deck.roster?.length)}
                deck={deck}
                onPick={onPick}
                isDragging={isDragging}
                suppressNavigation={() => didDrag.current}
                ownership={ownership.get(deck.key) ?? null}
                onChanged={onChanged}
                folders={folders.folders}
                folderName={folders.folders.find((folder) => folder.id === folders.membership[deck.key])?.name}
                onAssignFolder={(folderId) => assignFolder(deck.key, folderId)}
                onCreateFolder={() => createFolder(deck.key)}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
