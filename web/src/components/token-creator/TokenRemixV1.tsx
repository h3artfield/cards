"use client";

import { useEffect, useId, useState } from "react";
import { TOKEN_REMIX_CHANGE_MAX_CHARS, type RemixSourceCardV1 } from "@/lib/token-creator/remix-card-v1";

const SCRYFALL = "https://api.scryfall.com";

/**
 * Remix an existing card: find any real card by name, keep its words, and say how the picture
 * should change. Only the card's text is fetched; it is drawn in our frame with new artwork.
 */
export function TokenRemixV1({
  picked,
  change,
  onPick,
  onChange,
}: {
  /** The name of the card being remixed, or null before one is picked. */
  picked: string | null;
  change: string;
  onPick: (card: RemixSourceCardV1) => void;
  onChange: (change: string) => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [names, setNames] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${SCRYFALL}/cards/autocomplete?q=${encodeURIComponent(q)}`, { signal: ctrl.signal, headers: { Accept: "application/json" } });
        const body = (await res.json()) as { data?: unknown };
        setNames(Array.isArray(body.data) ? body.data.filter((n): n is string => typeof n === "string").slice(0, 12) : []);
        setActive(0);
      } catch {
        // Aborted by the next keystroke, or offline; the list stays as it was.
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query]);

  async function pick(name: string) {
    setOpen(false);
    setQuery(name);
    setState("loading");
    try {
      const res = await fetch(`${SCRYFALL}/cards/named?exact=${encodeURIComponent(name)}`, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(String(res.status));
      onPick((await res.json()) as RemixSourceCardV1);
      setState("idle");
      setQuery("");
      setNames([]);
    } catch {
      setState("failed");
    }
  }

  const showList = open && query.trim().length >= 2 && names.length > 0;

  return (
    <div className="token-remix">
      <div className="token-search">
        <input
          className="token-input token-search__input"
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList ? `${listId}-${active}` : undefined}
          aria-label="Remix an existing card: card name"
          placeholder="Remix an existing card: type any card name…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            if (e.target.value.trim().length < 2) setNames([]);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((i) => Math.min(names.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && showList && names[active]) {
              e.preventDefault();
              void pick(names[active]!);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {showList ? (
          <ul id={listId} role="listbox" className="token-search__list">
            {names.map((name, i) => (
              <li
                key={name}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={`token-search__opt${i === active ? " token-search__opt--on" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => void pick(name)}
              >
                <span className="token-search__label">{name}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {state === "loading" ? <p className="professor-mtg-muted mt-2 text-[12px]">Fetching the card…</p> : null}
      {state === "failed" ? <p className="token-error mt-2">Could not fetch that card. Check the name and try again.</p> : null}
      {picked ? (
        <label className="token-field mt-3">
          <span className="token-field__label">Remixing {picked}: how should the art change?</span>
          <textarea
            className="token-input token-textarea"
            rows={2}
            maxLength={TOKEN_REMIX_CHANGE_MAX_CHARS}
            value={change}
            placeholder="e.g. as a zombie monkey in a neon jungle"
            onChange={(e) => onChange(e.target.value)}
          />
          <span className="token-field__hint">
            The name, cost and rules stay as they are and are set in type by us. The picture is new, and the card is drawn in the
            look you pick. A custom card, not for tournament play.
          </span>
        </label>
      ) : null}
    </div>
  );
}
