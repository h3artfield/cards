"use client";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import { OracleExplain } from "../OracleExplain";
import "./commander-hover.css";

export function CommanderHover({
  slug,
  children,
  leaders,
  images,
  inspect,
}: {
  slug?: string;
  children: ReactNode;
  leaders: Piece[];
  images?: Record<string, string>;
  inspect: (c: Piece) => void;
}) {
  const [shown, show] = useState<{ index: number; x: number; y: number; width: number } | null>(null);
  const timer = useRef<number>(undefined);
  const card = shown && leaders[shown.index];
  const image = card && (images?.[card.name] || scryfallNamedImageUrl(card.name));
  const hold = () => window.clearTimeout(timer.current);
  function leave() {
    hold();
    timer.current = window.setTimeout(() => {
      show(null);
    }, 175);
  }
  function enter(target: EventTarget) {
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>(".vd-tile");
    if (!button?.parentElement) return;
    const index = Array.from(button.parentElement.querySelectorAll(".vd-tile")).indexOf(button);
    if (index < 0 || !leaders[index]) return;
    hold();
    const rect = button.getBoundingClientRect(),
      width = Math.min(356, ((window.innerHeight - 32) * 63) / 88, window.innerWidth - 24);
    const x = Math.max(12, Math.min(rect.right + 9, window.innerWidth - width - 12));
    const y = Math.max(
      12,
      Math.min((rect.top + rect.bottom - (width * 88) / 63) / 2, window.innerHeight - (width * 88) / 63 - 12),
    );
    show({ index, x, y, width });
  }
  useEffect(() => {
    const close = () => {
      if (!document.querySelector("dialog[open]")) show(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close);
    document.addEventListener("keydown", escape);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  return (
    <div
      className="vd-leaders"
      onPointerOver={(e) => {
        if (e.pointerType === "mouse") enter(e.target);
      }}
      onPointerLeave={leave}
      onFocus={(e) => {
        if (e.target.matches(":focus-visible")) enter(e.target);
      }}
      onBlur={leave}
      onClick={(e) => {
        if ((e.target as Element).closest(".vd-tile")) show(null);
      }}
    >
      {children}
      {shown &&
        card &&
        image &&
        createPortal(
          <div
            className="vd-leader-preview"
            key={card.key}
            style={{ left: shown.x, top: shown.y, width: shown.width }}
            onPointerEnter={hold}
            onPointerLeave={leave}
            onFocus={hold}
            onBlur={leave}
          >
            <button
              type="button"
              aria-label={"Inspect " + card.name + " details"}
              onClick={() => {
                show(null);
                inspect(card);
              }}
            >
              <span>
                <b>{card.name}</b>
                {card.typeLine}
                <br />
                <br />
                {card.oracleText}
              </span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={image}
                src={image}
                alt={card.name}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.hidden = true;
                }}
              />
            </button>
            {slug && <OracleExplain slug={slug} name={card.name} oracleId={card.oracleId} image />}
          </div>,
          document.body,
        )}
    </div>
  );
}
