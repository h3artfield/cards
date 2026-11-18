"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/Button";
import { adminFetch } from "@/lib/api-client";
import type { CardLabelV1 } from "@/lib/inventory/card-label";
import { MANUAL_FINISHES, MANUAL_FINISH_LABELS, type ManualFinish } from "@/lib/inventory/manual-add";
import { rowConditionEstimate } from "@/lib/inventory/move-copies";
import { SHELF_CONDITIONS, shelfConditionLabel, shelfCustomerName } from "@/lib/inventory/shelf-row-edit";
import { inventoryEffectiveQuantity } from "@/lib/inventory/status";
import type { ConditionEstimate, InventoryItem } from "@/lib/types";

type NameHit = { name: string; typeLine?: string };
type PrintingHit = {
  scryfallId: string;
  name: string;
  setName?: string;
  setCode: string;
  collectorNumber: string;
  rarity?: string;
  imageNormal?: string;
  finishes?: ManualFinish[];
  releasedAt?: string;
};
type Moved = { target: InventoryItem; moved: number; merged: boolean; targetListed: boolean; warning?: string };

function finishChoices(hit: PrintingHit | null): ManualFinish[] {
  const offered = MANUAL_FINISHES.filter((finish) => hit?.finishes?.includes(finish));
  return offered.length ? offered : [...MANUAL_FINISHES];
}

function lineText(item: InventoryItem): string {
  const where = [item.setName, item.cardNumber ? `#${item.cardNumber}` : null].filter(Boolean).join(" ");
  return [shelfCustomerName(item), where, shelfConditionLabel(item)].filter(Boolean).join(" · ");
}

/**
 * Copies on a line that are really a different card: pick how many, pick the
 * right printing, and they move to that card's line. Their stickers were
 * printed for the old card, so the panel ends on printing new ones.
 */
