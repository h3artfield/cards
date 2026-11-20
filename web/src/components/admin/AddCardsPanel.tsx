"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { LiveCardScanner, type LiveScanMatchPayload } from "@/components/LiveCardScanner";
import { adminFetch } from "@/lib/api-client";
import type { CardLabelV1 } from "@/lib/inventory/card-label";
import { MANUAL_FINISHES, MANUAL_FINISH_LABELS, type ManualFinish } from "@/lib/inventory/manual-add";
import type { ConditionEstimate } from "@/lib/types";

type PrintingHit = {
  scryfallId: string;
  name: string;
  setName?: string;
  setCode: string;
  collectorNumber: string;
  rarity?: string;
  imageNormal?: string;
  typeLine?: string;
  /** The finishes this printing comes in. Missing (a camera scan) means any. */
  finishes?: ManualFinish[];
  releasedAt?: string;
};

/** One card name from the search: step one of finding a card. */
type NameHit = { name: string; typeLine?: string; imageNormal?: string; otherName?: string; viaOtherName?: boolean };

type AddedRow = {
  /** One line per add, so adding the same card twice gives two lines. */
  key: string;
  /** The inventory row the copies went to. */
  id: string;
  label: string;
  quantity: number;
  warning?: string;
  /** Said when the copies joined a listing that was already there. */
  notice?: string;
};

/** The finishes to offer for a printing, and which one to start on. */
function finishChoices(hit: PrintingHit | null): ManualFinish[] {
  const offered = MANUAL_FINISHES.filter((finish) => hit?.finishes?.includes(finish));
  return offered.length ? offered : [...MANUAL_FINISHES];
}

const CONDITIONS: { value: ConditionEstimate; label: string }[] = [
  { value: "NM", label: "Near Mint" },
  { value: "LP", label: "Lightly Played" },
  { value: "MP", label: "Moderately Played" },
  { value: "HP", label: "Heavily Played" },
  { value: "DMG", label: "Damaged" },
];

function printingLabel(hit: PrintingHit): string {
  const set = hit.setName ?? hit.setCode.toUpperCase();
  return `${hit.name} — ${set} #${hit.collectorNumber}`;
}

/**
 * Clerk entry for stock that never came from a CSV: packs we opened, or a trade
 * taken at the counter. Picking the printing links the row to the catalog so it
 * shows up in the deck builder, and the row is immediately ready for Shopify.
 */
