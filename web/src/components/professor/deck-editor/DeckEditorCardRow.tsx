"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { DECK_BOARD_LABELS_V1 } from "@/lib/professor-deck-editor/types-v1";
import type { DeckBoardV1, DeckMarkerV1 } from "@/lib/professor-deck-editor/types-v1";
import type { ProfessorDeckInventoryEntryV43 } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import { CardNameHoverPreview } from "../CardNameHoverPreview";
import { CardMarkerMenu } from "./CardMarkerMenu";
import { ManaCost } from "./ManaCost";
import { MarkerChips } from "./MarkerChips";
import { useCardGrabV1 } from "./card-grab-v1";
import { overlayTone } from "@/lib/collection/owned-index";
import { useDeckCardChrome } from "./deck-spotlight-v1";
import type { DeckCardPrintingV1 } from "@/lib/professor-deck-editor/types-v1";
import type { ProfessorDeckShelfCopyV43 } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import { PrintingPicker } from "./PrintingPicker";
import type { DeckEditorCard } from "./types";

/**
 * Where a card can go from where it is.
 *
 * Removal is offered only for cards the customer added. A Professor card is
 * sent to Cut instead, because Cut keeps the per-card rationale and a delete
 * throws away reasoning that cost a model call to produce and cannot be
 * recovered by adding the same card back.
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
      return ["mainboard", "considering", "cut"];
  }
}

/**
 * One control for everything you can do to the card.
 *
 * A strip of buttons used to appear across the row on hover. On a narrow
 * column that strip was wider than the row, so it covered the name and the
 * picture never had a place to start.
 */
