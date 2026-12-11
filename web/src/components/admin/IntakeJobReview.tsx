"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { Button } from "@/components/Button";
import { CardThumb, useCardPreview } from "@/components/admin/CardPreview";
import { adminFetch } from "@/lib/api-client";
import { useAdmin } from "@/context/AdminContext";
import {
  addIntakeJobToInventory,
  intakeWhen,
  intakeWhere,
  printIntakeLabels,
  type IntakeJobView,
} from "@/lib/inventory/intake-client";

type IntakeRowView = {
  id: string;
  productLine: string;
  productName: string;
  condition: string;
  number: string;
  setName: string;
  rarity: string;
  inStore: number;
  online: number;
  storePrice: number | null;
  priceLocked: boolean;
  location: string;
  tcgplayerId: string;
};

type PrintingHit = {
  name: string;
  setName?: string;
  collectorNumber: string;
  rarity?: string;
  tcgplayerId?: string;
  tcgplayerEtchedId?: string;
};

function Field({
  value,
  disabled,
  onCommit,
  className,
}: {
  value: string;
  disabled?: boolean;
  onCommit: (value: string) => void;
  className?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      value={text}
      disabled={disabled}
      className={className ?? "w-full rounded border px-2 py-1 text-sm"}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => {
        if (text !== value) onCommit(text);
      }}
    />
  );
}

