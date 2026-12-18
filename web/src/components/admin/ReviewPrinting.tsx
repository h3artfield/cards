"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { adminFetch } from "@/lib/api-client";
import { PRICE_NEWS_PATH, type PriceNewsReview, type Printing } from "@/lib/pricing/news-review";

type Saved = (printing: Printing) => void;

function PriceForm({ row, storeId, signalId, onSaved }: { row: Printing; storeId: string; signalId: string; onSaved: Saved }) {
  const [price, setPrice] = useState(row.listPrice?.toFixed(2) ?? "");
  const [locked, setLocked] = useState(row.locked);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const changed = Number(price) !== row.listPrice || locked !== row.locked;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || saved || !changed || !(Number(price) > 0)) return;
    setError("");
    setBusy(true);
    try {
      const res = await adminFetch("/api/admin/pricing/news-review", {
        method: "PATCH",
        body: JSON.stringify({ expected: row, storeId, signalId, listPrice: Number(price), priceLocked: locked, confirm: true }),
      });
      const result = await res.json();
      if (!res.ok || !result.saved) throw new Error(result.error || "Could not confirm the change. Reload to check the price.");
      onSaved({ ...row, listPrice: Number(price), locked });
      setSaved(result.syncWarning ? "Saved locally. Check Shopify before relying on its listing price." : "Shelf price and lock saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm the change. Reload to check the price.");
    } finally {
      setBusy(false);
    }
  }

  if (saved) return <p className="mt-4 font-medium text-indigo-300" role="status">{saved}</p>;
  return (
    <form onSubmit={save} className="mt-5 space-y-3 border-t border-slate-200 pt-4 text-sm">
      <label className="block font-semibold text-slate-900">
        Shelf price in USD
        <input type="number" min="0.01" step="0.01" required inputMode="decimal"
          value={price} disabled={busy} onChange={(e) => setPrice(e.target.value)}
          className="mt-1 block w-40 rounded-lg border px-3 py-2" />
      </label>
      <label className="flex items-center gap-2 text-slate-800">
        <input type="checkbox" checked={locked} disabled={busy} onChange={(e) => setLocked(e.target.checked)} />
        Lock this shelf price against nightly updates
      </label>
      <p className="text-slate-600">Saving a changed price may update a linked Shopify listing.</p>
      {error && <p className="text-rose-300" role="alert">{error}</p>}
      <button type="submit" disabled={!changed || busy || !(Number(price) > 0)}
        className="rounded-lg bg-indigo-400 px-4 py-2 font-semibold text-slate-50 disabled:opacity-50">
        {busy ? "Saving…" : "Save price and lock setting"}
      </button>
    </form>
  );
}

export function ReviewPrinting({ data, itemId, canSave, onSaved }: { data: PriceNewsReview; itemId: string; canSave: boolean; onSaved: Saved }) {
  const matches = data.entries.filter((entry) => entry.rows.some((row) => row.itemId === itemId));
  const row = matches[0]?.rows.find((entry) => entry.itemId === itemId);
  return (
    <section className="mt-3 max-w-2xl rounded-lg border border-slate-200 p-4">
      <Link href={PRICE_NEWS_PATH} className="text-sm text-indigo-300 underline">← All announcements</Link>
      {!row ? <p className="mt-3 text-slate-700">This printing is no longer available for review in this store.</p> : (
        <>
          <h4 className="mt-3 text-lg font-bold text-slate-900">{row.displayName}</h4>
          <p className="text-sm text-slate-700">{[row.set, row.number && "#" + row.number, row.condition, row.finish, row.location, row.quantity + " available"].filter(Boolean).join(" · ")}</p>
          <p className="mt-2 text-sm text-slate-800">
            Shelf {row.listPrice === null ? "unset" : "$" + row.listPrice.toFixed(2)}{row.locked && " (locked)"}
            {" · Market "}{row.marketPrice === null ? "unknown" : "$" + row.marketPrice.toFixed(2)}
            {row.marketPriceAt && " as of " + row.marketPriceAt.slice(0, 10)}
          </p>
          {matches.map(({ signal }) => (
            <a key={signal.id} className="mt-2 block text-sm text-indigo-300 underline" href={signal.sourceUrl} target="_blank" rel="noopener noreferrer">{signal.fact} ↗</a>
          ))}
          {canSave ? <PriceForm row={row} storeId={data.storeId} signalId={matches[0].signal.id} onSaved={onSaved} />
            : <p className="mt-4 text-sm text-slate-700">An owner can sign in to change this price.</p>}
        </>
      )}
    </section>
  );
}
