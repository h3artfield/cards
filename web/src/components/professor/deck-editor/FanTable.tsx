"use client";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import { copies, fanEntries } from "./visual-library";

const motifs: Record<string, [string, string]> = {
  Creatures: ["#9cdec1", "M12 21C1 15 8 6 20 3 19 12 19 17 12 21ZM4 22 16 8M11 14l0-5m1 4 5-1"],
  Artifacts: ["#e5be81", "M12 2 22 8v9l-10 5L2 17V8ZM2 8l10 5 10-5M12 13v9M7 5l10 5v5"],
  Enchantments: ["#d6acf7", "M12 1l3 8 7 3-7 3-3 8-3-8-7-3 7-3ZM5 3v4M3 5h4M19 17v4m-2-2h4"],
  Instants: ["#8fcfee", "M15 2 4 14h7l-2 8L20 9h-7Z"],
  Sorceries: ["#ffa786", "M12 22C-2 15 12 10 9 2q8 4 6 11l4-4q4 9-7 13Zm0 0q-5-4 1-8-1 3 2 5"],
  Lands: ["#c1d894", "M1 19l7-11 3 4 4-8 8 15ZM7 19l4-7m1-1 3 2 3-3"],
  Planeswalkers: ["#fabd77", "M4 5l8 17 8-17-6 7-2-10-2 10Z"],
};
export function Crest({ label }: { label: string }) {
  const [, path] = motifs[label] ?? ["#ffd396", "M12 2 22 12 12 22 2 12ZM12 7v10m-5-5h10"];
  return (
    <svg
      aria-hidden="true"
      style={{ color: "currentColor" }}
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={path} />
    </svg>
  );
}

type Tile = (card: Piece, i: number, single: boolean, fan: true, stop: boolean, pile?: string) => ReactNode;
type Entry = { card: Piece; index: number; single: boolean };
function Arc({ entries, tile, first, pile }: { entries: Entry[]; tile: Tile; first: boolean; pile?: string }) {
  const n = entries.length;
  return (
    <div
      className="vd-arc"
      style={{ "--gaps": n - 1 } as CSSProperties}
      onKeyDown={(e) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        const buttons = Array.from(e.currentTarget.closest(".vd-bank")!.querySelectorAll("button"));
        const i = buttons.indexOf(e.target as HTMLButtonElement);
        const next =
          e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : i + (e.key === "ArrowLeft" ? -1 : 1);
        if (buttons[next]) {
          e.preventDefault();
          buttons[next].focus();
        }
      }}
    >
      {entries.map(({ card, index, single }, i) => {
        const a = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
        const bend = Math.min(1, (n - 1) / 6);
        return (
          <div
            key={card.key + ":" + index}
            className="vd-seat"
            style={
              {
                "--step": n === 1 ? 0.5 : i / (n - 1),
                "--angle": a * 12 * bend + "deg",
                "--dip": a * a * 19 * bend + "px",
                "--delay": Math.min(240, i * 28) + "ms",
              } as CSSProperties
            }
          >
            {tile(card, index, single, true, first && i === 0, pile)}
          </div>
        );
      })}
    </div>
  );
}

