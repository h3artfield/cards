"use client";
import { OracleExplain } from "../OracleExplain";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DECK_BOARD_LABELS_V1 } from "@/lib/professor-deck-editor/types-v1";
import type { DeckBoardV1, DeckCardPrintingV1, DeckMarkerV1 } from "@/lib/professor-deck-editor/types-v1";
import type { ProfessorDeckInventoryEntryV43, ProfessorDeckShelfCopyV43 } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import { PrintingPicker } from "./PrintingPicker";
import {
  scryfallCardPageUrlV1,
  tcgplayerCardSearchUrlV1,
} from "./card-links-v1";
import { ManaCost } from "./ManaCost";
import { MarkerChips } from "./MarkerChips";
import type { DeckEditorCard } from "./types";

/**
 * A card, held up.
 *
 * At grid density a tile is about ninety pixels wide, so tapping one has to be
 * able to answer "what is this and why is it here" — which means the printed
 * card at a readable size next to the Professor's reasoning for choosing it.
 * That pairing is the thing this editor has that Moxfield and Archidekt do not,
 * and a tooltip is the wrong place for it because you cannot read a paragraph
 * that disappears when the pointer moves.
 *
 * Every action offered here is also reachable by dragging the card, on purpose:
 * the drag is faster once you know it exists, and this is where you find out.
 */

function destinations(board: DeckBoardV1): DeckBoardV1[] {
  switch (board) {
    case "mainboard":
      return ["considering", "cut"];
    case "considering":
      return ["mainboard", "cut"];
    case "cut":
      return ["mainboard", "considering"];
    default:
      return ["considering", "cut"];
  }
}