export function AddCardsPanel({
  onAdded,
  startOpen = false,
}: {
  onAdded: () => void;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  useEffect(() => {
    if (startOpen) setOpen(true);
  }, [startOpen]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PrintingHit[]>([]);
  // Step one: every card with the typed words in its name. Step two: the chosen card's printings.
  const [names, setNames] = useState<NameHit[]>([]);
  const [listNote, setListNote] = useState<string | null>(null);
  const [pickedName, setPickedName] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<PrintingHit | null>(null);

  const [condition, setCondition] = useState<ConditionEstimate>("NM");
  const [finish, setFinish] = useState<ManualFinish>("nonfoil");
  const finishes = finishChoices(selected);
  /** Picks the card and puts the finish on one this printing comes in (non-foil when it does). */
  function choose(hit: PrintingHit) {
    setSelected(hit);
    setFinish(finishChoices(hit)[0]!);
  }
  const [quantity, setQuantity] = useState("1");
  const [price, setPrice] = useState("");
  const [priceNote, setPriceNote] = useState<string | null>(null);
  const [pricing, setPricing] = useState(false);
  const [unitCost, setUnitCost] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<AddedRow[]>([]);
  const [printing, setPrinting] = useState<string | null>(null);
  const [printNote, setPrintNote] = useState<string | null>(null);
  const addCount = useRef(0);

  /**
   * QR stickers for cards added in this sitting: one per copy added, not one
   * per copy on the shelf (a card that joined an existing listing gets
   * stickers only for the new copies).
   */
  async function printLabels(rows: AddedRow[], which: string) {
    if (!rows.length) return;
    setPrinting(which);
    setPrintNote(null);
    try {
      const copies = new Map<string, number>();
      for (const row of rows) copies.set(row.id, (copies.get(row.id) ?? 0) + row.quantity);
      const res = await adminFetch("/api/admin/inventory/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...copies.keys()] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load labels");
      const labels = ((data.labels ?? []) as CardLabelV1[])
        .filter((label) => copies.has(label.inventoryItemId))
        .map((label) => ({ ...label, copies: copies.get(label.inventoryItemId)! }));
      if (!labels.length) {
        setPrintNote("No label could be made. The card may have sold or been removed since it was added.");
        return;
      }
      const { buildCardLabelPdfV1 } = await import("@/lib/inventory/card-label-pdf");
      const blob = await buildCardLabelPdfV1(labels, { perCopy: true });
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
      const stickers = labels.reduce((n, label) => n + label.copies, 0);
      const missing = copies.size - labels.length;
      setPrintNote(
        `${stickers} ${stickers === 1 ? "sticker" : "stickers"} ready. Print at 100% (actual size) to the LabelWriter.` +
          (missing ? ` ${missing} ${missing === 1 ? "card" : "cards"} had no label (sold or removed).` : ""),
      );
    } catch (err) {
      setPrintNote(err instanceof Error ? err.message : "Could not make the labels");
    } finally {
      setPrinting(null);
    }
  }

  const searchRef = useRef<HTMLInputElement>(null);

  async function runSearch() {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setError(null);
    setListNote(null);
    setSelected(null);
    setHits([]);
    setPickedName(null);
    try {
      const res = await adminFetch(
        `/api/admin/inventory/scryfall-search?names=1&q=${encodeURIComponent(q)}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Card search failed");
      const found = (data.names ?? []) as NameHit[];
      setNames(found);
      if (data.failed) setError("The card database didn't answer. Try the search again.");
      else if (!found.length) setError(q.length < 2 ? "Type at least two letters." : `No card has “${q}” in its name.`);
      else if (found.length === 1) void showPrintings(found[0]!.name);
      else {
        const total = Number(data.total) || found.length;
        setListNote(
          data.truncated
            ? `Showing ${found.length.toLocaleString()} of ${total.toLocaleString()} cards with “${q}” in the name. Type more of the name to narrow it.`
            : `${found.length.toLocaleString()} cards with “${q}” in the name.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Card search failed");
    } finally {
      setSearching(false);
    }
  }

  /** Step two: every printing of the card that was picked, newest first. */
  async function showPrintings(name: string) {
    setPickedName(name);
    setHits([]);
    setSearching(true);
    setError(null);
    try {
      const res = await adminFetch(
        `/api/admin/inventory/scryfall-search?name=${encodeURIComponent(name)}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load the printings");
      const found = (data.printings ?? []) as PrintingHit[];
      setHits(found);
      if (data.failed) setError("The card database didn't answer. Pick the card again.");
      else if (!found.length) setError(`No printings found for ${name}.`);
      else if (data.truncated) setError(`Showing the newest ${found.length.toLocaleString()} of ${Number(data.total).toLocaleString()} printings.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the printings");
    } finally {
      setSearching(false);
    }
  }

  function reset() {
    setSelected(null);
    setHits([]);
    setNames([]);
    setListNote(null);
    setPickedName(null);
    setQuery("");
    setQuantity("1");
    setPrice("");
    setPriceNote(null);
    setUnitCost("");
    searchRef.current?.focus();
  }

  /** Fill Price each from JustTCG → shelf rules whenever the printing, condition or finish changes. */
  useEffect(() => {
    if (!selected) {
      setPrice("");
      setPriceNote(null);
      return;
    }
    let active = true;
    setPricing(true);
    setPriceNote(null);
    void adminFetch("/api/admin/inventory/manual-add/price", {
      method: "POST",
      body: JSON.stringify({
        scryfallId: selected.scryfallId,
        condition,
        finish,
      }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok) throw new Error(data.error ?? "Could not price this card");
        const quote = data.quote as
          | { shelfPrice: number; market: number; note?: string }
          | null
          | undefined;
        if (!quote) {
          setPrice("");
          setPriceNote(
            data.reason === "no_tcgplayer_id"
              ? "No TCGplayer id — enter a price by hand."
              : "No market price found — enter a price by hand.",
          );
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
        setPrice("");
        setPriceNote(err instanceof Error ? err.message : "Could not price this card");
      })
      .finally(() => {
        if (active) setPricing(false);
      });
    return () => {
      active = false;
    };
  }, [selected, condition, finish]);

  async function submit() {
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      const typed = price.trim() ? Number(price) : 0;
      const res = await adminFetch("/api/admin/inventory/manual-add", {
        method: "POST",
        body: JSON.stringify({
          displayName: selected.name,
          setName: selected.setName ?? selected.setCode.toUpperCase(),
          cardNumber: selected.collectorNumber,
          category: "magic",
          condition,
          finish,
          quantity: Number(quantity),
          // Omit / zero lets the server price from JustTCG when the field is empty.
          ...(typed > 0 ? { price: typed } : {}),
          unitCost: unitCost.trim() ? Number(unitCost) : undefined,
          scryfallId: selected.scryfallId,
          imageUrl: selected.imageNormal,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not add the cards");

      setAdded((prev) => [
        {
          key: `add-${(addCount.current += 1)}`,
          id: data.item?.id ?? selected.scryfallId,
          label: `${printingLabel(selected)}${finish === "nonfoil" ? "" : ` (${MANUAL_FINISH_LABELS[finish]})`}`,
          quantity: Number(quantity),
          warning: data.catalogWarning,
          notice: data.notice,
        },
        ...prev.slice(0, 9),
      ]);
      reset();
      onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the cards");
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Add cards</h3>
            <p className="text-xs text-slate-600">
              Enter singles from packs you opened or a counter trade.
            </p>
          </div>
          <Button onClick={() => setOpen(true)}>Add cards</Button>
        </div>
      </div>
    );
  }

  function handleCameraScan(payload: LiveScanMatchPayload) {
    if (!payload.card) return;
    choose({
      scryfallId: payload.card.catalogId,
      name: payload.card.name,
      setName: payload.card.setName,
      setCode: payload.card.setCode ?? "",
      collectorNumber: payload.card.cardNumber ?? "",
      imageNormal: payload.card.imageUrl ?? payload.frontImageUrl,
    });
    setScannerOpen(false);
    setError(null);
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Add cards</h3>
          <p className="text-xs text-slate-600">
            Scan with the live camera or search by name. Price is filled from
            our market feed (same shelf rules as import); you can still edit it.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => setScannerOpen((v) => !v)}
          >
            {scannerOpen ? "Hide Scanner" : "📷 Live Scan"}
          </Button>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Done
          </Button>
        </div>
      </div>

      {scannerOpen && (
        <div className="mt-3 h-96 overflow-hidden rounded-xl border border-slate-300">
          <LiveCardScanner
            onCardDetected={handleCameraScan}
            autoAdd
          />
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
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
          placeholder="Card name, e.g. Lightning Bolt"
          className="min-w-[16rem] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          aria-label="Card name"
        />
        <Button variant="secondary" onClick={runSearch} disabled={searching}>
          {searching ? "Searching…" : "Search"}
        </Button>
      </div>

      {names.length > 1 && !pickedName && !selected ? (
        <div className="mt-3">
          {listNote ? (
            <p className="text-xs text-slate-600" role="status">
              {listNote}
            </p>
          ) : null}
          <ul className="mt-1 max-h-96 space-y-1 overflow-y-auto" aria-label="Cards found">
            {names.map((hit) => (
              <li key={hit.name}>
                <button
                  type="button"
                  onClick={() => void showPrintings(hit.name)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left hover:bg-slate-50"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-slate-900">{hit.name}</span>
                    {hit.viaOtherName ? (
                      <span className="block text-xs text-slate-600">
                        {hit.otherName ? `Also printed as ${hit.otherName}` : "Found under another name it was printed with"}
                      </span>
                    ) : null}
                  </span>
                  {hit.typeLine ? (
                    <span className="shrink-0 text-xs text-slate-600">{hit.typeLine}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {pickedName && !selected ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-600" role="status">
            {hits.length
              ? `${pickedName}: ${hits.length.toLocaleString()} ${hits.length === 1 ? "printing" : "printings"}, newest first. Pick the one in your hand.`
              : searching
                ? `Loading printings of ${pickedName}…`
                : pickedName}
          </p>
          {names.length > 1 ? (
            <button
              type="button"
              onClick={() => {
                setPickedName(null);
                setHits([]);
                setError(null);
              }}
              className="text-xs font-medium text-slate-600 underline"
            >
              Back to the list
            </button>
          ) : null}
        </div>
      ) : null}

      {hits.length && !selected ? (
        <ul className="mt-2 max-h-96 space-y-1 overflow-y-auto" aria-label="Printings">
          {hits.map((hit) => (
            <li key={hit.scryfallId}>
              <button
                type="button"
                onClick={() => {
                  choose(hit);
                  setError(null);
                }}
                className="flex w-full items-center gap-3 rounded-lg border border-slate-200 p-2 text-left hover:bg-slate-50"
              >
                {hit.imageNormal ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={hit.imageNormal}
                    alt=""
                    className="h-14 w-10 rounded object-cover"
                  />
                ) : null}
                <span className="text-sm">
                  <span className="font-medium text-slate-900">{hit.name}</span>
                  <span className="block text-xs text-slate-600">
                    {hit.setName ?? hit.setCode.toUpperCase()} #
                    {hit.collectorNumber}
                    {hit.rarity ? ` · ${hit.rarity}` : ""}
                    {hit.releasedAt ? ` · ${hit.releasedAt.slice(0, 4)}` : ""}
                    {hit.finishes?.length ? ` · ${hit.finishes.map((f) => MANUAL_FINISH_LABELS[f].toLowerCase()).join(", ")}` : ""}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {selected ? (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              {selected.imageNormal ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selected.imageNormal}
                  alt=""
                  className="h-20 w-14 rounded object-cover"
                />
              ) : null}
              <div>
                <p className="text-sm font-medium text-slate-900">
                  {selected.name}
                </p>
                <p className="text-xs text-slate-600">
                  {selected.setName ?? selected.setCode.toUpperCase()} #
                  {selected.collectorNumber}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => (hits.length ? setSelected(null) : reset())}
              className="text-xs font-medium text-slate-600 underline"
            >
              Change card
            </button>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-5">
            <label className="text-xs font-medium text-slate-700">
              Condition
              <select
                value={condition}
                onChange={(e) =>
                  setCondition(e.target.value as ConditionEstimate)
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              >
                {CONDITIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-medium text-slate-700">
              Finish
              <select
                value={finish}
                onChange={(e) => setFinish(e.target.value as ManualFinish)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              >
                {finishes.map((f) => (
                  <option key={f} value={f}>
                    {MANUAL_FINISH_LABELS[f]}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-medium text-slate-700">
              Quantity
              <input
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              />
            </label>

            <label className="text-xs font-medium text-slate-700">
              Price each
              <input
                type="number"
                min={0}
                step="0.01"
                value={price}
                onChange={(e) => {
                  setPrice(e.target.value);
                  setPriceNote("Edited by hand");
                }}
                placeholder={pricing ? "Looking up…" : "0.00"}
                disabled={pricing}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm disabled:bg-slate-50"
              />
              {priceNote ? (
                <span className="mt-0.5 block text-[11px] font-normal text-slate-500">{priceNote}</span>
              ) : (
                <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                  Filled from our market price (same shelf rules as import).
                </span>
              )}
            </label>

            <label className="text-xs font-medium text-slate-700">
              Cost each
              <input
                type="number"
                min={0}
                step="0.01"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                placeholder="optional"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              />
            </label>
          </div>

          <div className="mt-3">
            <Button onClick={submit} disabled={saving || pricing || !price.trim()}>
              {saving ? "Adding…" : pricing ? "Pricing…" : "Add to inventory"}
            </Button>
          </div>
        </div>
      ) : null}

      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}

      {added.length ? (
        <div className="mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-700">
              Added this session
            </h4>
            {added.length > 1 ? (
              <Button
                variant="secondary"
                disabled={printing !== null}
                onClick={() => void printLabels(added, "all")}
              >
                {printing === "all" ? "Making…" : "Print all QR"}
              </Button>
            ) : null}
          </div>
          <ul className="mt-1 space-y-1">
            {added.map((row) => (
              <li key={row.key} className="flex items-center justify-between gap-2 text-xs text-slate-700">
                <span className="min-w-0 flex-1">
                  {row.quantity}× {row.label}
                  {row.notice ? (
                    <span className="block text-slate-600">{row.notice}</span>
                  ) : null}
                  {row.warning ? (
                    <span className="text-amber-700"> — {row.warning}</span>
                  ) : null}
                </span>
                <Button
                  variant="secondary"
                  disabled={printing !== null}
                  onClick={() => void printLabels([row], row.key)}
                  aria-label={`Print QR for ${row.label}`}
                >
                  {printing === row.key ? "Making…" : "Print QR"}
                </Button>
              </li>
            ))}
          </ul>
          {printNote ? (
            <p className="mt-2 text-xs text-slate-600" role="status">
              {printNote}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