export function FixCopiesPanel({
  item,
  onClose,
}: {
  item: InventoryItem;
  /** `changed` is true once copies were moved: the sheet should load again. */
  onClose: (changed: boolean) => void;
}) {
  const copies = inventoryEffectiveQuantity(item);
  const [count, setCount] = useState("1");
  const [query, setQuery] = useState(shelfCustomerName(item));
  const [names, setNames] = useState<NameHit[]>([]);
  const [pickedName, setPickedName] = useState<string | null>(null);
  const [hits, setHits] = useState<PrintingHit[]>([]);
  const [selected, setSelected] = useState<PrintingHit | null>(null);
  const [condition, setCondition] = useState<ConditionEstimate>(rowConditionEstimate(item));
  const [finish, setFinish] = useState<ManualFinish>("nonfoil");
  const [price, setPrice] = useState(item.listPrice != null ? item.listPrice.toFixed(2) : "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Moved | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  async function runSearch() {
    const q = query.trim();
    if (!q) return;
    setBusy("search");
    setError(null);
    setSelected(null);
    setHits([]);
    setPickedName(null);
    try {
      const res = await adminFetch(`/api/admin/inventory/scryfall-search?names=1&q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Card search failed");
      const found = (data.names ?? []) as NameHit[];
      setNames(found);
      if (data.failed) setError("The card database didn't answer. Try the search again.");
      else if (!found.length) setError(`No card has “${q}” in its name.`);
      else if (found.length === 1) await showPrintings(found[0]!.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Card search failed");
    } finally {
      setBusy(null);
    }
  }

  async function showPrintings(name: string) {
    setPickedName(name);
    setHits([]);
    setBusy("search");
    setError(null);
    try {
      const res = await adminFetch(`/api/admin/inventory/scryfall-search?name=${encodeURIComponent(name)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load the printings");
      const found = (data.printings ?? []) as PrintingHit[];
      setHits(found);
      if (data.failed) setError("The card database didn't answer. Pick the card again.");
      else if (!found.length) setError(`No printings found for ${name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the printings");
    } finally {
      setBusy(null);
    }
  }

  function choose(hit: PrintingHit) {
    setSelected(hit);
    setFinish(finishChoices(hit)[0]!);
    setError(null);
  }

  async function move() {
    if (!selected) return;
    setBusy("move");
    setError(null);
    try {
      const res = await adminFetch(`/api/admin/inventory/${encodeURIComponent(item.id)}/move-copies`, {
        method: "POST",
        body: JSON.stringify({
          quantity: Number(count),
          scryfallId: selected.scryfallId,
          finish,
          condition,
          price: price.trim() ? Number(price) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not move the copies");
      setDone(data as Moved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not move the copies");
    } finally {
      setBusy(null);
    }
  }

  async function printStickers(moved: Moved) {
    setBusy("print");
    setNote(null);
    try {
      const res = await adminFetch("/api/admin/inventory/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [moved.target.id] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load the label");
      const labels = ((data.labels ?? []) as CardLabelV1[])
        .filter((label) => label.inventoryItemId === moved.target.id)
        .map((label) => ({ ...label, copies: moved.moved }));
      if (!labels.length) throw new Error("No label could be made for that card.");
      const { buildCardLabelPdfV1 } = await import("@/lib/inventory/card-label-pdf");
      const blob = await buildCardLabelPdfV1(labels, { perCopy: true });
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
      setNote(
        `${moved.moved} ${moved.moved === 1 ? "sticker" : "stickers"} ready. Print at 100% (actual size), and put ${moved.moved === 1 ? "it" : "them"} over the old ${moved.moved === 1 ? "sticker" : "stickers"}.`,
      );
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not make the sticker");
    } finally {
      setBusy(null);
    }
  }

  async function listOnShopify(moved: Moved) {
    setBusy("shopify");
    setNote(null);
    try {
      const res = await adminFetch("/api/admin/shopify/export-inventory", {
        method: "POST",
        body: JSON.stringify({ inventoryItemIds: [moved.target.id] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not list it on Shopify");
      const result = (data.results ?? [])[0] as { ok?: boolean; error?: string; skippedReason?: string } | undefined;
      if (!result?.ok) throw new Error(result?.error ?? (result?.skippedReason ? `Not listed: ${result.skippedReason.replace(/_/g, " ")}` : "Not listed"));
      setDone({ ...moved, targetListed: true });
      setNote("Listed on Shopify.");
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not list it on Shopify");
    } finally {
      setBusy(null);
    }
  }

  if (done) {
    const target = done.target;
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-slate-800">
        <p>
          Moved {done.moved} {done.moved === 1 ? "copy" : "copies"} to {lineText(target)}
          {done.merged ? `, which now has ${inventoryEffectiveQuantity(target)}` : ", a new line"}. This line has{" "}
          {copies - done.moved} left.
        </p>
        <p className="mt-1 text-xs text-slate-600">
          The moved {done.moved === 1 ? "copy still has" : "copies still have"} the old card&apos;s sticker. Print a new one so
          scanning it shows the right card.
        </p>
        {done.warning ? <p className="mt-1 text-xs text-amber-700">{done.warning}</p> : null}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button onClick={() => void printStickers(done)} disabled={busy !== null}>
            {busy === "print" ? "Making…" : `Print ${done.moved === 1 ? "sticker" : `${done.moved} stickers`}`}
          </Button>
          {!done.targetListed ? (
            <Button variant="secondary" onClick={() => void listOnShopify(done)} disabled={busy !== null}>
              {busy === "shopify" ? "Listing…" : "List on Shopify"}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={() => onClose(true)} disabled={busy !== null}>
            Done
          </Button>
        </div>
        {!done.targetListed && done.merged === false ? (
          <p className="mt-1 text-xs text-slate-600">This card isn&apos;t on Shopify yet, so the moved copies can only sell in store until it&apos;s listed.</p>
        ) : null}
        {note ? (
          <p className="mt-2 text-xs text-slate-700" role="status">
            {note}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-slate-900">Fix mis-entered copies</p>
          <p className="text-xs text-slate-600">
            {lineText(item)} · {copies} {copies === 1 ? "copy" : "copies"}
          </p>
        </div>
        <button type="button" onClick={() => onClose(false)} className="text-xs font-medium text-slate-600 underline">
          Cancel
        </button>
      </div>

      <label className="mt-3 block text-xs font-medium text-slate-700">
        How many of these are really a different card?
        <input
          type="number"
          min={1}
          max={copies}
          step={1}
          value={count}
          onChange={(e) => setCount(e.target.value)}
          className="mt-1 block w-24 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
        />
      </label>

      <p className="mt-3 text-xs font-medium text-slate-700">Which card are they?</p>
      <div className="mt-1 flex flex-wrap gap-2">
        <input
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void runSearch();
            }
          }}
          placeholder="Card name"
          aria-label="Card name"
          className="min-w-[14rem] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        <Button variant="secondary" onClick={runSearch} disabled={busy !== null}>
          {busy === "search" ? "Searching…" : "Search"}
        </Button>
      </div>

      {names.length > 1 && !pickedName && !selected ? (
        <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto" aria-label="Cards found">
          {names.map((hit) => (
            <li key={hit.name}>
              <button
                type="button"
                onClick={() => void showPrintings(hit.name)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-1.5 text-left hover:bg-slate-50"
              >
                <span className="font-medium text-slate-900">{hit.name}</span>
                {hit.typeLine ? <span className="text-xs text-slate-600">{hit.typeLine}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {pickedName && !selected && hits.length ? (
        <>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-xs text-slate-600">{pickedName}: pick the printing in your hand.</p>
            {names.length > 1 ? (
              <button
                type="button"
                onClick={() => {
                  setPickedName(null);
                  setHits([]);
                }}
                className="text-xs font-medium text-slate-600 underline"
              >
                Back to the list
              </button>
            ) : null}
          </div>
          <ul className="mt-1 max-h-72 space-y-1 overflow-y-auto" aria-label="Printings">
            {hits.map((hit) => (
              <li key={hit.scryfallId}>
                <button
                  type="button"
                  onClick={() => choose(hit)}
                  className="flex w-full items-center gap-3 rounded-lg border border-slate-200 p-1.5 text-left hover:bg-slate-50"
                >
                  {hit.imageNormal ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={hit.imageNormal} alt="" className="h-12 w-9 rounded object-cover" />
                  ) : null}
                  <span>
                    <span className="font-medium text-slate-900">{hit.name}</span>
                    <span className="block text-xs text-slate-600">
                      {hit.setName ?? hit.setCode.toUpperCase()} #{hit.collectorNumber}
                      {hit.rarity ? ` · ${hit.rarity}` : ""}
                      {hit.releasedAt ? ` · ${hit.releasedAt.slice(0, 4)}` : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {selected ? (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              {selected.imageNormal ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={selected.imageNormal} alt="" className="h-16 w-12 rounded object-cover" />
              ) : null}
              <div>
                <p className="font-medium text-slate-900">{selected.name}</p>
                <p className="text-xs text-slate-600">
                  {selected.setName ?? selected.setCode.toUpperCase()} #{selected.collectorNumber}
                </p>
              </div>
            </div>
            <button type="button" onClick={() => setSelected(null)} className="text-xs font-medium text-slate-600 underline">
              Change card
            </button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-slate-700">
              Condition
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value as ConditionEstimate)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              >
                {SHELF_CONDITIONS.map((row) => (
                  <option key={row.condition} value={row.condition}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-700">
              Finish
              <select
                value={finish}
                onChange={(e) => setFinish(e.target.value as ManualFinish)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              >
                {finishChoices(selected).map((f) => (
                  <option key={f} value={f}>
                    {MANUAL_FINISH_LABELS[f]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-700">
              Price each
              <input
                type="number"
                min={0}
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              />
              <span className="mt-0.5 block font-normal text-slate-500">
                Used if you don&apos;t stock this card yet. If you do, the copies join it at its price.
              </span>
            </label>
          </div>
          <div className="mt-3">
            <Button onClick={() => void move()} disabled={busy !== null || !count.trim()}>
              {busy === "move" ? "Moving…" : `Move ${Number(count) || 0} ${Number(count) === 1 ? "copy" : "copies"} to this card`}
            </Button>
          </div>
        </div>
      ) : null}

      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
