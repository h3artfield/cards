"use client";

import { MorphingManaPips } from "./ManaPipMark";
import "./workshop.css";

/** Mana pip outlines hold, then morph into the next color while a deck loads. */
export function DeckLoading({ label }: { label: string }) {
  return (
    <div className="deck-loading pw" role="status">
      <MorphingManaPips />
      <p>{label}</p>
    </div>
  );
}
