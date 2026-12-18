"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { toggleGallerySelection } from "@/lib/christmas-gallery";

type Printing = {
  scryfallId: string;
  name: string;
  setName?: string;
  setCode: string;
  collectorNumber: string;
  image?: string;
};

type MadeCard = {
  id: string;
  name: string;
  setName: string;
  image: string;
  thumb?: string | null;
  createdAt: string;
  hidden?: boolean;
  mine?: boolean;
};

function downloadName(name: string): string {
  const slug = name.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "card"}-christmas.jpg`;
}

const ORANGE = "#F2913D";
const INK = "#2B1C10";

const filledButton: CSSProperties = {
  fontWeight: 600,
  fontSize: 15,
  color: INK,
  background: ORANGE,
  border: `1px solid ${ORANGE}`,
  borderRadius: 8,
  padding: "11px 16px",
  minHeight: 44,
};

const quietButton: CSSProperties = {
  ...filledButton,
  color: ORANGE,
  background: "transparent",
};

export function ChristmasfyCard({
  slug,
  ink,
  quiet,
  light,
}: {
  slug: string;
  ink: string;
  quiet: string;
  light: boolean;
}) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [printings, setPrintings] = useState<Printing[]>([]);
  const [selected, setSelected] = useState<Printing | null>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [saved, setSaved] = useState<MadeCard | null>(null);
  const [made, setMade] = useState<MadeCard[]>([]);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [canHide, setCanHide] = useState(false);
  const pickedRef = useRef("");
  const generation = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const field = light ? "#fffdf8" : "#1a1f30";
  const line = light ? "#c9b79a" : "#343b55";

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || q === pickedRef.current) {
      if (q.length < 2) {
        setSuggestions([]);
        setOpen(false);
      }
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(`/api/store/${encodeURIComponent(slug)}/news/christmasfy?suggest=1&q=${encodeURIComponent(q)}`, {
        signal: controller.signal,
      })
        .then(async (res) => (res.ok ? ((await res.json()) as { names?: string[] }) : { names: [] }))
        .then((data) => {
          const names = (data.names ?? []).filter((name) => name.trim());
          setSuggestions(names);
          setActive(0);
          setOpen(names.length > 0);
        })
        .catch(() => {});
    }, 160);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, slug]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const me = await fetch("/api/admin/me", { credentials: "include", signal: controller.signal }).catch(() => null);
      const admin = me?.ok ? ((await me.json()) as { activeStore?: { storeSlug?: string } }) : null;
      const mine = admin?.activeStore?.storeSlug === slug;
      if (controller.signal.aborted) return;
      setCanHide(mine);
      const res = await fetch(
        mine ? "/api/admin/christmas-cards" : `/api/store/${encodeURIComponent(slug)}/news/christmasfy?gallery=1`,
        { credentials: "include", signal: controller.signal },
      );
      const data = (await res.json()) as { cards?: MadeCard[] };
      if (!controller.signal.aborted && res.ok) setMade(data.cards ?? []);
    })().catch(() => {});
    return () => controller.abort();
  }, [slug]);

  useEffect(() => {
    function onDoc(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  async function loadPrintings(name: string) {
    pickedRef.current = name;
    setQuery(name);
    setSuggestions([]);
    setOpen(false);
    setPrintings([]);
    setSelected(null);
    setResult(null);
    setSaved(null);
    setError(null);
    setSearching(true);
    try {
      const res = await fetch(`/api/store/${encodeURIComponent(slug)}/news/christmasfy?q=${encodeURIComponent(name)}`);
      const data = (await res.json()) as { printings?: Printing[]; error?: string; failed?: boolean };
      if (!res.ok) throw new Error(data.error ?? "Card search failed");
      const rows = data.printings ?? [];
      setPrintings(rows);
      if (rows.length === 1) setSelected(rows[0] ?? null);
      if (!rows.length) setError(data.failed ? "The card database didn't answer. Try the name again." : `No printings found for “${name}”.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Card search failed");
    } finally {
      setSearching(false);
    }
  }

  function startOver() {
    generation.current += 1;
    pickedRef.current = "";
    setQuery("");
    setSuggestions([]);
    setOpen(false);
    setPrintings([]);
    setSelected(null);
    setResult(null);
    setSaved(null);
    setError(null);
    setSearching(false);
    setBusy(false);
  }

  function downloadResult() {
    if (!result) return;
    const link = document.createElement("a");
    link.href = result;
    link.download = downloadName(selected?.name ?? "card");
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function deletePicked() {
    if (pickedIds.length === 0) return;
    const noun = pickedIds.length === 1 ? "this picture" : `${pickedIds.length} pictures`;
    if (!window.confirm(`Delete ${noun}?`)) return;
    const results = await Promise.all(
      pickedIds.map(async (id) => {
        const res = await fetch(`/api/admin/christmas-cards/${encodeURIComponent(id)}`, {
          method: "DELETE",
          credentials: "include",
        });
        return res.ok ? id : null;
      }),
    );
    const gone = new Set(results.filter((id): id is string => Boolean(id)));
    if (gone.size === 0) return;
    setMade((current) => current.filter((row) => !gone.has(row.id)));
    setPickedIds((current) => current.filter((id) => !gone.has(id)));
    if (saved && gone.has(saved.id)) {
      setResult(null);
      setSaved(null);
    }
  }

  async function removeOwn(card: MadeCard) {
    if (!window.confirm(`Delete the ${card.name} picture?`)) return;
    const res = await fetch(`/api/store/${encodeURIComponent(slug)}/news/christmasfy`, {
      method: "DELETE",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: card.id }),
    });
    if (!res.ok) {
      setError("That picture could not be deleted.");
      return;
    }
    setMade((current) => current.filter((row) => row.id !== card.id));
    if (saved?.id === card.id) {
      setResult(null);
      setSaved(null);
    }
  }

  async function removeCard(card: MadeCard) {
    if (!window.confirm(`Delete the ${card.name} picture?`)) return;
    const res = await fetch(`/api/admin/christmas-cards/${encodeURIComponent(card.id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (!res.ok) return;
    setMade((current) => current.filter((row) => row.id !== card.id));
    if (saved?.id === card.id) {
      setResult(null);
      setSaved(null);
    }
  }

  async function setHidden(card: MadeCard, hidden: boolean) {
    const res = await fetch(`/api/admin/christmas-cards/${encodeURIComponent(card.id)}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hidden }),
    });
    if (!res.ok) return;
    setMade((current) => current.map((row) => (row.id === card.id ? { ...row, hidden } : row)));
  }

  async function christmasfy() {
    if (!selected || busy) return;
    const ticket = ++generation.current;
    const printing = selected;
    setBusy(true);
    setError(null);
    setResult(null);
    setSaved(null);
    try {
      const res = await fetch(`/api/store/${encodeURIComponent(slug)}/news/christmasfy`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scryfallId: printing.scryfallId }),
      });
      const data = (await res.json()) as { image?: string; error?: string; card?: MadeCard | null };
      if (ticket !== generation.current) return;
      if (!res.ok || !data.image) throw new Error(data.error ?? "Christmasfy didn't answer. Try again.");
      setResult(data.image);
      if (data.card?.id && data.card.image) {
        const card = { ...data.card, mine: true };
        setSaved(card);
        setMade((current) => [card, ...current.filter((row) => row.id !== card.id)]);
      }
    } catch (err) {
      if (ticket !== generation.current) return;
      setError(err instanceof Error ? err.message : "Christmasfy didn't answer. Try again.");
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }

  return (
    <section id="christmasfy" className="ledger-slab" data-depth="mid" style={{ color: ink }}>
      <h2 style={{ fontFamily: "var(--font-display), Georgia, serif", fontSize: "clamp(1.6rem, 4vw, 2.2rem)", fontWeight: 600, letterSpacing: "0.04em", textAlign: "center" }}>
        Christmasfy
      </h2>
      <p style={{ color: quiet, fontSize: 16, textAlign: "center", margin: "8px auto 14px", maxWidth: 460 }}>
        Type a card, pick the printing, and Christmasfy its picture.
      </p>
      <div ref={rootRef} className="relative">
        <input
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && suggestions[active] ? `${listId}-${active}` : undefined}
          aria-label="Search for a card to Christmasfy"
          value={query}
          placeholder="Card name, e.g. Sol Ring"
          onChange={(event) => {
            pickedRef.current = "";
            setPrintings([]);
            setSelected(null);
            setResult(null);
            setSaved(null);
            setError(null);
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0 && query.trim() !== pickedRef.current) setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && suggestions.length) {
              event.preventDefault();
              setOpen(true);
              setActive((index) => Math.min(suggestions.length - 1, index + 1));
            } else if (event.key === "ArrowUp" && suggestions.length) {
              event.preventDefault();
              setActive((index) => Math.max(0, index - 1));
            } else if (event.key === "Escape") {
              setOpen(false);
            } else if (event.key === "Enter") {
              event.preventDefault();
              const chosen = open ? suggestions[active] : undefined;
              if (chosen) void loadPrintings(chosen);
              else if (query.trim().length >= 2) void loadPrintings(query.trim());
            }
          }}
          style={{
            width: "100%",
            minHeight: 44,
            borderRadius: 8,
            border: `1px solid ${line}`,
            background: field,
            color: ink,
            fontSize: 16,
            padding: "10px 12px",
          }}
        />
        {open && suggestions.length > 0 ? (
          <ul
            id={listId}
            role="listbox"
            className="mt-1 max-h-72 overflow-auto rounded-md py-1"
            style={{ background: field, border: `1px solid ${line}` }}
          >
            {suggestions.map((name, index) => (
              <li key={name} id={`${listId}-${index}`} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  className="block w-full px-3 py-2 text-left"
                  style={{ background: index === active ? (light ? "#f6f1e7" : "#242a3d") : "transparent", color: ink, fontSize: 16 }}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => void loadPrintings(name)}
                >
                  {name}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {searching ? <p style={{ marginTop: 12, color: quiet, fontSize: 16 }}>Looking up printings…</p> : null}
      {printings.length > 0 ? (
        <ul className="mt-3 max-h-72 space-y-2 overflow-auto" aria-label="Printings">
          {printings.map((hit) => {
            const on = selected?.scryfallId === hit.scryfallId;
            return (
              <li key={hit.scryfallId}>
                <button
                  type="button"
                  onClick={() => {
                    setSelected(hit);
                    setResult(null);
                    setSaved(null);
                    setError(null);
                  }}
                  className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left"
                  style={{ border: `1px solid ${on ? ORANGE : line}`, background: on ? (light ? "#fff6ea" : "#241c14") : "transparent" }}
                >
                  {hit.image ? (
                    <img src={hit.image} alt="" className="h-16 w-12 shrink-0 object-cover" />
                  ) : (
                    <span className="h-16 w-12 shrink-0" style={{ background: line }} />
                  )}
                  <span className="min-w-0">
                    <span className="block font-semibold" style={{ fontSize: 16 }}>{hit.name}</span>
                    <span className="block" style={{ color: quiet, fontSize: 14 }}>
                      {hit.setName ?? hit.setCode.toUpperCase()} #{hit.collectorNumber}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <button
        type="button"
        disabled={!selected || busy}
        onClick={() => void christmasfy()}
        className="mt-3"
        style={{
          fontWeight: 600,
          fontSize: 15,
          color: INK,
          background: ORANGE,
          border: `1px solid ${ORANGE}`,
          borderRadius: 8,
          padding: "11px 16px",
          minHeight: 44,
          opacity: !selected || busy ? 0.45 : 1,
        }}
      >
        {busy ? "Christmasfying…" : "Christmasfy"}
      </button>
      {error ? <p style={{ marginTop: 12, color: "#b3202a", fontSize: 16 }}>{error}</p> : null}
      {result ? (
        <div className="mt-4">
          <img src={result} alt={`Christmas version of ${selected?.name ?? "the card"}`} className="mx-auto block max-h-[28rem] max-w-full" />
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={downloadResult} style={filledButton}>
              Download
            </button>
            <button type="button" onClick={startOver} style={quietButton}>
              New
            </button>
            {saved ? (
              <button type="button" onClick={() => void (canHide ? removeCard(saved) : removeOwn(saved))} style={quietButton}>
                Delete
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {made.length > 0 ? (
        <div className="mt-8">
          <p style={{ color: quiet, fontSize: 16, textAlign: "center" }}>Made at the Lodge</p>
          {canHide ? (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                disabled={pickedIds.length === 0}
                onClick={() => void deletePicked()}
                style={{ ...filledButton, opacity: pickedIds.length === 0 ? 0.45 : 1 }}
              >
                {pickedIds.length === 0 ? "Select pictures to delete" : `Delete ${pickedIds.length}`}
              </button>
            </div>
          ) : null}
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {made.map((card) => {
              const on = pickedIds.includes(card.id);
              const picture = (
                <span className="relative block">
                  <img
                    src={card.thumb || card.image}
                    alt=""
                    className="w-full"
                    style={on ? { outline: `3px solid ${ORANGE}`, outlineOffset: 3 } : undefined}
                  />
                  {canHide ? (
                    <span
                      aria-hidden
                      style={{
                        position: "absolute",
                        top: 8,
                        right: 8,
                        width: 22,
                        height: 22,
                        borderRadius: 11,
                        border: `2px solid ${ORANGE}`,
                        background: on ? ORANGE : "rgba(0,0,0,0.55)",
                        color: INK,
                        display: "grid",
                        placeItems: "center",
                        fontSize: 14,
                        fontWeight: 700,
                      }}
                    >
                      {on ? "✓" : ""}
                    </span>
                  ) : null}
                </span>
              );
              return (
                <li key={card.id} style={{ opacity: card.hidden ? 0.45 : 1 }}>
                  {canHide ? (
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={`${on ? "Selected" : "Select"} ${card.name}`}
                      onClick={() => setPickedIds((current) => toggleGallerySelection(current, card.id))}
                      className="block w-full text-left"
                    >
                      {picture}
                    </button>
                  ) : (
                    <img src={card.thumb || card.image} alt={card.name} className="w-full" />
                  )}
                  <p className="mt-1 text-center" style={{ color: ink, fontSize: 14 }}>
                    {card.name}
                  </p>
                  {canHide ? (
                    <button
                      type="button"
                      onClick={() => void setHidden(card, !card.hidden)}
                      className="mx-auto mt-1 block"
                      style={{ color: ORANGE, background: "transparent", border: "none", fontSize: 14, textDecoration: "underline" }}
                    >
                      {card.hidden ? "Show" : "Hide"}
                    </button>
                  ) : card.mine ? (
                    <button
                      type="button"
                      onClick={() => void removeOwn(card)}
                      className="mx-auto mt-1 block"
                      style={{ color: ORANGE, background: "transparent", border: "none", fontSize: 14, textDecoration: "underline" }}
                    >
                      Delete
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
