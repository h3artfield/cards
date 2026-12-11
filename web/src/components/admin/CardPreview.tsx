"use client";

import { useEffect, useState } from "react";

/** The storefront's image for this exact inventory row, so the printing shown is the one on the shelf. */
export function cardImageUrl(storeSlug: string | undefined, inventoryItemId: string): string | null {
  if (!storeSlug) return null;
  return `/api/store/${encodeURIComponent(storeSlug)}/inventory/image?itemId=${encodeURIComponent(inventoryItemId)}&v=23`;
}

/** A card at its printed proportions, 63 × 88. */
const PREVIEW_WIDTH = 260;
const PREVIEW_HEIGHT = Math.round((PREVIEW_WIDTH * 88) / 63);
const GAP = 20;
const EDGE = 12;

type Preview = { id: string; src: string; left: number; top: number };

/**
 * A small card on each row and a large one beside the list for the row under the pointer.
 * A tap on a thumbnail pins the large card (there is no hover on a touch screen).
 */
export function useCardPreview(storeSlug: string | undefined, sources?: Record<string, string>) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pinned, setPinned] = useState(false);
  const [missing, setMissing] = useState<Set<string>>(() => new Set());

  // A pinned preview would drift from its row on scroll, so scrolling lets it go.
  useEffect(() => {
    if (!preview) return;
    const close = () => {
      setPreview(null);
      setPinned(false);
    };
    document.addEventListener("scroll", close, { passive: true, capture: true });
    return () => document.removeEventListener("scroll", close, { capture: true });
  }, [preview]);

  function thumbFor(inventoryItemId: string): string | null {
    if (missing.has(inventoryItemId)) return null;
    if (sources) return sources[inventoryItemId] ?? null;
    return cardImageUrl(storeSlug, inventoryItemId);
  }

  /** Left of the list if the margin has room, else right of it, else over its right end; level with the row. */
  function show(inventoryItemId: string, row: HTMLElement, beside?: HTMLElement | null) {
    const src = thumbFor(inventoryItemId);
    if (!src) return;
    const area = (beside ?? row).getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    let left = area.left - PREVIEW_WIDTH - GAP;
    if (left < EDGE) {
      left =
        area.right + GAP + PREVIEW_WIDTH <= window.innerWidth - EDGE
          ? area.right + GAP
          : Math.max(EDGE, area.right - PREVIEW_WIDTH - EDGE);
    }
    const top = Math.min(
      Math.max(EDGE, rowBox.top + rowBox.height / 2 - PREVIEW_HEIGHT / 2),
      window.innerHeight - PREVIEW_HEIGHT - EDGE,
    );
    setPreview({ id: inventoryItemId, src, left, top });
  }

  function hide() {
    setPreview(null);
    setPinned(false);
  }

  function missingImage(inventoryItemId: string) {
    setMissing((prev) => new Set(prev).add(inventoryItemId));
    setPreview((p) => (p?.id === inventoryItemId ? null : p));
  }

  return {
    pinned,
    thumbFor,
    hide,
    missingImage,
    isShowing: (inventoryItemId: string) => preview?.id === inventoryItemId,
    hover(inventoryItemId: string, row: HTMLElement, beside?: HTMLElement | null) {
      if (!pinned) show(inventoryItemId, row, beside);
    },
    leave() {
      if (!pinned) setPreview(null);
    },
    toggle(inventoryItemId: string, row: HTMLElement | null, beside?: HTMLElement | null) {
      if (preview?.id === inventoryItemId && pinned) {
        hide();
      } else if (row) {
        setPinned(true);
        show(inventoryItemId, row, beside);
      }
    },
    image: preview ? (
      // eslint-disable-next-line @next/next/no-img-element -- per-row printing from the inventory image route
      <img
        src={preview.src}
        alt=""
        aria-hidden
        width={PREVIEW_WIDTH}
        height={PREVIEW_HEIGHT}
        style={{ left: preview.left, top: preview.top, width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT }}
        className="pointer-events-none fixed z-40 rounded-[13px] bg-gray-200 object-cover shadow-2xl ring-1 ring-black/40"
        onError={() => missingImage(preview.id)}
      />
    ) : null,
  };
}

export type CardPreviewControls = ReturnType<typeof useCardPreview>;

/** The row's small card. As a button it pins the large card; inside another button it is just the picture. */
export function CardThumb({
  preview,
  inventoryItemId,
  name,
  rowOf,
  besideOf,
  asButton = true,
}: {
  preview: CardPreviewControls;
  inventoryItemId: string;
  name: string;
  /** The row the large card lines up with, found from the thumbnail. */
  rowOf?: (el: HTMLElement) => HTMLElement | null;
  /** The list the large card sits beside. */
  besideOf?: (el: HTMLElement) => HTMLElement | null;
  asButton?: boolean;
}) {
  const src = preview.thumbFor(inventoryItemId);
  if (!src) return <span className="h-[50px] w-9 shrink-0 rounded-[3px] bg-gray-100" aria-hidden />;
  const img = (
    // eslint-disable-next-line @next/next/no-img-element -- per-row printing from the inventory image route
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      width={36}
      height={50}
      className="h-[50px] w-9 shrink-0 rounded-[3px] bg-gray-200 object-cover"
      onError={() => preview.missingImage(inventoryItemId)}
    />
  );
  if (!asButton) return img;
  const showing = preview.isShowing(inventoryItemId);
  return (
    <button
      type="button"
      aria-label={`Show ${name} large`}
      aria-pressed={showing && preview.pinned}
      className="shrink-0 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
      onClick={(e) => {
        const el = e.currentTarget;
        preview.toggle(inventoryItemId, rowOf ? rowOf(el) : el, besideOf?.(el));
      }}
    >
      {img}
    </button>
  );
}
