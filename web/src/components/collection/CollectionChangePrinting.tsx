"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { OracleExplain } from "@/components/professor/OracleExplain";
import { cardMatchesCollectionGame } from "@/lib/collection/collection-binder";
import { CollectionPrintingPicker } from "@/components/collection/CollectionPrintingPicker";
import { apiFetch } from "@/lib/api-client";
import { authButtonSecondary, authError, authSubtext } from "@/lib/customer-auth-ui";
import {
  finishesFromUnknown,
  pickAvailableFinish,
  COLLECTION_FINISH_LABELS,
  type CollectionFinish,
} from "@/lib/collection/collection-finish";
import type { CollectionImportCandidate } from "@/lib/collection/collection-import-parse";
import type { CollectionCard } from "@/lib/types";

export function CollectionChangePrinting({
  slug,
  card,
  onChanged,
  requestKey = 0,
  hideTrigger = false,
}: {
  slug: string;
  card: CollectionCard;
  onChanged: (card: CollectionCard) => void;
  /** Bump this to open the picker from a menu. */
  requestKey?: number;
  hideTrigger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<CollectionImportCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (requestKey > 0) setOpen(true);
  }, [requestKey]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<{ results?: CollectionImportCandidate[]; total?: number }>(
      `/api/store/${encodeURIComponent(slug)}/collection/card-search?q=${encodeURIComponent(
        card.displayName,
      )}`,
    )
      .then((data) => {
        if (!active) return;
        setHits(data.results ?? []);
        setTotal(data.total ?? data.results?.length ?? 0);
        if (!data.results?.length) setError("No other printings found.");
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load printings");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [card.displayName, open, slug]);

  async function pick(scryfallId: string, finish: "nonfoil" | "foil" | "etched") {
    setSaving(`${scryfallId}:${finish}`);
    setError(null);
    try {
      const data = await apiFetch<{ card: CollectionCard }>(
        `/api/store/${encodeURIComponent(slug)}/collection/${encodeURIComponent(card.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ scryfallId, finish }),
        },
      );
      onChanged(data.card);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that printing");
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="mt-2">
      {hideTrigger ? null : (
        <button
          type="button"
          className="text-xs text-neutral-400 underline underline-offset-4"
          onClick={() => setOpen((current) => !current)}
        >
          {open ? "Cancel" : "Change printing"}
        </button>
      )}
      {open ? (
        <div className="mt-2 w-full border border-neutral-800 bg-neutral-950 p-3">
          <p className={authSubtext}>
            Pick the set, art, and foil for {card.displayName}.
          </p>
          {loading ? <p className={`mt-2 ${authSubtext}`}>Loading printings…</p> : null}
          {error ? <p className={`mt-2 ${authError}`}>{error}</p> : null}
          {!loading ? (
            <CollectionPrintingPicker
              candidates={hits.filter((hit) => hit.scryfallId !== card.scryfallId)}
              total={total}
              busyId={saving}
              onPick={(id, finish) => void pick(id, finish)}
            />
          ) : null}
          <button
            type="button"
            className={`mt-2 ${authButtonSecondary}`}
            onClick={() => setOpen(false)}
          >
          Keep current printing
        </button>
      </div>
      ) : null}
    </div>
  );
}

function finishForPrinting(current: string, available: CollectionFinish[]): CollectionFinish {
  if (available.length === 1) return available[0];
  if (available.includes(current as CollectionFinish)) return current as CollectionFinish;
  return pickAvailableFinish(current as CollectionFinish, available);
}

/** A second card stacked on the condition card. Pick a printing, then OK. */
export function CollectionPrintingDialog({
  slug,
  card,
  currentFinish,
  onClose,
  onChosen,
}: {
  slug: string;
  card: CollectionCard;
  currentFinish: string;
  onClose: () => void;
  onChosen: (card: CollectionCard, finish: CollectionFinish) => void;
}) {
  const [hits, setHits] = useState<CollectionImportCandidate[]>([]);
  const [selectedId, setSelectedId] = useState(card.scryfallId ?? "");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<{ results?: CollectionImportCandidate[] }>(
      `/api/store/${encodeURIComponent(slug)}/collection/card-search?q=${encodeURIComponent(card.displayName)}`,
    )
      .then((data) => {
        if (!active) return;
        const results = data.results ?? [];
        setHits(results);
        if (!results.length) setError("No other printings found.");
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load printings");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [card.displayName, slug]);

  const selected = hits.find((hit) => hit.scryfallId === selectedId) ?? null;
  const selectedFinishes = selected ? finishesFromUnknown(selected.finishes) : [];
  const nextFinish = selected ? finishForPrinting(currentFinish, selectedFinishes) : null;

  async function confirm() {
    if (!selected || saving) return;
    const finish = finishForPrinting(currentFinish, finishesFromUnknown(selected.finishes));
    setSaving(true);
    setError(null);
    try {
      const data = await apiFetch<{ card: CollectionCard }>(
        `/api/store/${encodeURIComponent(slug)}/collection/${encodeURIComponent(card.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ scryfallId: selected.scryfallId, finish }),
        },
      );
      onChosen(data.card, finish);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that printing");
      setSaving(false);
    }
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[70]">
      <button type="button" className="absolute inset-0 bg-black/45" aria-label="Back to condition" onClick={onClose} />
      <div
        role="dialog"
        aria-label="Choose a printing"
        className="absolute top-1/2 left-1/2 flex max-h-[min(40rem,calc(100%-2rem))] w-[min(52rem,calc(100%-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-neutral-700 bg-[#10141c] p-4 shadow-[0_24px_80px_rgba(0,0,0,0.7)]"
      >
        <p className="text-base font-semibold text-white">{card.displayName}</p>
        <p className="mt-1 text-[11px] text-neutral-400">Pick a printing, then OK.</p>
        {loading ? <p className="mt-3 text-sm text-neutral-400">Loading printings…</p> : null}
        {error ? <p className="mt-3 text-sm text-red-400">{error}</p> : null}
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
            {hits.map((hit) => {
              const chosen = hit.scryfallId === selectedId;
              const finishes = finishesFromUnknown(hit.finishes);
              return (
                <li key={hit.scryfallId} className="oracle-plate">
                  <button
                    type="button"
                    className={`w-full rounded-lg border p-1 text-left ${
                      chosen ? "border-[#f2913d] bg-[#f2913d]/10" : "border-neutral-700"
                    }`}
                    onClick={() => setSelectedId(hit.scryfallId)}
                  >
                    {hit.imageNormal ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={hit.imageNormal} alt="" className="aspect-[63/88] w-full object-contain" />
                    ) : (
                      <span className="block aspect-[63/88] w-full bg-neutral-900" />
                    )}
                    <span className="mt-1 block text-[11px] leading-snug text-white">
                      {hit.setName ?? hit.setCode.toUpperCase()}
                    </span>
                    <span className="block text-[10px] text-neutral-500">#{hit.collectorNumber}</span>
                    {finishes.length === 1 ? (
                      <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wide text-[#ffb06a]">
                        {COLLECTION_FINISH_LABELS[finishes[0]]}
                      </span>
                    ) : null}
                  </button>
                  {cardMatchesCollectionGame(card, "magic") && <div className="oracle-frame">
                    <OracleExplain slug={slug} name={card.displayName} oracleId={card.oracleId} image />
                  </div>}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            className="inline-flex h-7 items-center rounded-md bg-[#f2913d] px-2 text-[11px] font-semibold uppercase tracking-wide text-[#07080c] disabled:opacity-40"
            disabled={!selected || saving}
            onClick={() => void confirm()}
          >
            {saving ? "Saving…" : "OK"}
          </button>
          <button
            type="button"
            className="inline-flex h-7 items-center rounded-md border border-neutral-700 px-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-300"
            onClick={onClose}
          >
            Cancel
          </button>
          {nextFinish && selectedFinishes.length === 1 ? (
            <span className="text-[11px] text-neutral-400">Finish will be {COLLECTION_FINISH_LABELS[nextFinish]}.</span>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