function RowActionsMenu({
  cardName,
  why,
  whyOpen,
  onToggleWhy,
  synergySelected,
  onSynergy,
  boards,
  onMove,
  onMakeCommander,
  markerMenu,
  onRemove,
  onAddToCollection,
  onAddAllToCollection,
  slug,
  shelfCopies,
  selectedPrintingId,
  onSetPrinting,
}: {
  cardName: string;
  why?: string;
  whyOpen: boolean;
  onToggleWhy: () => void;
  synergySelected: boolean;
  onSynergy: () => void;
  boards: DeckBoardV1[];
  onMove: (board: DeckBoardV1) => void;
  onMakeCommander?: () => void;
  markerMenu: ReactNode;
  onRemove?: () => void;
  onAddToCollection?: () => Promise<string>;
  onAddAllToCollection?: () => Promise<string>;
  slug?: string;
  shelfCopies?: readonly ProfessorDeckShelfCopyV43[];
  selectedPrintingId?: string | null;
  onSetPrinting?: (printing: DeckCardPrintingV1 | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [printingsOpen, setPrintingsOpen] = useState(false);
  const [collectionNote, setCollectionNote] = useState<string | null>(null);
  const [collectionBusy, setCollectionBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const saveToCollection = (run: () => Promise<string>) => {
    if (collectionBusy) return;
    setCollectionBusy(true);
    setCollectionNote(null);
    void run()
      .then((message) => setCollectionNote(message))
      .catch(() => setCollectionNote("Could not add that."))
      .finally(() => setCollectionBusy(false));
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} data-row-menu data-grab-ignore className="relative shrink-0">
      <button
        type="button"
        className="professor-mtg-icon-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for ${cardName}`}
        title={`Actions for ${cardName}`}
        onClick={() => setOpen((value) => !value)}
      >
        ···
      </button>
      {open ? (
        <div
          className={`professor-mtg-pop absolute right-0 top-[calc(100%+0.25rem)] z-50 py-1 ${printingsOpen ? "w-[min(92vw,26rem)]" : "w-48"}`}
          role="menu"
        >
          {why ? (
            <button
              type="button"
              role="menuitem"
              className="professor-mtg-pop-item text-xs"
              aria-expanded={whyOpen}
              onClick={() => {
                onToggleWhy();
                setOpen(false);
              }}
            >
              {whyOpen ? "Hide why" : "Why this card"}
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className="professor-mtg-pop-item text-xs"
            aria-pressed={synergySelected}
            onClick={() => {
              onSynergy();
              setOpen(false);
            }}
          >
            {synergySelected ? "Hide synergy" : "Show synergy"}
          </button>
          {boards.map((board) => (
            <button
              key={board}
              type="button"
              role="menuitem"
              className="professor-mtg-pop-item text-xs"
              onClick={() => {
                onMove(board);
                setOpen(false);
              }}
            >
              Move to {DECK_BOARD_LABELS_V1[board]}
            </button>
          ))}
          {onMakeCommander ? (
            <button
              type="button"
              role="menuitem"
              className="professor-mtg-pop-item text-xs"
              onClick={() => {
                onMakeCommander();
                setOpen(false);
              }}
            >
              Make commander
            </button>
          ) : null}
          {slug && onSetPrinting ? (
            printingsOpen ? (
              <PrintingPicker
                slug={slug}
                cardName={cardName}
                shelfCopies={shelfCopies ?? []}
                selectedId={selectedPrintingId}
                onSelect={(printing) => {
                  onSetPrinting(printing);
                  setOpen(false);
                  setPrintingsOpen(false);
                }}
                onClear={() => {
                  onSetPrinting(null);
                  setOpen(false);
                  setPrintingsOpen(false);
                }}
              />
            ) : (
              <button
                type="button"
                role="menuitem"
                className="professor-mtg-pop-item text-xs"
                onClick={() => setPrintingsOpen(true)}
              >
                Change printing
              </button>
            )
          ) : null}
          {onAddToCollection ? (
            <button
              type="button"
              role="menuitem"
              className="professor-mtg-pop-item text-xs"
              disabled={collectionBusy}
              onClick={() => {
                if (onAddToCollection) saveToCollection(onAddToCollection);
              }}
            >
              Add to collection
            </button>
          ) : null}
          {onAddAllToCollection ? (
            <button
              type="button"
              role="menuitem"
              className="professor-mtg-pop-item text-xs"
              disabled={collectionBusy}
              onClick={() => {
                if (onAddAllToCollection) saveToCollection(onAddAllToCollection);
              }}
            >
              Add all to collection
            </button>
          ) : null}
          {collectionNote ? (
            <p className="px-2.5 py-1 text-[10px] leading-snug text-[var(--text-lo)]">{collectionNote}</p>
          ) : null}
          <div className="border-t border-[var(--mtg-stone-border)] px-1 py-1">{markerMenu}</div>
          {onRemove ? (
            <button
              type="button"
              role="menuitem"
              className="professor-mtg-pop-item text-xs text-[#f0a8a0]"
              onClick={() => {
                onRemove();
                setOpen(false);
              }}
            >
              Remove from deck
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function DeckEditorCardRow({
  card,
  markers,
  imageUrl,
  inventory,
  tcgPrice,
  illegalReason,
  onMove,
  onRemove,
  onMakeCommander,
  onSetCopies,
  onToggleMarker,
  onCreateAndAssignMarker,
  onDeleteMarker,
  onSynergy,
  synergySelected,
  synergyDimmed,
  onReveal,
  slug,
  onSetPrinting,
  onAddToCollection,
  onAddAllToCollection,
  showOrigin = true,
}: {
  card: DeckEditorCard;
  markers: readonly DeckMarkerV1[];
  imageUrl?: string;
  inventory?: ProfessorDeckInventoryEntryV43;
  tcgPrice?: number | null;
  /** Set when the legality report rejects this card, and shown on the row. */
  illegalReason?: string;
  onMove: (board: DeckBoardV1) => void;
  onRemove: () => void;
  onMakeCommander?: () => void;
  onSetCopies: (copies: number) => void;
  onToggleMarker: (markerId: string, assign: boolean) => void;
  onCreateAndAssignMarker: (label: string, scope: "deck" | "global") => void;
  onDeleteMarker: (markerId: string) => void;
  /** Light up what this card works with. */
  onSynergy: () => void;
  /** True while this is the card whose synergies are being shown. */
  synergySelected?: boolean;
  /** True when a synergy selection is active and this card is not part of it. */
  synergyDimmed?: boolean;
  onReveal?: (card: DeckEditorCard) => void;
  slug?: string;
  onSetPrinting?: (printing: DeckCardPrintingV1 | null) => void;
  onAddToCollection?: () => Promise<string>;
  onAddAllToCollection?: () => Promise<string>;
  /** Manual decks are all player cards, so the U mark is left off. */
  showOrigin?: boolean;
}) {
  const overlay = card.copyOwnership
    ? overlayTone(card.copyOwnership)
    : inventory && inventory.quantity > 0
      ? "buy_here"
      : "none";
  const buyHere = overlay === "buy_here" || overlay === "mixed";
  const shopPrice =
    buyHere && inventory?.listPrice != null && inventory.listPrice > 0 ? inventory.listPrice : null;

  // The Professor's reasoning for this exact card. It is the one thing this
  // editor has that Moxfield and Archidekt cannot show, and it is what makes a
  // cut an informed decision rather than a guess — so it gets a real disclosure
  // on the row, not a tooltip that vanishes when the pointer moves.
  const [whyOpen, setWhyOpen] = useState(false);
  const why = card.professor?.whyInThisDeck?.trim();

  // A row can be picked up too. The buttons at either end mark themselves
  // `data-grab-ignore`, so pressing one does not also lift the card.
  const grab = useCardGrabV1();
  const chrome = useDeckCardChrome(card.cardKey);

  return (
    <div
      onPointerDown={(event) => grab?.beginPress(card, event)}
      data-deck-fly={chrome.fly ? card.name : undefined}
      className={`professor-mtg-card-row professor-mtg-editor-row group flex flex-col gap-1 py-1.5 last:border-b-0 transition-opacity ${chrome.outlineClass} ${chrome.spotClass} ${
        card.board === "cut" ? "professor-mtg-editor-row--dimmed" : ""
      } ${synergyDimmed ? "professor-mtg-editor-row--muted" : ""} ${
        synergySelected ? "bg-[var(--accent-wash)]" : ""
      } ${grab?.heldKey === card.cardKey ? "professor-mtg-grab-source" : ""}`}
    >
      {/* `relative` anchors the action cluster, which is lifted out of flow so
          it stops reserving width from the card name. The line itself is a
          separate box: it is clipped to the column, and the cluster sits
          outside that clip so its menu can still drop open. */}
      <div className="relative flex min-w-0 items-center gap-1">
        <div className="professor-mtg-editor-line flex min-w-0 flex-1 items-center gap-2">
        {card.isBasicLand ? (
          <span data-grab-ignore className="flex shrink-0 items-center">
            <button
              type="button"
              className="professor-mtg-icon-btn"
              aria-label={`One fewer ${card.name}`}
              disabled={card.copies <= 1}
              onClick={() => onSetCopies(card.copies - 1)}
            >
              −
            </button>
            <span className="professor-mtg-body w-6 text-center text-[11px] tabular-nums">
              {card.copies}
            </span>
            <button
              type="button"
              className="professor-mtg-icon-btn"
              aria-label={`One more ${card.name}`}
              onClick={() => onSetCopies(card.copies + 1)}
            >
              +
            </button>
          </span>
        ) : (
          <span className="professor-mtg-muted w-4 shrink-0 text-right text-[11px] tabular-nums">
            {card.copies}
          </span>
        )}

        {/* The spacer takes the slack, so the name does not grow and jump as
            chips and prices come and go. The name may shrink, with an ellipsis,
            because a hard floor wider than the column pushed the price out of
            the column and onto the next section. Symbols give way first. */}
        <CardNameHoverPreview
          name={card.name}
          imageUrl={imageUrl}
          className="min-w-0 max-w-[17rem] shrink grow-0 basis-auto"
          onClick={() => onReveal?.(card)}
        />
        <ManaCost cost={card.display?.manaCost} />

        <span className="flex min-w-0 shrink-[8] items-center overflow-hidden">
          <MarkerChips card={card} markers={markers} showOrigin={showOrigin} />
        </span>

        <span className="min-w-0 flex-1" />

        {shopPrice != null ? (
          <span className="professor-mtg-card-price shrink-0">${shopPrice.toFixed(2)}</span>
        ) : tcgPrice != null && tcgPrice > 0 ? (
          <span
            className="professor-mtg-card-price professor-mtg-card-price--tcg shrink-0"
            title="TCGPlayer market"
          >
            TCG ${tcgPrice.toFixed(2)}
          </span>
        ) : null}
        </div>
          <RowActionsMenu
            cardName={card.name}
            why={why}
            whyOpen={whyOpen}
            onToggleWhy={() => setWhyOpen((open) => !open)}
            synergySelected={Boolean(synergySelected)}
            onSynergy={onSynergy}
            boards={destinations(card.board)}
            onMove={onMove}
            onMakeCommander={onMakeCommander}
            onRemove={card.origin === "user" ? onRemove : undefined}
            slug={slug}
            shelfCopies={inventory?.shelfCopies}
            selectedPrintingId={card.printing?.scryfallId}
            onSetPrinting={onSetPrinting}
            onAddToCollection={onAddToCollection}
            onAddAllToCollection={onAddAllToCollection}
            markerMenu={
              <CardMarkerMenu
                card={card}
                markers={markers}
                onToggle={onToggleMarker}
                onCreateAndAssign={onCreateAndAssignMarker}
                onDeleteMarker={onDeleteMarker}
              />
            }
          />
      </div>

      {whyOpen && why ? (
        <div className="border-l border-[var(--mtg-gold-dim)] pb-1 pl-2.5 pt-0.5 ml-6">
          {card.professor?.primaryRole ? (
            <p className="professor-mtg-label text-[9px]">
              {card.professor.primaryRole.replace(/[_-]+/g, " ")}
              {card.professor.structuralNecessity === "REQUIRED" ? " · load-bearing" : null}
            </p>
          ) : null}
          <p className="professor-mtg-muted mt-1 text-[11px] leading-snug">{why}</p>
        </div>
      ) : null}

      {illegalReason ? (
        <p className="pl-6 text-[11px] leading-snug text-[#f0a8a0]">{illegalReason}</p>
      ) : null}
    </div>
  );
}
