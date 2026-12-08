"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import type { CollectionGame } from "@/lib/collection/collection-game";
import type { CollectionValuePayload } from "@/lib/collection/collection-price";
import { authError, authSubtext } from "@/lib/customer-auth-ui";

function money(n?: number): string {
  if (n == null) return "—";
  return `$${(Math.round(n * 100) / 100).toFixed(2)}`;
}

const VALUE_FRESH_MS = 6 * 60 * 60 * 1000;

function rememberedValue(slug: string, game: string): CollectionValuePayload | null {
  try {
    const raw = sessionStorage.getItem(`tgl-binder-value:${slug}:${game}`);
    if (!raw) return null;
    const saved = JSON.parse(raw) as CollectionValuePayload;
    return typeof saved?.tcgLowTotal === "number" ? saved : null;
  } catch {
    return null;
  }
}

export function CollectionBinderValue({
  slug,
  game,
  onPriced,
  onTotal,
  headless = false,
  revision = "",
}: {
  slug: string;
  game: CollectionGame;
  onPriced?: (prices: Record<string, number> | null) => void;
  onTotal?: (total: number | null) => void;
  /** Fetch prices without drawing the value box. */
  headless?: boolean;
  /** Changes when the binder's cards, printings, conditions, or finishes change. */
  revision?: string;
}) {
  const [data, setData] = useState<CollectionValuePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const onPricedRef = useRef(onPriced);
  const onTotalRef = useRef(onTotal);
  onPricedRef.current = onPriced;
  onTotalRef.current = onTotal;

  useEffect(() => {
    let active = true;
    setError(null);
    const url = `/api/store/${encodeURIComponent(slug)}/collection/value?game=${encodeURIComponent(game)}`;
    const controller = new AbortController();

    function apply(payload: CollectionValuePayload) {
      setData(payload);
      const prices: Record<string, number> = {};
      for (const line of payload.lines ?? []) prices[line.id] = line.price;
      onPricedRef.current?.(prices);
      onTotalRef.current?.(payload.tcgLowTotal ?? null);
      setLoading(false);
      try {
        sessionStorage.setItem(`tgl-binder-value:${slug}:${game}`, JSON.stringify(payload));
      } catch {
        /* The total still shows for this visit. */
      }
    }

    const remembered = rememberedValue(slug, game);
    if (remembered) apply(remembered);

    apiFetch<CollectionValuePayload>(url, { signal: controller.signal })
      .then(async (payload) => {
        if (!active) return;
        apply(payload);
        const age = payload.checkedAt ? Date.now() - Date.parse(payload.checkedAt) : 0;
        if (!payload.cached || (Number.isFinite(age) && age < VALUE_FRESH_MS)) return;
        try {
          const fresh = await apiFetch<CollectionValuePayload>(`${url}&recheck=1`, {
            signal: controller.signal,
          });
          if (!active) return;
          apply(fresh);
        } catch {
          /* The saved total stays up. The next visit checks again. */
        }
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not load collection value");
        setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [game, revision, slug]);

  const coverage =
    data && data.cardCount
      ? data.pricedCards === data.cardCount
        ? ` · ${data.cardCount} cards`
        : ` · ${data.pricedCards} of ${data.cardCount} cards`
      : "";

  if (headless) return null;

  return (
    <div className="mt-8 rounded-lg border border-neutral-800 bg-[var(--ink-900)] p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
        Binder value
      </p>
      {loading ? <p className={`mt-3 ${authSubtext}`}>Adding up your binder…</p> : null}
      {error ? <p className={`mt-3 ${authError}`}>{error}</p> : null}
      {data && !loading ? (
        <>
          <p className="mt-2 text-3xl font-semibold text-white">
            {money(data.tcgLowTotal)}
          </p>
          <p className={`mt-1 ${authSubtext}`}>
            Lowest listings today{coverage}
          </p>
          {data.heldBack ? (
            <p className={`mt-1 ${authSubtext}`}>
              {data.heldBack === 1
                ? "1 card still needs a condition or finish."
                : `${data.heldBack} cards still need a condition or finish.`}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
