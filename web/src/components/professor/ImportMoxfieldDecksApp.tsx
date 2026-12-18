"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { MoxfieldDeckSummaryV1 } from "@/lib/professor-deck-editor/moxfield-import-v1";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { CustomerDeckNavV1 } from "./CustomerDeckNavV1";
import { ProfessorMtgPageShell } from "./ProfessorMtgPageShell";

/**
 * Import public Commander decks from a Moxfield username (or a single deck URL)
 * onto this store's My decks shelf.
 */
export function ImportMoxfieldDecksApp({ slug }: { slug: string }) {
  const router = useRouter();
  const check = useSearchParams().get("check") === "1";
  const [username, setUsername] = useState("");
  const [deckUrl, setDeckUrl] = useState("");
  const [decks, setDecks] = useState<MoxfieldDeckSummaryV1[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [listedFor, setListedFor] = useState<string | null>(null);
  const [busy, setBusy] = useState<"list" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const selectedCount = selected.size;
  const canImport = selectedCount > 0 && !busy;

  const sortedDecks = useMemo(
    () => [...decks].sort((a, b) => a.name.localeCompare(b.name)),
    [decks],
  );

  async function listDecks() {
    if (busy) return;
    setBusy("list");
    setError(null);
    setStatus(null);
    setDecks([]);
    setSelected(new Set());
    setListedFor(null);
    try {
      const res = await fetch(`/api/store/${encodeURIComponent(slug)}/decks/import-moxfield`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "list", username }),
      });
      const data = (await res.json().catch(() => null)) as
        | { decks?: MoxfieldDeckSummaryV1[]; username?: string; error?: string }
        | null;
      if (!res.ok || !data?.decks) {
        setError(data?.error ?? "Could not load decks from Moxfield.");
        return;
      }
      setDecks(data.decks);
      setListedFor(data.username ?? username.trim());
      if (!data.decks.length) {
        setStatus("No public Commander decks showed up for that username.");
      } else {
        setSelected(new Set(data.decks.map((d) => d.publicId)));
      }
    } catch {
      setError("We could not reach the server. Check your connection.");
    } finally {
      setBusy(null);
    }
  }

  async function importSelected(ids: string[]) {
    if (busy || !ids.length) return;
    setBusy("import");
    setError(null);
    setStatus(null);
    try {
      const res = await fetch(`/api/store/${encodeURIComponent(slug)}/decks/import-moxfield`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "import", decks: ids }),
      });
      const data = (await res.json().catch(() => null)) as
        | {
            imported?: Array<{ deckId: string; name: string }>;
            failed?: Array<{ publicId: string; error: string }>;
            truncated?: boolean;
            maxImport?: number;
            error?: string;
          }
        | null;
      if (!res.ok) {
        setError(data?.error ?? "Import failed.");
        return;
      }
      const ok = data?.imported?.length ?? 0;
      const fail = data?.failed?.length ?? 0;
      if (ok === 1 && fail === 0 && data?.imported?.[0]) {
        router.push(
          check ? "/s/" + encodeURIComponent(slug) + "/decks/check-bracket" + "?deckId=" + encodeURIComponent(data.imported[0].deckId) :
          `/s/${encodeURIComponent(slug)}/decks/${encodeURIComponent(data.imported[0].deckId)}`,
        );
        return;
      }
      if (ok > 0 && fail === 0) {
        router.push(`/s/${encodeURIComponent(slug)}/decks`);
        return;
      }
      const failNote =
        fail > 0
          ? ` ${fail} could not be imported${data?.failed?.[0]?.error ? ` (${data.failed[0].error})` : ""}.`
          : "";
      const trunc = data?.truncated
        ? ` Only the first ${data.maxImport ?? 10} were attempted.`
        : "";
      if (ok > 0) {
        setStatus(`Imported ${ok} deck${ok === 1 ? "" : "s"}.${failNote}${trunc}`);
        const done = new Set(ids);
        setDecks((current) => current.filter((d) => !done.has(d.publicId)));
        setSelected(new Set());
      } else {
        setError(failNote.trim() || "Nothing was imported.");
      }
    } catch {
      setError("We could not reach the server. Check your connection.");
    } finally {
      setBusy(null);
    }
  }

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll(on: boolean) {
    setSelected(on ? new Set(sortedDecks.map((d) => d.publicId)) : new Set());
  }

  return (
    <ProfessorMtgPageShell>
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 pt-3 pb-10 sm:px-6">
        <CustomerStoreNavV1 slug={slug} active="decks" mobileOnly />
        <CustomerDeckNavV1 slug={slug} />

        <h1 className="professor-mtg-title mt-4 text-3xl">Import from Moxfield</h1>
        <p className="professor-mtg-muted mt-2 text-sm">
          Pull your public Commander decks into My decks. Private decks stay on Moxfield — make a
          deck public there first, or paste its export when you create a deck by hand.
        </p>

        {check && <p className="mt-3 text-sm text-amber-200">Import one list to save it and check its bracket. Multiple imports open My decks.</p>}
        <div className="professor-mtg-card mt-8 px-5 py-5">
          <label className="professor-mtg-label block" htmlFor="moxfield-username">
            Moxfield username
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="moxfield-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="your-moxfield-name"
              className="professor-mtg-input min-w-0 flex-1 px-4 py-3 text-sm"
              onKeyDown={(e) => {
                if (e.key === "Enter") void listDecks();
              }}
            />
            <button
              type="button"
              disabled={busy !== null || !username.trim()}
              onClick={() => void listDecks()}
              className="professor-mtg-btn professor-mtg-btn--primary shrink-0 px-4 py-3 text-xs"
            >
              {busy === "list" ? "Looking up…" : "Find decks"}
            </button>
          </div>

          <div className="mt-6 border-t border-[var(--mtg-stone-border)] pt-5">
            <label className="professor-mtg-label block" htmlFor="moxfield-url">
              Or one deck link
            </label>
            <p className="professor-mtg-muted mt-1 text-[11px] leading-relaxed">
              Paste a public moxfield.com/decks/… link to import just that list.
            </p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="moxfield-url"
                type="url"
                value={deckUrl}
                onChange={(e) => setDeckUrl(e.target.value)}
                placeholder="https://moxfield.com/decks/…"
                className="professor-mtg-input min-w-0 flex-1 px-4 py-3 text-sm"
              />
              <button
                type="button"
                disabled={busy !== null || !deckUrl.trim()}
                onClick={() => void importSelected([deckUrl.trim()])}
                className="professor-mtg-btn shrink-0 px-4 py-3 text-xs"
              >
                {busy === "import" ? "Importing…" : check ? "Import and check bracket" : "Import link"}
              </button>
            </div>
          </div>
        </div>

        {error ? <p className="mt-4 text-sm text-[var(--bad)]">{error}</p> : null}
        {status ? <p className="mt-4 text-sm text-[var(--mtg-ink)]">{status}</p> : null}

        {listedFor && sortedDecks.length > 0 ? (
          <div className="mt-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="professor-mtg-label">
                  Public Commander decks for {listedFor}
                </h2>
                <p className="professor-mtg-muted mt-1 text-[11px]">
                  {sortedDecks.length} found · {selectedCount} selected · up to 10 per import
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="professor-mtg-link text-xs"
                  onClick={() => toggleAll(true)}
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="professor-mtg-link text-xs"
                  onClick={() => toggleAll(false)}
                >
                  Clear
                </button>
              </div>
            </div>

            <ul className="professor-mtg-card mt-4 divide-y divide-[var(--mtg-stone-border)] overflow-hidden">
              {sortedDecks.map((deck) => {
                const checked = selected.has(deck.publicId);
                return (
                  <li key={deck.publicId}>
                    <label className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-[var(--mtg-stone)]/40">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(deck.publicId)}
                        className="mt-1"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-[var(--mtg-ink)]">
                          {deck.name}
                        </span>
                        <span className="professor-mtg-muted mt-0.5 block text-[11px]">
                          {(deck.commanders.length ? deck.commanders.join(" / ") : "Commander") +
                            ` · ${deck.mainboardCount} cards`}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>

            <button
              type="button"
              disabled={!canImport}
              onClick={() => void importSelected([...selected].slice(0, 10))}
              className="professor-mtg-btn professor-mtg-btn--primary mt-5 w-full px-6 py-4 text-sm"
            >
              {busy === "import"
                ? "Importing…"
                : `Import ${Math.min(selectedCount, 10)} deck${Math.min(selectedCount, 10) === 1 ? "" : "s"}`}
            </button>
          </div>
        ) : null}

        <p className="professor-mtg-muted mt-6 text-center text-[11px]">
          Prefer DeckCheck?{" "}
          <Link
            href={`/s/${encodeURIComponent(slug)}/decks/import-deckcheck`}
            className="professor-mtg-link"
          >
            Import from DeckCheck
          </Link>
        </p>

        <p className="mt-4 text-center">
          <Link href={`/s/${encodeURIComponent(slug)}/decks`} className="professor-mtg-link text-xs">
            Back to My decks
          </Link>
        </p>
      </div>
    </ProfessorMtgPageShell>
  );
}
