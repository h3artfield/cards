"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { adminFetch } from "@/lib/api-client";
import type { CardLabelV1 } from "@/lib/inventory/card-label";
import { MANUAL_FINISHES, MANUAL_FINISH_LABELS, type ManualFinish } from "@/lib/inventory/manual-add";
import { catalogSearchName, rowConditionEstimate } from "@/lib/inventory/move-copies";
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

function CardPicture({ caption, src, title, detail }: { caption: string; src?: string; title: string; detail?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <figure className="w-36">
      <figcaption className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{caption}</figcaption>
      {src && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" onError={() => setBroken(true)} className="mt-1 h-48 w-36 rounded-lg object-cover ring-1 ring-slate-200" />
      ) : (
        <div className="mt-1 flex h-48 w-36 items-center justify-center rounded-lg border border-dashed border-slate-300 px-2 text-center text-xs text-slate-500">
          {src ? "No picture" : "—"}
        </div>
      )}
      <p className="mt-1 text-xs font-medium text-slate-800">{title}</p>
      {detail ? <p className="text-[11px] text-slate-500">{detail}</p> : null}
    </figure>
  );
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
  imageSrc,
  onClose,
}: {
  item: InventoryItem;
  /** The line's own picture, shown beside the card picked so the two can be compared. */
  imageSrc?: string;
  /** `changed` is true once copies were moved: the sheet should load again. */
  onClose: (changed: boolean) => void;
}) {
  const copies = inventoryEffectiveQuantity(item);
  const [count, setCount] = useState("1");
  const [query, setQuery] = useState(catalogSearchName(shelfCustomerName(item)));
  const [names, setNames] = useState<NameHit[]>([]);
  const [pickedName, setPickedName] = useState<string | null>(null);
  const [hits, setHits] = useState<PrintingHit[]>([]);
  const [selected, setSelected] = useState<PrintingHit | null>(null);
  const [condition, setCondition] = useState<ConditionEstimate>(rowConditionEstimate(item));
  const [finish, setFinish] = useState<ManualFinish>("nonfoil");
  const [price, setPrice] = useState(item.listPrice != null ? item.listPrice.toFixed(2) : "");
  const [priceNote, setPriceNote] = useState<string | null>(null);
  const [pricing, setPricing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Moved | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  /** The printing under the pointer, shown on the right until one is picked. */
  const [preview, setPreview] = useState<PrintingHit | null>(null);
  // Typing starts a new search; an answer to an older one is dropped.
  const searchSeq = useRef(0);

  const showPrintings = useCallback(async (name: string) => {
    const mine = ++searchSeq.current;
    setPickedName(name);
    setHits([]);
    setSearching(true);
    setError(null);
    try {
      const res = await adminFetch(`/api/admin/inventory/scryfall-search?name=${encodeURIComponent(name)}`);
      const data = await res.json();
      if (mine !== searchSeq.current) return;
      if (!res.ok) throw new Error(data.error ?? "Could not load the printings");
      const found = (data.printings ?? []) as PrintingHit[];
      setHits(found);
      if (data.failed) setError("The card database didn't answer. Pick the card again.");
      else if (!found.length) setError(`No printings found for ${name}.`);
    } catch (err) {
      if (mine === searchSeq.current) setError(err instanceof Error ? err.message : "Could not load the printings");
    } finally {
      if (mine === searchSeq.current) setSearching(false);
    }
  }, []);

  const runSearch = useCallback(async (typed: string) => {
    const mine = ++searchSeq.current;
    setSearching(true);
    setError(null);
    setSelected(null);
    setPreview(null);
    setHits([]);
    setPickedName(null);
    const lookUp = async (q: string) => {
      const res = await adminFetch(`/api/admin/inventory/scryfall-search?names=1&q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Card search failed");
      return { found: (data.names ?? []) as NameHit[], failed: Boolean(data.failed) };
    };
    try {
      let { found, failed } = await lookUp(typed);
      const bare = catalogSearchName(typed);
      if (!failed && !found.length && bare !== typed) ({ found, failed } = await lookUp(bare));
      if (mine !== searchSeq.current) return;
      setNames(found);
      if (failed) setError("The card database didn't answer. Keep typing or try again.");
      else if (!found.length) setError(`No card has “${typed}” in its name.`);
      else if (found.length === 1) {
        void showPrintings(found[0]!.name);
        return;
      }
    } catch (err) {
      if (mine === searchSeq.current) setError(err instanceof Error ? err.message : "Card search failed");
    }
    if (mine === searchSeq.current) setSearching(false);
  }, [showPrintings]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const timer = setTimeout(() => void runSearch(q), 300);
    return () => clearTimeout(timer);
  }, [query, runSearch]);

  function choose(hit: PrintingHit) {
    setSelected(hit);
    setFinish(finishChoices(hit)[0]!);
    setError(null);
  }

  // A different printing, finish, or condition is a different market price.
  useEffect(() => {
    if (!selected) return;
    let active = true;
    setPricing(true);
    setPriceNote(null);
    void adminFetch("/api/admin/inventory/manual-add/price", {
      method: "POST",
      body: JSON.stringify({ scryfallId: selected.scryfallId, condition, finish }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok) throw new Error(data.error ?? "Could not price this printing");
        const quote = data.quote as { shelfPrice: number; market: number; note?: string } | null;
        if (!quote) {
          setPriceNote("No market price for this printing. The price shown is the old line's.");
          return;
        }
        setPrice(quote.shelfPrice.toFixed(2));
        setPriceNote(
          quote.note
            ? `${quote.note} · market $${quote.market.toFixed(2)}`
            : `From market $${quote.market.toFixed(2)}`,
        );
      })
      .catch((err) => {
        if (!active) return;
        setPriceNote(err instanceof Error ? err.message : "Could not price this printing");
      })
      .finally(() => {
        if (active) setPricing(false);
      });
    return () => {
      active = false;
    };
  }, [selected, condition, finish]);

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

      <div className="mt-3 flex flex-wrap items-start gap-4">
        <CardPicture
          caption="On this line now"
          src={imageSrc}
          title={shelfCustomerName(item)}
          detail={[item.setName, item.cardNumber ? `#${item.cardNumber}` : null].filter(Boolean).join(" ")}
        />
        <span className="self-center text-2xl text-slate-400" aria-hidden="true">
          →
        </span>
        {(selected ?? preview) ? (
          <CardPicture
            caption={selected ? "Change to" : "Pointing at"}
            src={(selected ?? preview)!.imageNormal}
            title={(selected ?? preview)!.name}
            detail={`${(selected ?? preview)!.setName ?? (selected ?? preview)!.setCode.toUpperCase()} #${(selected ?? preview)!.collectorNumber}`}
          />
        ) : (
          <CardPicture caption="Change to" title="Pick the right card below" />
        )}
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
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (query.trim()) void runSearch(query.trim());
            }
          }}
          placeholder="Start typing the card's name"
          aria-label="Card name"
          className="min-w-[14rem] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        {searching ? (
          <span className="text-xs text-slate-500" role="status">
            Searching…
          </span>
        ) : null}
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
                  onMouseEnter={() => setPreview(hit)}
                  onFocus={() => setPreview(hit)}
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
            <div>
              <p className="font-medium text-slate-900">{selected.name}</p>
              <p className="text-xs text-slate-600">
                {selected.setName ?? selected.setCode.toUpperCase()} #{selected.collectorNumber}
              </p>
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
                {pricing
                  ? "Looking up the price…"
                  : priceNote ?? "Priced for this printing. If you already stock it, the copies join that line at its price."}
              </span>
            </label>
          </div>
          <div className="mt-3">
            <Button onClick={() => void move()} disabled={busy !== null || pricing || !count.trim()}>
              {busy === "move" ? "Moving…" : pricing ? "Pricing…" : `Move ${Number(count) || 0} ${Number(count) === 1 ? "copy" : "copies"} to this card`}
            </Button>
          </div>
        </div>
      ) : null}

      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
