"use client";

import { useMemo, useRef, useState } from "react";
import { useCustomer } from "@/context/CustomerContext";
import type { GatheringCard } from "./clerk-gathering";
import { deckBuildSignInHref } from "@/lib/store-inventory/deck-build-auth";

type MatchCard = GatheringCard & {
  addQuantity?: number;
  requestedQuantity?: number;
};

type MatchResult = {
  inStock: MatchCard[];
  outOfStock: Array<{ name: string; quantity: number }>;
  unmatched: string[];
};

export function InventoryDecklistImport({
  slug,
  onAddMany,
}: {
  slug: string;
  onAddMany: (cards: GatheringCard[]) => void;
}) {
  const { customer } = useCustomer();
  const fileRef = useRef<HTMLInputElement>(null);
  const [listExpanded, setListExpanded] = useState(false);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notifySent, setNotifySent] = useState("");

  const selectedCards = useMemo(() => {
    if (!result) return [];
    return result.inStock.filter((card) => selected.has(card.inventoryItemId));
  }, [result, selected]);

  const selectedTotal = selectedCards.reduce((sum, card) => {
    const qty = card.addQuantity ?? card.qty ?? 1;
    return sum + (card.listPrice ?? 0) * qty;
  }, 0);
  const selectedCount = selectedCards.reduce(
    (sum, card) => sum + (card.addQuantity ?? card.qty ?? 1),
    0,
  );

  async function runMatch(decklistText: string) {
    setLoading(true);
    setError(null);
    setNotifySent("");
    setResult(null);
    setSelected(new Set());
    try {
      const res = await fetch(
        `/api/store/${encodeURIComponent(slug)}/inventory/decklist-match`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decklistText }),
        },
      );
      const data = (await res.json()) as MatchResult & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Import failed");
      // Enrich with requested qty from the paste when the API only returns capped addQuantity.
      const enriched: MatchResult = {
        ...data,
        inStock: data.inStock.map((card) => ({
          ...card,
          requestedQuantity: card.addQuantity ?? card.qty ?? 1,
        })),
      };
      setResult(enriched);
      setSelected(new Set(enriched.inStock.map((c) => c.inventoryItemId)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleFile(file: File) {
    const decklistText = await file.text();
    setText(decklistText);
    await runMatch(decklistText);
  }

  function confirmAdd() {
    if (!selectedCards.length) return;
    onAddMany(
      selectedCards.map((card) => ({
        ...card,
        qty: card.addQuantity ?? card.qty ?? 1,
        colorIdentity: card.colorIdentity ?? [],
      })),
    );
    setResult(null);
    setSelected(new Set());
  }

  async function requestNotify() {
    if (!result) return;
    const names = [
      ...result.outOfStock.map((r) => r.name),
      ...result.unmatched,
    ];
    if (names.length === 0) return;
    if (!customer) {
      window.location.assign(
        deckBuildSignInHref(slug, `/s/${encodeURIComponent(slug)}/inventory`),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/store/${encodeURIComponent(slug)}/inventory/stock-notify`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ cardNames: names }),
        },
      );
      const data = (await res.json()) as { error?: string;cardCount:number;skipped:number;paused:boolean };
      if (!res.ok) throw new Error(data.error ?? "Could not save notification");
      setNotifySent([data.cardCount?data.cardCount+" added.":"No new alerts.",data.skipped?data.skipped+" turned off and skipped.":"",data.paused?"Emails are paused.":""].filter(Boolean).join(" "));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Notify request failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div id="inventory-paste-list" className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-3">
      <p className="text-[12px] text-neutral-400">
        Paste a card list, then check stock
      </p>
      <div className="mt-2 space-y-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onMouseDown={() => setListExpanded(true)}
          onFocus={() => setListExpanded(true)}
          onBlur={() => {
            if (!text.trim()) setListExpanded(false);
          }}
          rows={listExpanded ? 8 : 1}
          placeholder={
            listExpanded
              ? "2 Lightning Bolt\n1 Sol Ring\n1 Command Tower"
              : "1 Sol Ring"
          }
          className="w-full resize-y rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-xs text-white placeholder:text-neutral-600"
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loading || !text.trim()}
            onClick={() => void runMatch(text)}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-[var(--ink-900)] hover:bg-indigo-500 disabled:opacity-50"
          >
            {loading ? "Checking…" : "Check stock"}
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="rounded-lg border border-neutral-700 px-3 py-1.5 text-xs text-neutral-200 hover:border-neutral-500"
          >
            Upload file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.csv,.deck,.txt,.text/plain"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
            }}
          />
        </div>

        {error ? <p className="text-xs text-red-400">{error}</p> : null}

        {result ? (
          <div className="space-y-2 rounded-lg border border-neutral-800 bg-neutral-950/80 p-3 text-xs">
            <p className="text-emerald-400">
              {result.inStock.length} of{" "}
              {result.inStock.length +
                result.outOfStock.length +
                result.unmatched.length}{" "}
              lines in stock
              {selectedTotal > 0
                ? ` · $${selectedTotal.toFixed(2)} ready today`
                : ""}{" "}
              — review before adding
            </p>
            {result.inStock.length > 0 ? (
              <ul className="mt-1 space-y-1 text-emerald-200/90">
                {result.inStock.map((card) => {
                  const available = card.qty ?? 0;
                  const addQty = card.addQuantity ?? 1;
                  const requested = Math.max(addQty, card.requestedQuantity ?? addQty);
                  const short = requested > available || requested > addQty;
                  const checked = selected.has(card.inventoryItemId);
                  return (
                    <li key={card.inventoryItemId} className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={checked}
                        onChange={() => {
                          setSelected((current) => {
                            const next = new Set(current);
                            if (next.has(card.inventoryItemId)) next.delete(card.inventoryItemId);
                            else next.add(card.inventoryItemId);
                            return next;
                          });
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{card.name}</span>
                        <span className="block text-[11px] text-neutral-400">
                          {short
                            ? `${addQty} of ${requested} available`
                            : `${addQty} available`}
                          {card.listPrice != null
                            ? ` · $${(card.listPrice * addQty).toFixed(2)}`
                            : ""}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {selectedCount > 0 ? (
              <button
                type="button"
                onClick={confirmAdd}
                className="mt-2 w-full rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
              >
                Add {selectedCount} card{selectedCount === 1 ? "" : "s"}
                {selectedTotal > 0 ? `, $${selectedTotal.toFixed(2)}` : ""}
              </button>
            ) : null}

            {result.outOfStock.length > 0 ? (
              <div>
                <p className="font-medium text-amber-300/90">
                  {result.outOfStock.length} out of stock at this store
                </p>
                <ul className="mt-1 list-inside list-disc text-neutral-400">
                  {result.outOfStock.slice(0, 12).map((row) => (
                    <li key={`${row.name}-${row.quantity}`}>
                      {row.quantity} {row.name}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {result.unmatched.length > 0 ? (
              <div>
                <p className="font-medium text-neutral-300">
                  {result.unmatched.length} not in stock
                </p>
                <ul className="mt-1 list-inside list-disc text-neutral-500">
                  {result.unmatched.slice(0, 12).map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {(result.outOfStock.length > 0 || result.unmatched.length > 0) && !notifySent ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => void requestNotify()}
                className="text-indigo-300 underline"
              >
                Email me when they&apos;re in
              </button>
            ) : null}
            {notifySent ? (
              <p className="text-sm">{notifySent} <a className="underline" href={"/s/"+encodeURIComponent(slug)+"/collection?watchlist=1"}>Manage watchlist</a></p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
