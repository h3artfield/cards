"use client";

import { useState, useId, type CSSProperties } from "react";
import "./deck-shelf-controls.css";
import { pigment } from "./deck-editor/ColorBand";
import {
  toggleShelfColor,
  type ShelfSort,
  type ShelfView,
} from "@/lib/professor-deck-editor/deck-shelf-view";

const colors = ["W", "U", "B", "R", "G", "C"];
export function DeckShelfControls({
  view,
  change,
}: {
  view: ShelfView;
  change: (patch: Partial<ShelfView>) => void;
}) {
  const [expanded, expand] = useState(false);
  const id = useId();
  const selected = colors.filter((code) => view.colors.includes(code));
  const description = selected.length ? selected.map((code) => pigment[code][0]).join(", ") : "All colors";
  return (
    <>
      <input
        aria-label="Find a deck or commander"
        type="search"
        value={view.query}
        onChange={(e) => change({ query: e.target.value })}
        placeholder="Find a deck or commander…"
      />
      <button
        className="shelf-colors"
        type="button"
        aria-controls={expanded || selected.length ? id : undefined}
        aria-expanded={expanded}
        title={description}
        aria-label={"Filter by color. " + description}
        onClick={() => expand(!expanded)}
      >
        <span className="shelf-swatches" aria-hidden="true">
          {(selected.length ? selected : colors.slice(0, 5)).map((code) => (
            <i key={code} style={{ background: pigment[code][1] }} />
          ))}
        </span>
        Colors{selected.length ? " · " + selected.length : ""}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path
            d={expanded ? "M2 8 6 4 10 8" : "M2 4 6 8 10 4"}
            stroke="currentColor"
            fill="none"
            strokeWidth="1.6"
          />
        </svg>
      </button>
      {(expanded || selected.length > 0) && (
        <div className="shelf-palette" id={id} role="group" aria-label="Deck color identity">
          {colors.map((code) => {
            const [name, bright, deep, ink, shape] = pigment[code];
            const active = selected.includes(code);
            if (!expanded && !active) return null;
            return (
              <button
                type="button"
                key={code}
                aria-pressed={active}
                style={{ "--pip": bright, "--pip-shadow": deep, "--pip-ink": ink } as CSSProperties}
                onClick={() => change({ colors: toggleShelfColor(selected, code) })}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="21"
                  height="21"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  fill="none"
                  aria-hidden="true"
                >
                  <path d={shape} />
                </svg>
                {name}
                {active && <span aria-hidden="true">✓</span>}
              </button>
            );
          })}
          {!selected.includes("C") && (
            <label title="Show only decks with exactly the selected colors">
              <input
                type="checkbox"
                checked={view.exact}
                onChange={(e) => change({ exact: e.target.checked })}
              />
              Exact colors
            </label>
          )}
          {selected.length > 0 && (
            <button
              type="button"
              className="shelf-clear-colors"
              onClick={() => change({ colors: [], exact: false })}
            >
              Clear colors
            </button>
          )}
        </div>
      )}
      <div className="shelf-sort">
        <select
          aria-label="Sort decks"
          value={view.sort}
          onChange={(e) => change({ sort: e.target.value as ShelfSort, ascending: false })}
        >
          <option value="manual">Custom order</option>
          <option value="bracket">Bracket</option>
          <option value="structure">Structure score</option>
          <option value="fit">Fit Check</option>
          <option value="owned">% owned</option>
        </select>
        <button
          type="button"
          disabled={view.sort === "manual"}
          title={
            view.sort === "manual"
              ? "Drag decks to reorder"
              : view.ascending
                ? "Lowest first. Switch to highest first"
                : "Highest first. Switch to lowest first"
          }
          aria-label={
            view.sort === "manual"
              ? "Drag decks to reorder"
              : view.ascending
                ? "Sort highest first"
                : "Sort lowest first"
          }
          onClick={() => change({ ascending: !view.ascending })}
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            stroke="currentColor"
            strokeWidth="1.8"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path
              d={
                view.ascending
                  ? "M6 20V4m-4 4 4-4 4 4M13 6h3m-3 6h6m-6 6h9"
                  : "M6 4v16m-4-4 4 4 4-4M13 6h9m-9 6h6m-6 6h3"
              }
            />
          </svg>
        </button>
      </div>
    </>
  );
}
