"use client";

import type { ReactNode } from "react";
import "./storefront-light-deck.css";

/**
 * Page wrapper for the Professor surfaces.
 *
 * The backdrop is a masked dot matrix plus two static accent glows and a floor
 * vignette. It replaced a pair of animated pixel-art torches, which were both
 * the most dated element on the page and the only reason these screens needed
 * a reduced-motion exemption. Nothing here moves.
 */
export function ProfessorMtgPageShell({
  children,
  identity = false,
}: {
  children: ReactNode;
  /** Deck pages use a dark commander-color wash instead of the orange dot field. */
  identity?: boolean;
}) {
  return (
    <div
      data-singles-root=""
      className={
        "professor-mtg-page flex min-h-screen flex-col" +
        (identity ? " professor-mtg-page--identity" : "")
      }
    >
      <div className="professor-mtg-backdrop" aria-hidden>
        <div className="professor-mtg-backdrop__grid" />
        <div className="professor-mtg-backdrop__glow professor-mtg-backdrop__glow--accent" />
        <div className="professor-mtg-backdrop__glow professor-mtg-backdrop__glow--cool" />
        <div className="professor-mtg-backdrop__floor" />
        <div className="professor-mtg-backdrop__grain" />
      </div>
      {children}
    </div>
  );
}
