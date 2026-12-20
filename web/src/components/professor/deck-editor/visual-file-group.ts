import type { DeckEditorCard } from "./types";

type FileGroup = (card: DeckEditorCard, label: string) => void;

let fileGroup: FileGroup | null = null;

/** The visual deck registers the drop handler the grab tray calls. */
export function registerVisualFileGroup(next: FileGroup | null) {
  fileGroup = next;
}

export function fileVisualGroup(card: DeckEditorCard, label: string) {
  fileGroup?.(card, label);
}
