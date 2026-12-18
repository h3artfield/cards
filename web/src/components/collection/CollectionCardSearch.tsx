"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CollectionPrintingPicker } from "@/components/collection/CollectionPrintingPicker";
import { apiFetch } from "@/lib/api-client";
import { authError, authInput, authSubtext } from "@/lib/customer-auth-ui";
import type { CollectionImportCandidate } from "@/lib/collection/collection-import-parse";
import type { CollectionFinish } from "@/lib/collection/collection-finish";
import type { CollectionCard } from "@/lib/types";

function cardThumb(name: string): string {
  return `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=image&version=small`;
}

export function CollectionCardSearch({
  slug,
  onAdded,
  compact = false,
}: {
  slug: string;
  onAdded: (card: CollectionCard) => void;
  /** One field. Name suggestions start after two characters. */
  compact?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestIndex, setSuggestIndex] = useState(0);
  const [hits, setHits] = useState<CollectionImportCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const pickedRef = useRef("");
  const listId = useId();

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || q === pickedRef.current) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void apiFetch<{ names?: string[] }>(
        `/api/store/${encodeURIComponent(slug)}/collection/card-search?suggest=1&q=${encodeURIComponent(q)}`,
        { signal: controller.signal },
      )
        .then((data) => {
          const names = (data.names ?? []).filter((name) => typeof name === "string" && name.trim());
          setSuggestions(names);
          setSuggestIndex(0);
          setSuggestOpen(names.length > 0);
          setError(null);
        })
        .catch(() => {
          /* The next keystroke cancelled this list. */
        });
    }, 160);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, slug]);

  useEffect(() => {
    function onDocClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setSuggestOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  async function loadPrintings(name: string) {
    pickedRef.current = name;
    setQuery(name);
    setSuggestions([]);
    setSuggestOpen(false);
    setHits([]);
    setTotal(0);
    setSearching(true);
    setError(null);
    try {
      const data = await apiFetch<{ results?: CollectionImportCandidate[]; total?: number; failed?: boolean }>(
        `/api/store/${encodeURIComponent(slug)}/collection/card-search?q=${encodeURIComponent(name)}`,
      );
      setHits(data.results ?? []);
      setTotal(data.total ?? data.results?.length ?? 0);
      if (data.failed && !data.results?.length) setError("The card database didn't answer. Try the name again.");
      else if (!data.results?.length) setError(`No printings found for “${name}”.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Card search failed");
    } finally {
      setSearching(false);
    }
  }

  function pickName(name: string) {
    void loadPrintings(name);
  }

  async function addPrinting(scryfallId: string, finish: CollectionFinish) {
    setSaving(`${scryfallId}:${finish}`);
    setError(null);
    try {
      const data = await apiFetch<{ card: CollectionCard }>(
        `/api/store/${encodeURIComponent(slug)}/collection`,
        {
          method: "POST",
          body: JSON.stringify({ scryfallId, finish }),
        },
      );
      onAdded(data.card);
      setHits([]);
      setTotal(0);
      setSuggestions([]);
      setSuggestOpen(false);
      setQuery("");
      pickedRef.current = "";
      searchRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add that card");
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className={compact ? "contents" : "rounded-md border border-[var(--line-subtle)] bg-[var(--ink-800)] p-4"}>
      {compact ? null : (
        <>
          <p className="text-sm font-semibold text-[var(--text-hi)]">Add by name</p>
          <p className={`mt-1 ${authSubtext}`}>
            Type the card, then pick the set, art, and foil. That printing goes in
            your binder immediately.
          </p>
        </>
      )}

      <div ref={rootRef} className={compact ? "relative w-56 max-w-full shrink-0" : "relative"}>
        <input
          ref={searchRef}
          type="search"
          value={query}
          role="combobox"
          aria-expanded={suggestOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            suggestOpen && suggestions[suggestIndex] ? `${listId}-${suggestIndex}` : undefined
          }
          onChange={(event) => {
            pickedRef.current = "";
            setHits([]);
            setTotal(0);
            setError(null);
            setQuery(event.target.value);
            if (event.target.value.trim().length < 2) setSuggestions([]);
            setSuggestOpen(event.target.value.trim().length >= 2);
          }}
          onFocus={() => {
            if (suggestions.length > 0 && query.trim() !== pickedRef.current) setSuggestOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && suggestions.length) {
              event.preventDefault();
              setSuggestOpen(true);
              setSuggestIndex((index) => Math.min(suggestions.length - 1, index + 1));
              return;
            }
            if (event.key === "ArrowUp" && suggestions.length) {
              event.preventDefault();
              setSuggestIndex((index) => Math.max(0, index - 1));
              return;
            }
            if (event.key === "Escape") {
              setSuggestOpen(false);
              return;
            }
            if (event.key === "Enter") {
              event.preventDefault();
              const chosen = suggestOpen ? suggestions[suggestIndex] : undefined;
              if (chosen) pickName(chosen);
              else if (query.trim().length >= 2) pickName(query.trim());
            }
          }}
          placeholder={compact ? "Add card" : "Card name, e.g. Lightning Bolt"}
          className={compact ? `${authInput} !mt-0 h-12 w-full !py-0` : authInput}
          aria-label="Search for a card to add"
        />
        {suggestOpen && suggestions.length > 0 ? (
          <ul
            id={listId}
            role="listbox"
            className="absolute left-0 z-40 mt-1 max-h-80 w-[22rem] max-w-[calc(100vw-2rem)] overflow-auto rounded-md border border-[#e0d6c4] bg-[#fffdf8] py-1 shadow-lg"
          >
            {suggestions.map((name, index) => (
              <li key={name} id={`${listId}-${index}`} role="option" aria-selected={index === suggestIndex}>
                <button
                  type="button"
                  className={`flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm text-[#14110e] hover:bg-[#f6f1e7] ${
                    index === suggestIndex ? "bg-[#f6f1e7]" : ""
                  }`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pickName(name)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={cardThumb(name)}
                    alt=""
                    className="h-12 w-9 shrink-0 rounded bg-[#efe8db] object-cover"
                    onError={(event) => {
                      event.currentTarget.style.visibility = "hidden";
                    }}
                  />
                  <span className="min-w-0">{name}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {searching || error || hits.length ? (
        <div className={compact ? "basis-full" : undefined}>
          {searching ? <p className={`mt-3 ${authSubtext}`}>Loading printings…</p> : null}
          {error ? <p className={`mt-3 ${authError}`}>{error}</p> : null}
          {hits.length ? (
            <CollectionPrintingPicker
              candidates={hits}
              total={total}
              busyId={saving}
              onPick={(id, finish) => void addPrinting(id, finish)}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
