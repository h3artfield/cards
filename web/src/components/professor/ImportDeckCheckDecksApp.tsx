"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { CustomerDeckNavV1 } from "./CustomerDeckNavV1";
import { ProfessorMtgPageShell } from "./ProfessorMtgPageShell";

/**
 * Import public Commander decks from DeckCheck links onto this store's My decks shelf.
 * DeckCheck's free API is per-deck; username search needs an API key we do not ship yet.
 */
export function ImportDeckCheckDecksApp({ slug }: { slug: string }) {
  const router = useRouter();
  const check = useSearchParams().get("check") === "1";
  const [deckText, setDeckText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function importLinks() {
    if (busy || !deckText.trim()) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch(`/api/store/${encodeURIComponent(slug)}/decks/import-deckcheck`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "import", text: deckText }),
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
        setDeckText("");
      } else {
        setError(failNote.trim() || "Nothing was imported.");
      }
    } catch {
      setError("We could not reach the server. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ProfessorMtgPageShell>
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 pt-3 pb-10 sm:px-6">
        <CustomerStoreNavV1 slug={slug} active="decks" mobileOnly />
        <CustomerDeckNavV1 slug={slug} />

        <h1 className="professor-mtg-title mt-4 text-3xl">Import from DeckCheck</h1>
        <p className="professor-mtg-muted mt-2 text-sm">
          Paste a public or unlisted deckcheck.co deck link into My decks. Private decks stay on
          DeckCheck — make the deck public or unlisted there first.
        </p>

        {check && <p className="mt-3 text-sm text-amber-200">Import one list to save it and check its bracket. Multiple imports open My decks.</p>}
        <div className="professor-mtg-card mt-8 px-5 py-5">
          <label className="professor-mtg-label block" htmlFor="deckcheck-url">
            DeckCheck deck link
          </label>
          <p className="professor-mtg-muted mt-1 text-[11px] leading-relaxed">
            One link, or several on separate lines. Looks like deckcheck.co/app/decklist/…
          </p>
          <textarea
            id="deckcheck-url"
            value={deckText}
            onChange={(e) => setDeckText(e.target.value)}
            rows={4}
            placeholder="https://deckcheck.co/app/decklist/…"
            className="professor-mtg-input mt-2 w-full resize-y px-4 py-3 text-sm"
          />
          <button
            type="button"
            disabled={busy || !deckText.trim()}
            onClick={() => void importLinks()}
            className="professor-mtg-btn professor-mtg-btn--primary mt-4 w-full px-6 py-4 text-sm"
          >
            {busy ? "Importing…" : check ? "Import and check bracket" : "Import from DeckCheck"}
          </button>
        </div>

        {error ? <p className="mt-4 text-sm text-[var(--bad)]">{error}</p> : null}
        {status ? <p className="mt-4 text-sm text-[var(--mtg-ink)]">{status}</p> : null}

        <p className="professor-mtg-muted mt-6 text-center text-[11px]">
          Prefer Moxfield?{" "}
          <Link
            href={`/s/${encodeURIComponent(slug)}/decks/import-moxfield`}
            className="professor-mtg-link"
          >
            Import from Moxfield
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