export function CardRevealOverlay({
  card,
  markers,
  imageUrl,
  inventory,
  tcgPrice,
  cartEligible,
  synergySelected,
  onCart,
  onSynergy,
  onMove,
  onRemove,
  onMakeCommander,
  onClose,
  showOrigin = true,
  onAddToCollection,
  slug,
  shelfCopies,
  onSetPrinting,
  displayedPrinting,
}: {
  card: DeckEditorCard;
  markers: readonly DeckMarkerV1[];
  imageUrl?: string;
  inventory?: ProfessorDeckInventoryEntryV43;
  tcgPrice?: number | null;
  cartEligible: boolean;
  synergySelected: boolean;
  onCart: () => void;
  onSynergy: () => void;
  onMove: (board: DeckBoardV1) => void;
  onRemove?: () => void;
  /** Promote this card into the command zone (demoting the current commander). */
  onMakeCommander?: () => void;
  onClose: () => void;
  showOrigin?: boolean;
  onAddToCollection?: () => Promise<string>;
  slug?: string;
  shelfCopies?: readonly ProfessorDeckShelfCopyV43[];
  onSetPrinting?: (printing: DeckCardPrintingV1 | null) => void;
  /** The printing on the picture: the player's choice, or the English paper default. */
  displayedPrinting?: {
    setCode?: string;
    collectorNumber?: string;
    language?: string;
    setName?: string;
  } | null;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [printingsFor, setPrintingsFor] = useState<string | null>(null);
  const [collectionNote, setCollectionNote] = useState<string | null>(null);
  const [collectionBusy, setCollectionBusy] = useState(false);
  const printingsOpen = printingsFor === card.cardKey;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const inStock = (inventory?.quantity ?? 0) > 0;
  const shopPrice = inventory?.listPrice ?? null;
  const why = card.professor?.whyInThisDeck?.trim();

  return createPortal(
    <div
      className="professor-mtg-reveal-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={card.name}
      onClick={onClose}
    >
      {/* Clicks inside the card must not reach the scrim's dismiss. */}
      <div
        className="professor-mtg-reveal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="professor-mtg-reveal-art">
          {imageUrl ? (
            <div className="oracle-plate">
              <img src={imageUrl} alt={card.name} className="block w-full rounded-[4.5%]" />
              {slug && <OracleExplain slug={slug} name={card.name} oracleId={card.oracleId} image />}
            </div>
          ) : (
            <span className="professor-mtg-reveal-art-fallback">{card.name}</span>
          )}
        </div>

        <div className="professor-mtg-reveal-body">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="professor-mtg-reveal-name">{card.name}</h2>
              {card.display?.typeLine ? (
                <p className="professor-mtg-muted mt-0.5 text-[11px]">{card.display.typeLine}</p>
              ) : null}
              {displayedPrinting?.setCode && displayedPrinting.collectorNumber ? (
                <p className="professor-mtg-muted mt-0.5 text-[11px]">
                  {displayedPrinting.setCode.toUpperCase()} #{displayedPrinting.collectorNumber}
                  {displayedPrinting.language && displayedPrinting.language !== "en"
                    ? ` · ${displayedPrinting.language}`
                    : ""}
                  {displayedPrinting.setName ? ` · ${displayedPrinting.setName}` : ""}
                </p>
              ) : null}
            </div>
            <button
              ref={closeRef}
              type="button"
              className="professor-mtg-icon-btn shrink-0"
              aria-label="Close"
              onClick={onClose}
            >
              ✕
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <ManaCost cost={card.display?.manaCost} />
            <span className="professor-mtg-muted text-[11px]">
              {card.copies > 1 ? `${card.copies} copies · ` : ""}
              on {DECK_BOARD_LABELS_V1[card.board]}
            </span>
            {inStock ? (
              <span className="text-[11px] text-[var(--ok)]">
                {inventory?.quantity} on our shelf
                {shopPrice != null && shopPrice > 0 ? ` · $${shopPrice.toFixed(2)}` : ""}
              </span>
            ) : tcgPrice != null && tcgPrice > 0 ? (
              <span className="professor-mtg-muted text-[11px]">TCG ${tcgPrice.toFixed(2)}</span>
            ) : null}
          </div>

          <div className="mt-1.5">
            <MarkerChips card={card} markers={markers} full showOrigin={showOrigin} />
          </div>

          {why ? (
            <div className="professor-mtg-reveal-why">
              {card.professor?.primaryRole ? (
                <p className="professor-mtg-label text-[9px]">
                  {card.professor.primaryRole.replace(/[_-]+/g, " ")}
                  {card.professor.structuralNecessity === "REQUIRED" ? " · load-bearing" : null}
                </p>
              ) : null}
              <p className="professor-mtg-muted mt-1 text-[11px] leading-snug">{why}</p>
            </div>
          ) : null}

          <div className="professor-mtg-reveal-actions">
            <button
              type="button"
              className="professor-mtg-btn px-2.5 py-1.5 text-[11px]"
              aria-pressed={synergySelected}
              onClick={() => {
                onSynergy();
                onClose();
              }}
            >
              {synergySelected ? "Hide synergy" : "Show synergy"}
            </button>

            {onAddToCollection ? (
              <button
                type="button"
                className="professor-mtg-btn px-2.5 py-1.5 text-[11px]"
                disabled={collectionBusy}
                onClick={() => {
                  setCollectionBusy(true);
                  setCollectionNote(null);
                  void onAddToCollection()
                    .then((message) => setCollectionNote(message))
                    .catch(() => setCollectionNote("Could not add that card."))
                    .finally(() => setCollectionBusy(false));
                }}
              >
                Add to collection
              </button>
            ) : null}

            {cartEligible ? (
              <button
                type="button"
                className="professor-mtg-btn professor-mtg-btn--ok px-2.5 py-1.5 text-[11px]"
                onClick={() => {
                  onCart();
                  onClose();
                }}
              >
                Add to cart
              </button>
            ) : null}

            {onMakeCommander ? (
              <button
                type="button"
                className="professor-mtg-btn px-2.5 py-1.5 text-[11px]"
                onClick={() => {
                  onMakeCommander();
                  onClose();
                }}
              >
                Make this the commander
              </button>
            ) : null}

            {destinations(card.board).map((board) => (
              <button
                key={board}
                type="button"
                className="professor-mtg-btn px-2.5 py-1.5 text-[11px]"
                onClick={() => {
                  onMove(board);
                  onClose();
                }}
              >
                Move to {DECK_BOARD_LABELS_V1[board]}
              </button>
            ))}

            {slug && onSetPrinting ? (
              <button
                type="button"
                className="professor-mtg-btn px-2.5 py-1.5 text-[11px]"
                aria-expanded={printingsOpen}
                onClick={() => setPrintingsFor((current) => (current === card.cardKey ? null : card.cardKey))}
              >
                Change printing
              </button>
            ) : null}

            {onRemove ? (
              <button
                type="button"
                className="professor-mtg-btn professor-mtg-btn--danger px-2.5 py-1.5 text-[11px]"
                onClick={() => {
                  onRemove();
                  onClose();
                }}
              >
                Remove
              </button>
            ) : null}
          </div>

          {collectionNote ? (
            <p className="professor-mtg-muted mt-2 text-[11px]">{collectionNote}</p>
          ) : null}

          {printingsOpen && slug && onSetPrinting ? (
            <div className="professor-mtg-reveal-printings mt-2 rounded border border-[var(--mtg-stone-border)]">
              <PrintingPicker
                slug={slug}
                cardName={card.name}
                shelfCopies={shelfCopies ?? []}
                selectedId={card.printing?.scryfallId}
                onSelect={(printing) => {
                  onSetPrinting(printing);
                  setPrintingsFor(null);
                }}
                onClear={() => {
                  onSetPrinting(null);
                  setPrintingsFor(null);
                }}
              />
            </div>
          ) : null}

          <div className="professor-mtg-reveal-links">
            <a href={scryfallCardPageUrlV1(card.name)} target="_blank" rel="noreferrer">
              Oracle text & rulings
            </a>
            <a href={tcgplayerCardSearchUrlV1(card.name)} target="_blank" rel="noreferrer">
              TCGplayer
            </a>
          </div>

          <p className="professor-mtg-reveal-tip">
            Tip: press and hold a card to pick it up. To swap commanders, use Make this the
            commander here, on a search result, or on a row.
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
