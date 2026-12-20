"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import {
  isAllowedSinglesParentOrigin,
  isEmbeddedSinglesFrame,
  postToSinglesParent,
  TGL_SINGLES_SOURCE,
  type TglSinglesInboundMessage,
} from "@/lib/store-inventory/singles-embed-bridge";
import "./play-table.css";

type Zone = "hand" | "battlefield" | "graveyard" | "exile" | "library" | "command";

type TableCard = {
  id: string;
  piece: Piece;
  zone: Zone;
  tapped: boolean;
  faceDown: boolean;
  counters: number;
  note: string;
  token: boolean;
  x?: number;
  y?: number;
};

const MOVE: { id: Zone; label: string }[] = [
  { id: "battlefield", label: "Battlefield" },
  { id: "hand", label: "Hand" },
  { id: "library", label: "Library" },
  { id: "graveyard", label: "Graveyard" },
  { id: "exile", label: "Exile" },
  { id: "command", label: "Command zone" },
];

function cardSize() {
  return window.innerWidth <= 800 ? 64 : 78;
}

function fieldSpot(field: HTMLElement, clientX: number, clientY: number) {
  const box = field.getBoundingClientRect();
  const width = cardSize();
  const height = width * 1.4;
  const left = Math.max(0, Math.min(clientX - box.left - width / 2, Math.max(0, box.width - width)));
  const top = Math.max(0, Math.min(clientY - box.top - height / 2, Math.max(0, box.height - height)));
  return {
    x: box.width ? (left / box.width) * 100 : 0,
    y: box.height ? (top / box.height) * 100 : 0,
  };
}

function openSpot(index: number) {
  return { x: 6 + (index % 7) * 12, y: 8 + Math.floor(index / 7) * 22 };
}

function seed(held: Piece[], library: Piece[], commanders: Piece[]): TableCard[] {
  const row = (piece: Piece, zone: Zone, i: number, token = false): TableCard => ({
    id: zone + ":" + piece.key + ":" + i + (token ? ":t" : ""),
    piece,
    zone,
    tapped: false,
    faceDown: false,
    counters: 0,
    note: "",
    token,
  });
  return [
    ...commanders.map((piece, i) => row(piece, "command", i)),
    ...held.map((piece, i) => row(piece, "hand", i)),
    ...library.map((piece, i) => row(piece, "library", i)),
  ];
}