export function IntakeJobReview({ jobId }: { jobId: string }) {
  const { loading, activeStore } = useAdmin();
  const [job, setJob] = useState<IntakeJobView | null>(null);
  const [rows, setRows] = useState<IntakeRowView[]>([]);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(80);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [printingFor, setPrintingFor] = useState<string | null>(null);
  const [printingQuery, setPrintingQuery] = useState("");
  const [names, setNames] = useState<string[]>([]);
  const [printings, setPrintings] = useState<PrintingHit[]>([]);
  const [images, setImages] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const imagesRef = useRef(images);
  imagesRef.current = images;
  const listRef = useRef<HTMLDivElement>(null);
  const pictureFor = useMemo(() => {
    const sources: Record<string, string> = {};
    for (const row of rows) {
      const src = row.tcgplayerId ? images[row.tcgplayerId] : undefined;
      if (src) sources[row.id] = src;
    }
    return sources;
  }, [rows, images]);
  const cards = useCardPreview(activeStore?.storeSlug, pictureFor);

  async function load() {
    const res = await adminFetch(`/api/admin/inventory/intake/${jobId}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Could not open this batch");
    setJob(data.job);
    setRows(data.rows ?? []);
  }

  useEffect(() => {
    if (loading || !activeStore) return;
    void load().catch((err) => setError(err instanceof Error ? err.message : "Could not open this batch"));
  }, [loading, activeStore, jobId]);

  useEffect(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? rows.filter((row) =>
          [row.productName, row.setName, row.number, row.location, row.condition].join(" ").toLowerCase().includes(needle),
        )
      : rows;
    const ids = [
      ...new Set(
        filtered
          .slice(0, shown)
          .map((row) => row.tcgplayerId)
          .filter((id): id is string => Boolean(id) && !imagesRef.current[id] && !asked.current.has(id)),
      ),
    ];
    if (!ids.length) return;
    for (const id of ids) asked.current.add(id);
    const controller = new AbortController();
    void adminFetch("/api/admin/inventory/intake-images", {
      method: "POST",
      body: JSON.stringify({ ids }),
      signal: controller.signal,
    })
      .then(async (res) => (res.ok ? ((await res.json()) as { images?: Record<string, string> }) : { images: {} }))
      .then((data) => {
        if (controller.signal.aborted) return;
        setImages((current) => ({ ...current, ...(data.images ?? {}) }));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          for (const id of ids) asked.current.delete(id);
        }
      });
    return () => {
      controller.abort();
      for (const id of ids) asked.current.delete(id);
    };
  }, [rows, query, shown]);

  useEffect(() => {
    if (!printingFor) return;
    const q = printingQuery.trim();
    if (q.length < 2) {
      setNames([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void adminFetch(`/api/admin/inventory/scryfall-search?suggest=1&q=${encodeURIComponent(q)}`)
        .then((res) => res.json())
        .then((data) => setNames(Array.isArray(data.names) ? data.names : []))
        .catch(() => setNames([]));
    }, 160);
    return () => window.clearTimeout(timer);
  }, [printingQuery, printingFor]);

  async function save(rowId: string, patch: Record<string, unknown>) {
    setError(null);
    const res = await adminFetch(`/api/admin/inventory/intake/${jobId}/rows/${rowId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Could not save that change");
    setRows((current) => current.map((row) => (row.id === rowId ? data.row : row)));
    if (data.job) setJob(data.job);
  }

  async function chooseName(name: string) {
    setPrintingQuery(name);
    setNames([]);
    setPrintings([]);
    const res = await adminFetch(`/api/admin/inventory/scryfall-search?name=${encodeURIComponent(name)}`);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Could not load printings");
      return;
    }
    setPrintings((data.printings ?? []) as PrintingHit[]);
  }

  async function choosePrinting(row: IntakeRowView, hit: PrintingHit) {
    const etched = /\betched\b/i.test(row.condition);
    const tcgplayerId = etched && hit.tcgplayerEtchedId ? hit.tcgplayerEtchedId : hit.tcgplayerId;
    if (!tcgplayerId) {
      setError(`${hit.name} (${hit.setName ?? "that printing"}) has no TCGplayer id, so it cannot be listed.`);
      return;
    }
    try {
      await save(row.id, {
        productName: hit.name,
        setName: hit.setName ?? "",
        number: hit.collectorNumber,
        rarity: hit.rarity ?? row.rarity,
        tcgplayerId,
      });
      setPrintingFor(null);
      setPrintings([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the printing");
    }
  }

  async function publish() {
    setBusy(job?.status === "live" ? "Listing on Shopify…" : "Adding to inventory…");
    setError(null);
    setNote(null);
    try {
      setNote(await addIntakeJobToInventory(jobId, setBusy));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add this batch");
    } finally {
      setBusy(null);
    }
  }

  async function printStickers() {
    setBusy("Making labels…");
    setError(null);
    try {
      setNote(await printIntakeLabels(jobId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not make the labels");
    } finally {
      setBusy(null);
    }
  }

  if (loading || !activeStore) {
    return (
      <AdminLayout>
        <p className="text-slate-500">{loading ? "Loading…" : "Select a store to review this batch."}</p>
      </AdminLayout>
    );
  }

  const locked = job?.status !== "review";
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? rows.filter((row) =>
        [row.productName, row.setName, row.number, row.location, row.condition].join(" ").toLowerCase().includes(needle),
      )
    : rows;
  const visible = filtered.slice(0, shown);

  return (
    <AdminLayout>
      <Link href="/admin/inventory?view=tools" className="text-sm text-slate-600 hover:underline">
        Back to intake
      </Link>
      {!job ? (
        <p className="mt-4 text-slate-500">{error ?? "Loading this batch…"}</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">
                {job.cardCount.toLocaleString()} cards · {job.unitCount.toLocaleString()} copies
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {intakeWhen(job.createdAt)} · ingested by {job.by}
                {job.fileNames.length ? ` · ${job.fileNames.join(", ")}` : ""}
              </p>
              <p className="mt-1 text-sm text-slate-600">{intakeWhere(job)}</p>
              <p className="mt-1 text-xs font-medium uppercase tracking-wide text-slate-500">
                {job.status === "live" ? `Live${job.liveAt ? ` · ${intakeWhen(job.liveAt)}` : ""}` : job.status === "publishing" ? "Adding to inventory" : "Waiting for review"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => void printStickers()}>
                Print QR stickers
              </Button>
              <Button type="button" disabled={Boolean(busy) || job.status === "publishing"} onClick={() => void publish()}>
                {busy ?? (job.status === "live" ? "Retry Shopify" : "Add to inventory")}
              </Button>
            </div>
          </div>
          <p className="mt-3 text-sm text-slate-600">
            Change location, price, the price lock, condition, counts, or the printing, then print the stickers.
            Add to inventory is what puts the cards on the inventory sheet and on Shopify.
          </p>
          {note ? <p className="mt-3 text-sm text-slate-700">{note}</p> : null}
          {error ? <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p> : null}
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setShown(80);
            }}
            placeholder="Find a card, set, number, or location"
            className="mt-3 w-full rounded-lg border px-3 py-2 text-sm"
          />
          <div ref={listRef} className="mt-3 overflow-x-auto rounded-xl border bg-white">
            <table className="min-w-[980px] w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Card</th>
                  <th className="px-3 py-2">Condition</th>
                  <th className="px-3 py-2">In store</th>
                  <th className="px-3 py-2">Online</th>
                  <th className="px-3 py-2">Location</th>
                  <th className="px-3 py-2">Price</th>
                  <th className="px-3 py-2">Lock</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.id}
                    className={`border-t align-top ${cards.isShowing(row.id) ? "bg-slate-50" : ""}`}
                    onMouseEnter={(event) => cards.hover(row.id, event.currentTarget, listRef.current)}
                    onMouseLeave={cards.leave}
                  >
                    <td className="px-3 py-2">
                      <div className="flex items-start gap-3">
                        <CardThumb
                          preview={cards}
                          inventoryItemId={row.id}
                          name={row.productName}
                          rowOf={(el) => el.closest("tr")}
                          besideOf={() => listRef.current}
                        />
                        <div>
                          <div className="font-medium text-slate-900">{row.productName}</div>
                          <div className="text-xs text-slate-500">
                            {[row.setName, row.number && `#${row.number}`, row.rarity].filter(Boolean).join(" · ")}
                          </div>
                          <button
                            type="button"
                            className="mt-1 text-xs text-orange-700 hover:underline disabled:text-slate-400"
                            disabled={locked}
                            onClick={() => {
                              setPrintingFor(printingFor === row.id ? null : row.id);
                              setPrintingQuery(row.productName);
                              setNames([]);
                              setPrintings([]);
                            }}
                          >
                            Change printing
                          </button>
                          {printingFor === row.id ? (
                            <div className="mt-2 w-72 rounded-lg border bg-white p-2 shadow-sm">
                              <input
                                value={printingQuery}
                                onChange={(event) => setPrintingQuery(event.target.value)}
                                className="w-full rounded border px-2 py-1 text-sm"
                                placeholder="Card name"
                              />
                              {names.length ? (
                                <ul className="mt-1 max-h-40 overflow-y-auto text-sm">
                                  {names.slice(0, 8).map((name) => (
                                    <li key={name}>
                                      <button type="button" className="w-full px-1 py-1 text-left hover:bg-slate-50" onClick={() => void chooseName(name)}>
                                        {name}
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                              {printings.length ? (
                                <ul className="mt-1 max-h-48 overflow-y-auto text-xs">
                                  {printings.map((hit) => (
                                    <li key={`${hit.setName}:${hit.collectorNumber}:${hit.tcgplayerId}`}>
                                      <button
                                        type="button"
                                        className="w-full px-1 py-1 text-left hover:bg-slate-50"
                                        onClick={() => void choosePrinting(row, hit)}
                                      >
                                        {hit.setName} #{hit.collectorNumber}
                                        {hit.tcgplayerId ? "" : " · no TCGplayer id"}
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <Field value={row.condition} disabled={locked} className="w-36 rounded border px-2 py-1 text-sm" onCommit={(value) => void save(row.id, { condition: value }).catch((err) => setError(err instanceof Error ? err.message : "Could not save"))} />
                    </td>
                    <td className="px-3 py-2">
                      <Field value={String(row.inStore)} disabled={locked} className="w-16 rounded border px-2 py-1 text-sm" onCommit={(value) => void save(row.id, { inStore: Math.max(0, Math.trunc(Number(value) || 0)) }).catch((err) => setError(err instanceof Error ? err.message : "Could not save"))} />
                    </td>
                    <td className="px-3 py-2">
                      <Field value={String(row.online)} disabled={locked} className="w-16 rounded border px-2 py-1 text-sm" onCommit={(value) => void save(row.id, { online: Math.max(0, Math.trunc(Number(value) || 0)) }).catch((err) => setError(err instanceof Error ? err.message : "Could not save"))} />
                    </td>
                    <td className="px-3 py-2">
                      <Field value={row.location} disabled={locked} className="w-28 rounded border px-2 py-1 text-sm" onCommit={(value) => void save(row.id, { location: value }).catch((err) => setError(err instanceof Error ? err.message : "Could not save"))} />
                    </td>
                    <td className="px-3 py-2">
                      <Field
                        value={row.storePrice == null ? "" : String(row.storePrice)}
                        disabled={locked}
                        className="w-20 rounded border px-2 py-1 text-sm"
                        onCommit={(value) => {
                          const trimmed = value.trim().replace(/^\$/, "");
                          const price = trimmed === "" ? null : Number(trimmed);
                          if (price != null && !Number.isFinite(price)) return;
                          void save(row.id, { storePrice: price }).catch((err) => setError(err instanceof Error ? err.message : "Could not save"));
                        }}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={row.priceLocked}
                        disabled={locked}
                        aria-label={`Lock price for ${row.productName}`}
                        onChange={(event) => void save(row.id, { priceLocked: event.target.checked }).catch((err) => setError(err instanceof Error ? err.message : "Could not save"))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {cards.image}
          {filtered.length > shown ? (
            <button type="button" className="mt-3 text-sm text-slate-700 hover:underline" onClick={() => setShown((count) => count + 80)}>
              Show more ({filtered.length - shown} left)
            </button>
          ) : null}
        </>
      )}
    </AdminLayout>
  );
}
