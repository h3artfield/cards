import type { DeckEditorCard } from "./types";

type FileGroup = (card: DeckEditorCard, label: string) => void;
type UnfileGroup = (card: DeckEditorCard, label: string) => boolean;
type ExtraPile = (card: DeckEditorCard, label: string) => boolean;

let fileGroup: FileGroup | null = null;
let unfileGroup: UnfileGroup | null = null;
let extraPile: ExtraPile | null = null;

/** The visual deck registers the drop handler the grab tray calls. */
export function registerVisualFileGroup(next: FileGroup | null) {
  fileGroup = next;
}

export function fileVisualGroup(card: DeckEditorCard, label: string) {
  fileGroup?.(card, label);
}

export function registerVisualUnfileGroup(next: UnfileGroup | null) {
  unfileGroup = next;
}

/** True when the card was only shown in that pile because it was filed there. */
export function unfileVisualGroup(card: DeckEditorCard, label: string) {
  return unfileGroup?.(card, label) ?? false;
}

export function registerVisualExtraPile(next: ExtraPile | null) {
  extraPile = next;
}

export function isVisualExtraPile(card: DeckEditorCard, label: string) {
  return extraPile?.(card, label) ?? false;
}