export function PlayTable({
  held,
  library,
  commanders,
  images,
  onClose,
  tools,
}: {
  held: Piece[];
  library: Piece[];
  commanders: Piece[];
  images?: Record<string, string>;
  onClose: () => void;
  tools: ReactNode;
}) {
  const [cards, setCards] = useState(() => seed(held, library, commanders));
  const [past, setPast] = useState<TableCard[][]>([]);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; moving: boolean } | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [turn, setTurn] = useState(1);
  const [life, setLife] = useState(40);
  const frameRef = useRef<HTMLDialogElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const embedSlice = useRef<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const embedded = isEmbeddedSinglesFrame();
    const fit = () => {
      const slice = embedSlice.current;
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      // On thegamelodge.store the deck sits in an iframe as tall as the page.
      // window.innerHeight is that full iframe, so the hand lands far below the
      // screen. The store page reports the slice that is actually visible.
      const top = slice ? slice.top : (viewport?.offsetTop ?? 0);
      const height = slice ? slice.height : embedded ? 0 : (viewport?.height ?? window.innerHeight);
      node.style.setProperty("top", `${top}px`, "important");
      node.style.setProperty("left", `${slice ? 0 : (viewport?.offsetLeft ?? 0)}px`, "important");
      node.style.setProperty("width", `${width}px`, "important");
      node.style.setProperty("height", `${height}px`, "important");
      node.style.setProperty("max-width", `${width}px`, "important");
      node.style.setProperty("max-height", `${height}px`, "important");
      node.style.visibility = embedded && !slice ? "hidden" : "visible";
    };
    const onMessage = (event: MessageEvent) => {
      if (!isAllowedSinglesParentOrigin(event.origin)) return;
      const message = event.data as TglSinglesInboundMessage | null;
      if (!message || message.source !== TGL_SINGLES_SOURCE || message.type !== "viewport") return;
      if (!Number.isFinite(message.top) || !Number.isFinite(message.height) || message.height < 120) return;
      embedSlice.current = { top: message.top, height: message.height };
      fit();
    };
    if (embedded) {
      window.addEventListener("message", onMessage);
      postToSinglesParent({ source: TGL_SINGLES_SOURCE, type: "ready" });
    }
    fit();
    if (!node.open) node.showModal();
    const root = document.documentElement;
    const body = document.body;
    const previousRoot = root.style.overflow;
    const previousBody = body.style.overflow;
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    const viewport = window.visualViewport;
    window.addEventListener("resize", fit);
    viewport?.addEventListener("resize", fit);
    viewport?.addEventListener("scroll", fit);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("resize", fit);
      viewport?.removeEventListener("resize", fit);
      viewport?.removeEventListener("scroll", fit);
      root.style.overflow = previousRoot;
      body.style.overflow = previousBody;
      if (node.open) node.close();
    };
  }, []);

  function commit(recipe: (current: TableCard[]) => TableCard[]) {
    setCards((current) => {
      const next = recipe(current);
      if (next === current) return current;
      setPast((history) => [...history, current].slice(-30));
      return next;
    });
  }
  function undo() {
    setPast((history) => {
      const previous = history[history.length - 1];
      if (!previous) return history;
      setCards(previous);
      return history.slice(0, -1);
    });
  }
  function patch(id: string, next: Partial<TableCard>) {
    commit((current) => current.map((card) => (card.id === id ? { ...card, ...next } : card)));
  }
  function drawOne() {
    commit((current) => {
      const pile = current.filter((card) => card.zone === "library");
      const top = pile[pile.length - 1];
      if (!top) return current;
      return current.map((card) => (card.id === top.id ? { ...card, zone: "hand" } : card));
    });
  }
  function shuffleLibrary() {
    commit((current) => {
      const pile = current.filter((card) => card.zone === "library");
      const rest = current.filter((card) => card.zone !== "library");
      for (let i = pile.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const swap = pile[i];
        pile[i] = pile[j];
        pile[j] = swap;
      }
      return [...rest, ...pile];
    });
  }
  function move(id: string, zone: Zone, spot?: { x: number; y: number }) {
    commit((current) => {
      const card = current.find((row) => row.id === id);
      if (!card) return current;
      if (card.zone === zone && zone !== "battlefield") return current;
      if (card.zone === zone && zone === "battlefield" && !spot) return current;
      const rest = current.filter((row) => row.id !== id);
      const onField = rest.filter((row) => row.zone === "battlefield").length;
      const placed = {
        ...card,
        zone,
        tapped: zone === "battlefield" ? card.tapped : false,
        ...(zone === "battlefield" ? (spot ?? openSpot(onField)) : { x: undefined, y: undefined }),
      };
      if (zone === "hand") {
        const hand = rest.filter((row) => row.zone === "hand");
        const other = rest.filter((row) => row.zone !== "hand");
        return [...other, ...hand, placed];
      }
      return [...rest, placed];
    });
    setMenu(null);
  }
  function placeOnField(id: string, clientX: number, clientY: number, field: HTMLElement) {
    move(id, "battlefield", fieldSpot(field, clientX, clientY));
  }
  function reorderHand(from: string, to: string) {
    if (from === to) return;
    commit((current) => {
      const hand = current.filter((card) => card.zone === "hand");
      const fromAt = hand.findIndex((card) => card.id === from);
      const toAt = hand.findIndex((card) => card.id === to);
      if (fromAt < 0 || toAt < 0) return current;
      const next = hand.slice();
      const [card] = next.splice(fromAt, 1);
      next.splice(toAt, 0, card);
      return [...current.filter((row) => row.zone !== "hand"), ...next];
    });
  }
  function copy(id: string, count: number) {
    commit((current) => {
      const card = current.find((row) => row.id === id);
      if (!card) return current;
      const onField = current.filter((row) => row.zone === "battlefield").length;
      const copies = Array.from({ length: count }, (_, i) => ({
        ...card,
        id: card.id + ":copy:" + Date.now() + ":" + i,
        zone: "battlefield" as const,
        token: true,
        tapped: false,
        ...openSpot(onField + i),
      }));
      return [...current, ...copies];
    });
    setMenu(null);
  }
  function addToken() {
    const name = window.prompt("Token or card name", "Token")?.trim();
    if (!name) return;
    commit((current) => [
      ...current,
      {
        id: "token:" + Date.now(),
        piece: {
          name,
          oracleId: "",
          typeLine: "Token",
          oracleText: "",
          mv: null,
          quantity: 1,
          key: "token:" + name,
          roles: [],
          isCommander: false,
          land: false,
        },
        zone: "battlefield",
        tapped: false,
        faceDown: false,
        counters: 0,
        note: "",
        token: true,
        ...openSpot(current.filter((row) => row.zone === "battlefield").length),
      },
    ]);
  }
  function openMenu(id: string, x: number, y: number) {
    setMenu({
      id,
      x: Math.max(8, Math.min(x, window.innerWidth - 220)),
      y: Math.max(8, Math.min(y, window.innerHeight - 280)),
      moving: false,
    });
  }

  const open = menu ? cards.find((card) => card.id === menu.id) : undefined;
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "t") {
        patch(open.id, { tapped: !open.tapped });
        setMenu(null);
      } else if (event.key.toLowerCase() === "f") {
        patch(open.id, { faceDown: !open.faceDown });
        setMenu(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const inZone = (zone: Zone) => cards.filter((card) => card.zone === zone);

  function face(card: TableCard, hand = false) {
    const src = images?.[card.piece.name] || scryfallNamedImageUrl(card.piece.name);
    return (
      <button
        type="button"
        key={card.id}
        className="pt-card"
        data-tapped={card.tapped || undefined}
        data-down={card.faceDown || undefined}
        draggable
        title={card.note || card.piece.name}
        style={
          card.zone === "battlefield"
            ? { left: (card.x ?? 8) + "%", top: (card.y ?? 8) + "%", zIndex: Math.min(cards.indexOf(card) + 1, 80) }
            : undefined
        }
        onDragStart={() => setDrag(card.id)}
        onDragOver={(event) => {
          event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!drag) return;
          if (hand && cards.find((row) => row.id === drag)?.zone === "hand") reorderHand(drag, card.id);
          else if (hand) move(drag, "hand");
          else {
            const field = fieldRef.current;
            if (field) placeOnField(drag, event.clientX, event.clientY, field);
            else move(drag, "battlefield");
          }
          setDrag(null);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          openMenu(card.id, event.clientX, event.clientY);
        }}
        onClick={() => patch(card.id, { tapped: !card.tapped })}
      >
        {card.faceDown ? (
          <span className="pt-back" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={card.piece.name} draggable={false} />
        )}
        {card.token && <b>Token</b>}
        {card.counters > 0 && <em>{card.counters}</em>}
      </button>
    );
  }

  const board = (
    <dialog
      ref={frameRef}
      className="pt"
      aria-label="Solo play"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="pt-bar">
        <span className="pt-stat">
          Turn
          <button type="button" onClick={() => setTurn((n) => Math.max(1, n - 1))} aria-label="Previous turn">
            ‹
          </button>
          <strong>{turn}</strong>
          <button type="button" onClick={() => setTurn((n) => n + 1)} aria-label="Next turn">
            ›
          </button>
        </span>
        <span className="pt-stat">
          Life
          <button type="button" onClick={() => setLife((n) => n - 1)} aria-label="Lose 1 life">
            −
          </button>
          <strong>{life}</strong>
          <button type="button" onClick={() => setLife((n) => n + 1)} aria-label="Gain 1 life">
            +
          </button>
        </span>
        <button type="button" onClick={drawOne} disabled={!inZone("library").length}>
          Draw
        </button>
        <button type="button" onClick={addToken}>
          Add token
        </button>
        <button type="button" onClick={shuffleLibrary} disabled={!inZone("library").length}>
          Shuffle
        </button>
        <button type="button" onClick={undo} disabled={!past.length}>
          Undo
        </button>
        <div className="pt-tools">{tools}</div>
        <button type="button" className="pt-close" onClick={onClose}>
          Close
        </button>
      </header>
      <div
        ref={fieldRef}
        className="pt-field"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (drag) placeOnField(drag, event.clientX, event.clientY, event.currentTarget);
          setDrag(null);
        }}
      >
        {inZone("battlefield").length === 0 && (
          <p className="pt-hint">Drag a card here. Right-click a card on the table to tap it.</p>
        )}
        {inZone("battlefield").map((card) => face(card))}
      </div>
      <div className="pt-zones">
        <div
          className="pt-hand"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            if (drag && cards.find((row) => row.id === drag)?.zone !== "hand") move(drag, "hand");
            setDrag(null);
          }}
        >
          <div className="pt-label">
            <span>Hand ({inZone("hand").length})</span>
            <button type="button" onClick={onClose}>
              Close
            </button>
          </div>
          <div className="pt-row">{inZone("hand").map((card) => face(card, true))}</div>
        </div>
        {(
          [
            ["library", "Library"],
            ["graveyard", "Graveyard"],
            ["exile", "Exile"],
            ["command", "Commander"],
          ] as const
        ).map(([zone, label]) => {
          const rows = inZone(zone);
          const top = rows[rows.length - 1];
          return (
            <div
              className="pt-pile"
              key={zone}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (drag) move(drag, zone);
                setDrag(null);
              }}
            >
              <div className="pt-label">
                <span>
                  {label} ({rows.length})
                </span>
              </div>
              {top ? face(top) : <span className="pt-empty" />}
            </div>
          );
        })}
      </div>
      {menu && open && (
        <>
          <button type="button" className="pt-shade" aria-label="Close menu" onClick={() => setMenu(null)} />
          <div className="pt-menu" style={{ left: menu.x, top: menu.y }} role="menu">
            <button type="button" onClick={() => setMenu({ ...menu, moving: !menu.moving })}>
              Move to… <span>›</span>
            </button>
            {menu.moving &&
              MOVE.map((zone) => (
                <button type="button" key={zone.id} onClick={() => move(open.id, zone.id)}>
                  {zone.label}
                </button>
              ))}
            <button type="button" onClick={() => { patch(open.id, { tapped: !open.tapped }); setMenu(null); }}>
              {open.tapped ? "Untap" : "Tap"} <span>T</span>
            </button>
            <button type="button" onClick={() => { patch(open.id, { faceDown: !open.faceDown }); setMenu(null); }}>
              {open.faceDown ? "Turn face up" : "Flip face down"} <span>F</span>
            </button>
            <button type="button" onClick={() => { patch(open.id, { counters: open.counters + 1 }); setMenu(null); }}>
              Counters{open.counters ? " · " + open.counters : ""} <span>›</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const note = window.prompt("Note", open.note) ?? open.note;
                patch(open.id, { note });
                setMenu(null);
              }}
            >
              Add note…
            </button>
            <button type="button" onClick={() => copy(open.id, 1)}>
              Make token copy
            </button>
            <button
              type="button"
              onClick={() => {
                const count = Math.min(20, Math.max(1, Math.floor(Number(window.prompt("How many token copies?", "2")) || 0)));
                if (count) copy(open.id, count);
              }}
            >
              Make X token copies
            </button>
          </div>
        </>
      )}
    </dialog>
  );

  if (typeof document === "undefined") return null;
  return createPortal(board, document.body);
}
