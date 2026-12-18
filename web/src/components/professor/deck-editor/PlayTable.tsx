"use client";

import { useState, type ReactNode } from "react";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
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
};

const MOVE: { id: Zone; label: string }[] = [
  { id: "battlefield", label: "Battlefield" },
  { id: "hand", label: "Hand" },
  { id: "library", label: "Library" },
  { id: "graveyard", label: "Graveyard" },
  { id: "exile", label: "Exile" },
  { id: "command", label: "Command zone" },
];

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
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; moving: boolean } | null>(null);
  const [drag, setDrag] = useState<string | null>(null);

  function patch(id: string, next: Partial<TableCard>) {
    setCards((current) => current.map((card) => (card.id === id ? { ...card, ...next } : card)));
  }
  function drawOne() {
    setCards((current) => {
      const library = current.filter((card) => card.zone === "library");
      const top = library[library.length - 1];
      if (!top) return current;
      return current.map((card) => (card.id === top.id ? { ...card, zone: "hand" } : card));
    });
  }
  function move(id: string, zone: Zone) {
    setCards((current) => {
      const card = current.find((row) => row.id === id);
      if (!card) return current;
      const rest = current.filter((row) => row.id !== id);
      const placed = { ...card, zone, tapped: zone === "battlefield" ? card.tapped : false };
      if (zone === "hand") {
        const hand = rest.filter((row) => row.zone === "hand");
        const other = rest.filter((row) => row.zone !== "hand");
        return [...other, ...hand, placed];
      }
      return [...rest, placed];
    });
    setMenu(null);
  }
  function reorderHand(from: string, to: string) {
    if (from === to) return;
    setCards((current) => {
      const hand = current.filter((card) => card.zone === "hand");
      const fromAt = hand.findIndex((card) => card.id === from);
      const toAt = hand.findIndex((card) => card.id === to);
      if (fromAt < 0 || toAt < 0) return current;
      const next = hand.slice();
      const [card] = next.splice(fromAt, 1);
      next.splice(toAt, 0, card);
      return [...current.filter((card) => card.zone !== "hand"), ...next];
    });
  }
  function copy(id: string, count: number) {
    setCards((current) => {
      const card = current.find((row) => row.id === id);
      if (!card) return current;
      const copies = Array.from({ length: count }, (_, i) => ({
        ...card,
        id: card.id + ":copy:" + Date.now() + ":" + i,
        zone: "battlefield" as const,
        token: true,
        tapped: false,
      }));
      return [...current, ...copies];
    });
    setMenu(null);
  }

  const open = menu ? cards.find((card) => card.id === menu.id) : undefined;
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
        draggable={hand}
        title={card.note || card.piece.name}
        onDragStart={() => setDrag(card.id)}
        onDragOver={(event) => {
          if (hand) event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (drag) reorderHand(drag, card.id);
          setDrag(null);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ id: card.id, x: event.clientX, y: event.clientY, moving: false });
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

  return (
    <section className="pt" aria-label="Solo play">
      <header className="pt-bar">
        <strong>Battlefield</strong>
        <div className="pt-tools">{tools}</div>
        <button type="button" className="pt-close" onClick={onClose}>
          Close
        </button>
      </header>
      <div className="pt-field">{inZone("battlefield").map((card) => face(card))}</div>
      <div className="pt-zones">
        <div className="pt-hand">
          <div className="pt-label">
            <span>Hand ({inZone("hand").length})</span>
            <button type="button" onClick={drawOne} disabled={!inZone("library").length}>
              Draw
            </button>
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
            <div className="pt-pile" key={zone}>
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
              {open.tapped ? "Untap" : "Tap"}
            </button>
            <button type="button" onClick={() => { patch(open.id, { faceDown: !open.faceDown }); setMenu(null); }}>
              {open.faceDown ? "Turn face up" : "Flip face down"}
            </button>
            <button type="button" onClick={() => { patch(open.id, { counters: open.counters + 1 }); setMenu(null); }}>
              Counters{open.counters ? " · " + open.counters : ""}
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
    </section>
  );
}