export function FanTable({
  groups,
  expand,
  tile,
  hand = false,
}: {
  groups: [string, Piece[]][];
  expand: boolean;
  tile: Tile;
  hand?: boolean;
}) {
  const table = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(1080);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) resize(Math.round(entry.contentRect.width));
    });
    observer.observe(table.current!);
    return () => observer.disconnect();
  }, []);
  const columns = width > 1070 ? 3 : width >= 694 ? 2 : 1;
  // Keep visible slices wide enough to pick, and distribute remainders across arcs.
  const cap = hand
    ? Math.min(10, Math.max(4, Math.floor((width - 70) / 36)))
    : Math.min(12, Math.max(4, Math.floor((width / columns - 76) / (width < 490 ? 45 : 33))));
  return (
    <div ref={table} className={"vd-fans" + (hand ? " vd-dealt" : "")}>
      {groups.map(([label, rows]) => {
        const entries = fanEntries(rows, expand, hand);
        const arcs = Math.ceil(entries.length / cap);
        const span = Math.min(columns, Math.max(arcs, 1));
        if (!arcs && !rows.length) {
          return (
            <section
              key={label}
              id={"vd-" + label}
              className="vd-bank"
              data-grab-bucket={"group:" + label}
              aria-label={label}
            >
              <h4>
                <Crest label={label} />
                {label}
                <b>0</b>
              </h4>
            </section>
          );
        }
        if (!arcs) return null;
        return (
          <section
            key={label}
            id={hand ? undefined : "vd-" + label}
            className="vd-bank"
            data-grab-bucket={hand ? undefined : "group:" + label}
            aria-label={label + ". Use left and right arrows to browse cards."}
            onFocus={(e) => {
              if (e.target instanceof HTMLButtonElement) {
                const active = e.currentTarget.querySelector<HTMLButtonElement>('button[tabindex="0"]');
                if (active) active.tabIndex = -1;
                e.target.tabIndex = 0;
              }
            }}
            style={
              {
                "--tint": motifs[label]?.[0] ?? "#eec987",
                flexBasis: hand ? "100%" : "calc(" + (span / columns) * 100 + "% - 24px)",
              } as CSSProperties
            }
          >
            {!hand && (
              <h4>
                <Crest label={label} />
                {label}
                <b>{copies(rows)}</b>
              </h4>
            )}
            <div
              className="vd-runs"
              style={{
                gridTemplateColumns:
                  "repeat(" + (hand ? 1 : Math.ceil(arcs / Math.ceil(arcs / columns))) + ", minmax(0,1fr))",
              }}
            >
              {Array.from({ length: arcs }, (_, i) => (
                <Arc
                  key={i}
                  tile={tile}
                  pile={label}
                  first={i === 0}
                  entries={entries.slice(
                    Math.floor((i * entries.length) / arcs),
                    Math.floor(((i + 1) * entries.length) / arcs),
                  )}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// The button never transforms. Only the paper above it moves, so a pointer sitting
// on an exposed sliver never falls into the next card as the highlighted card rises.
export function useFanPreview(links?: { from: string; to: string; strength: number }[]) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let selected: HTMLElement | null = null;

    let delay = 0;
    const trace = el.querySelector<SVGSVGElement>(".vd-lightpath")!;
    // Measure actual wrapped text, including the optional link after it arrives.
    function fitCaption(card: HTMLElement, cy: number, halfHeight: number) {
      const caption = card.querySelector<HTMLElement>(".vd-name")!;
      const clearance = caption.offsetHeight + 20;
      const lift = Math.max(
        halfHeight + 13 - cy,
        Math.min(-card.offsetHeight * 0.62, innerHeight - clearance - halfHeight - cy),
      );
      card.style.setProperty("--rise", lift + "px");
      return cy + lift;
    }

    function connect(card: HTMLElement, cx: number, cy: number, half: number) {
      if (
        motion.matches ||
        !links?.length ||
        !card.isConnected ||
        card !== selected ||
        innerHeight < 390 ||
        el.clientWidth < 660
      )
        return;
      const name = card.dataset.card;
      const neighbors = new Map<string, number>();
      for (const link of links) {
        const other = link.from === name ? link.to : link.to === name ? link.from : null;
        if (other && link.strength >= 0.8)
          neighbors.set(other, Math.max(link.strength, neighbors.get(other) ?? 0));
      }
      if (!neighbors.size) return;
      // Pick a single visible partner. Never draw lines for nearby cards alone.
      const options = [];
      for (const target of el.querySelectorAll<HTMLElement>(".vd-arc [data-card]")) {
        const weight = neighbors.get(target.dataset.card!);
        if (!weight) continue;
        const rect = target.getBoundingClientRect();
        const x = rect.left + 16,
          y = rect.top + rect.height * 0.37;
        if (
          y < 30 ||
          y > innerHeight - 24 ||
          (Math.abs(x - cx) < half + 48 && Math.abs(y - cy) < half * 1.4 + 64)
        )
          continue;
        const distance = Math.hypot(x - cx, y - cy);
        if (distance > 730) continue;
        options.push({ x, y, score: weight - distance / 5500, name: target.dataset.card });
      }
      const best = options.sort((a, b) => b.score - a.score)[0];
      if (!best) return;
      const bounds = el.getBoundingClientRect();
      const x = best.x - bounds.x,
        y = best.y - bounds.y;
      const startX = cx - bounds.x;
      card.dataset.partner = best.name;
      card.querySelector(".vd-thread-label")!.textContent = "Possible link · " + best.name;
      const source = card.getBoundingClientRect();
      const correctedY = fitCaption(
        card,
        source.top + source.height / 2,
        (half * source.height) / source.width,
      );
      // Start at the edge of the preview, keeping rules text and actions legible.
      const dx = x - startX,
        dy = y - (correctedY - bounds.y);
      const edge = Math.min(1, half / Math.abs(dx || 0.001), (half * 1.394) / Math.abs(dy || 0.001));
      const fromX = startX + dx * edge,
        fromY = correctedY - bounds.y + dy * edge;
      const path = [
        "M",
        fromX,
        fromY,
        "Q",
        (fromX + x) / 2,
        (fromY + y) / 2 - Math.min(56, Math.abs(x - fromX) * 0.18),
        x,
        y,
      ].join(" ");
      trace.querySelectorAll(":scope > path").forEach((line) => line.setAttribute("d", path));
      trace.querySelector("g")!.setAttribute("transform", "translate(" + x + " " + y + ")");
      trace.setAttribute("data-lit", "");
    }

    function release() {
      if (!selected) return;
      clearTimeout(delay);
      trace.removeAttribute("data-lit");
      const label = selected.querySelector(".vd-thread-label");
      if (label) label.textContent = "";
      selected.removeAttribute("data-raised");
      delete selected.dataset.partner;
      selected = null;
    }
    function activate(card: HTMLElement) {
      if (selected === card) return;
      release();
      const box = card.getBoundingClientRect(),
        bounds = el.getBoundingClientRect();
      const center = box.x + box.width / 2;
      const scale = Math.min(
        3.3,
        305 / box.width,
        (bounds.width - 26) / box.width,
        Math.max(1, (innerHeight - 146) / box.height),
      );
      const margin = (box.width * scale) / 2 + 12;
      const shift = Math.max(bounds.left + margin - center, Math.min(0, bounds.right - margin - center));
      const cy = box.top + box.height / 2;
      const halfHeight = (box.height * scale) / 2;
      card.style.setProperty("--zoom", String(scale));
      card.style.setProperty("--shift", shift + "px");
      selected = card;
      card.dataset.raised = "";
      const previewY = fitCaption(card, cy, halfHeight);
      delay = window.setTimeout(() => connect(card, center + shift, previewY, (box.width * scale) / 2), 290);
    }
    const find = (target: EventTarget | null) =>
      target instanceof Element ? target.closest<HTMLElement>(".vd-arc .vd-tile") : null;
    function point(e: PointerEvent) {
      if (e.buttons || document.body.classList.contains("professor-mtg-grabbing")) {
        release();
        return;
      }
      if (e.pointerType === "touch") return;
      const card = find(e.target);
      if (!card) {
        release();
        return;
      }
      activate(card);
    }
    function focus(e: FocusEvent) {
      const card = find(e.target);
      if (card === selected) return;
      if (card?.matches(":focus-visible")) activate(card);
      else release();
    }
    function blurCard(e: FocusEvent) {
      // Clicking a fan can blur the toolbar before the click handler reads the traced partner.
      if (selected && find(e.target) === selected) release();
    }
    const dismissPreview = () => {
      if (el.dataset.editing === "true") release();
    };
    el.addEventListener("pointerdown", dismissPreview);
    el.addEventListener("pointermove", point);
    el.addEventListener("pointerleave", release);
    el.addEventListener("focusin", focus);
    el.addEventListener("focusout", blurCard);
    function scroll() {
      const keyboard = selected?.matches(":focus-visible") ? selected : null;
      release();
      if (keyboard) {
        const box = keyboard.getBoundingClientRect();
        if (box.top >= 0 && box.bottom <= innerHeight) activate(keyboard);
      }
    }
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", release);
    window.addEventListener("blur", release);
    motion.addEventListener("change", release);
    return () => {
      release();
      el.removeEventListener("pointerdown", dismissPreview);
      el.removeEventListener("pointermove", point);
      el.removeEventListener("pointerleave", release);
      el.removeEventListener("focusin", focus);
      el.removeEventListener("focusout", blurCard);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", release);
      window.removeEventListener("blur", release);
      motion.removeEventListener("change", release);
    };
  }, [links]);
  return root;
}
