"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { searchTokenSetsV1 } from "@/lib/token-creator/set-search-v1";
import type { TokenSetIndexEntryV1 } from "@/lib/token-creator/set-templates-v1";

/**
 * One box for picking a set: type a name, code or year, or open the list and scroll all of
 * them. Arrow keys move, Enter picks, Escape closes.
 */
export function TokenSetComboV1({
  value,
  onPick,
  onQuery,
  preview,
}: {
  /** The set in use, shown in the box when nothing is being typed. */
  value: TokenSetIndexEntryV1 | null;
  onPick: (set: TokenSetIndexEntryV1) => void;
  /** Told what is being typed, so a grid below can narrow with it. */
  onQuery?: (query: string) => void;
  /** Draws the highlighted set's template, so the list shows the design and not just a name. */
  preview?: (set: TokenSetIndexEntryV1) => ReactNode;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const all = useMemo(() => searchTokenSetsV1(""), []);
  const found = useMemo(() => (text?.trim() ? searchTokenSetsV1(text) : all), [text, all]);
  const active = Math.min(at, Math.max(0, found.length - 1));

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function type(next: string) {
    setText(next);
    setAt(0);
    setOpen(true);
    onQuery?.(next);
  }
  function close() {
    setOpen(false);
    setText(null);
    onQuery?.("");
  }
  function pick(set: TokenSetIndexEntryV1) {
    onPick(set);
    close();
  }

  return (
    <div className="token-set-combo" ref={root}>
      <div className="token-set-combo__box">
        <input
          className="token-input"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && found[active] ? `${id}-${found[active].code}` : undefined}
          aria-label="Magic set"
          autoComplete="off"
          spellCheck={false}
          placeholder={`Type a set name, or pick from all ${all.length}`}
          value={text ?? value?.name ?? ""}
          onChange={(e) => type(e.target.value)}
          onFocus={(e) => e.target.select()}
          onClick={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!open) return setOpen(true);
              const step = e.key === "ArrowDown" ? 1 : -1;
              setAt((active + step + found.length) % Math.max(1, found.length));
            } else if (e.key === "Enter") {
              if (open && found[active]) {
                e.preventDefault();
                pick(found[active]);
              }
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              close();
            }
          }}
        />
        <button
          type="button"
          className="token-set-combo__toggle"
          aria-label={open ? "Close the set list" : `Show all ${all.length} sets`}
          tabIndex={-1}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true">
            <path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {open ? (
        <div className="token-set-combo__drop">
        <ul className="token-set-combo__list" id={`${id}-list`} role="listbox" aria-label="Magic sets" ref={list}>
          {found.map((set, i) => (
            <li
              key={set.code}
              id={`${id}-${set.code}`}
              data-i={i}
              role="option"
              aria-selected={value?.code === set.code}
              className={`token-set-combo__item${i === active ? " token-set-combo__item--at" : ""}${value?.code === set.code ? " token-set-combo__item--on" : ""}`}
              onPointerMove={() => setAt(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(set)}
            >
              <span className="token-set-combo__name">{set.name}</span>
              <span className="token-set-combo__meta">
                {set.code.replace(/^t/, "").toUpperCase()} · {set.released.slice(0, 4)}
              </span>
            </li>
          ))}
          {found.length === 0 ? <li className="token-set-combo__none">No set matches “{text}”.</li> : null}
        </ul>
        {preview && found[active] ? (
          <div className="token-set-combo__preview" aria-hidden="true">
            {preview(found[active])}
            <span>{found[active].name}</span>
          </div>
        ) : null}
        </div>
      ) : null}
    </div>
  );
}
