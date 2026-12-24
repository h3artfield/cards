import type { DeckEditOpV1 } from "./ops-v1";
import {
  deckCardKeyV1,
  deckMarkerIdV1,
  type DeckBoardV1,
  type EditableDeckV1,
} from "./types-v1";

const BOARD_LABEL: Record<DeckBoardV1, string> = {
  mainboard: "the deck",
  considering: "the bench",
  cut: "the cut pile",
};

function boardAction(board: DeckBoardV1): string {
  if (board === "considering") return "Move to bench";
  if (board === "cut") return "Move to cut";
  return "Move to deck";
}

function cardName(deck: EditableDeckV1, cardKey: string): string {
  return deck.cards.find((card) => card.cardKey === cardKey)?.name ?? "A card";
}

/** What one accepted edit should say, and the edit that reverses it. */
export function describeDeckChangeV1(
  before: EditableDeckV1,
  op: DeckEditOpV1,
): { summary: string; actionLabel: string | null; undo: DeckEditOpV1[] } {
  switch (op.op) {
    case "addCard": {
      const name = op.name.trim();
      const cardKey = deckCardKeyV1({ oracleId: op.oracleId, name });
      const existing = before.cards.find((card) => card.cardKey === cardKey);
      if (existing) {
        return {
          summary: `Moved ${existing.name} to ${BOARD_LABEL[op.board]}`,
          actionLabel: boardAction(existing.board),
          undo: [{ op: "moveCard", cardKey, board: existing.board }],
        };
      }
      return {
        summary: `Added ${name} to ${BOARD_LABEL[op.board]}`,
        actionLabel: "Remove",
        undo: [{ op: "removeCard", cardKey }],
      };
    }
    case "removeCard": {
      const card = before.cards.find((row) => row.cardKey === op.cardKey);
      if (!card) return { summary: "Removed a card", actionLabel: null, undo: [] };
      return {
        summary: `Removed ${card.name} from ${BOARD_LABEL[card.board]}`,
        actionLabel: "Add back",
        undo: [
          {
            op: "addCard",
            name: card.name,
            oracleId: card.oracleId,
            copies: card.copies,
            board: card.board,
            isLand: card.isLand,
          },
        ],
      };
    }
    case "moveCard": {
      const card = before.cards.find((row) => row.cardKey === op.cardKey);
      return {
        summary: `Moved ${card?.name ?? "a card"} to ${BOARD_LABEL[op.board]}`,
        actionLabel: card ? boardAction(card.board) : null,
        undo: card ? [{ op: "moveCard", cardKey: op.cardKey, board: card.board }] : [],
      };
    }
    case "setCopies": {
      const card = before.cards.find((row) => row.cardKey === op.cardKey);
      return {
        summary: card
          ? `Changed ${card.name} from ${card.copies} to ${op.copies} ${op.copies === 1 ? "copy" : "copies"}`
          : "Changed how many copies a card has",
        actionLabel: card ? "Restore copies" : null,
        undo: card ? [{ op: "setCopies", cardKey: op.cardKey, copies: card.copies }] : [],
      };
    }
    case "setFitBrief":
      return {summary:op.brief?"Changed the Fit Check theme":"Cleared the Fit Check theme",
        actionLabel:"Restore theme",undo:[{op:"setFitBrief",brief:before.fitBrief??null}]};
    case "setPrinting": {
      const card = [before.commander,before.partner].find(row=>row&&deckCardKeyV1(row)===op.cardKey)
        ?? before.cards.find((row) => row.cardKey === op.cardKey);
      return {
        summary: `Changed the printing of ${card?.name ?? cardName(before, op.cardKey)}`,
        actionLabel: card ? "Restore printing" : null,
        undo: card
          ? [{ op: "setPrinting", cardKey: op.cardKey, printing: card.printing ?? null }]
          : [],
      };
    }
    case "setCommander":
      return {
        summary: `Made ${op.name.trim()} the commander`,
        actionLabel: "Restore commander",
        undo: [
          {
            op: "setCommander",
            oracleId: before.commander.oracleId,
            name: before.commander.name,
            colorIdentity: before.commander.colorIdentity,
          },
        ],
      };
    case "setArrangement":
      return {summary: "Arranged the deck", actionLabel: null, undo: []};
    case "renameDeck":
      return {
        summary: `Renamed the deck to ${op.deckName.trim()}`,
        actionLabel: "Restore name",
        undo: [{ op: "renameDeck", deckName: before.deckName }],
      };
    case "createMarker": {
      const label = op.label.trim();
      return {
        summary: `Added the marker ${label}`,
        actionLabel: "Remove marker",
        undo: [{ op: "deleteMarker", markerId: deckMarkerIdV1(label, op.scope) }],
      };
    }
    case "deleteMarker": {
      const marker = before.markers.find((row) => row.id === op.markerId);
      return {
        summary: marker ? `Removed the marker ${marker.label}` : "Removed a marker",
        actionLabel: marker ? "Add marker back" : null,
        undo: marker ? [{ op: "createMarker", label: marker.label, scope: marker.scope }] : [],
      };
    }
    case "assignMarker": {
      const name = cardName(before, op.cardKey);
      const marker = before.markers.find((row) => row.id === op.markerId);
      return {
        summary: `Marked ${name}${marker ? ` as ${marker.label}` : ""}`,
        actionLabel: "Remove marker",
        undo: [{ op: "unassignMarker", cardKey: op.cardKey, markerId: op.markerId }],
      };
    }
    case "unassignMarker": {
      const name = cardName(before, op.cardKey);
      const marker = before.markers.find((row) => row.id === op.markerId);
      return {
        summary: `Cleared ${marker?.label ?? "a marker"} from ${name}`,
        actionLabel: "Add marker",
        undo: [{ op: "assignMarker", cardKey: op.cardKey, markerId: op.markerId }],
      };
    }
    case "setPrimaryMarker": {
      const card = before.cards.find((row) => row.cardKey === op.cardKey);
      return {
        summary: `Changed the main marker on ${card?.name ?? "a card"}`,
        actionLabel: card ? "Restore marker" : null,
        undo: card
          ? [{ op: "setPrimaryMarker", cardKey: op.cardKey, markerId: card.primaryMarkerId }]
          : [],
      };
    }
    case "revertToBaseline":
      return { summary: "Restored the Professor's list", actionLabel: null, undo: [] };
    default: {
      const exhaustive: never = op;
      return {
        summary: `Changed the deck (${JSON.stringify(exhaustive)})`,
        actionLabel: null,
        undo: [],
      };
    }
  }
}
