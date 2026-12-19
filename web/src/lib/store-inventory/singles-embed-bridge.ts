/**
 * postMessage bridge between the Singles iframe and thegamelodge.store parent.
 * Parent owns the visible address bar and page scroll height.
 */

import { useSyncExternalStore } from "react";

export const TGL_SINGLES_SOURCE = "tgl-singles" as const;

/** Visible part of the embedded frame, in the frame's own coordinates. */
export type EmbedFrameViewport = { top: number; height: number };

let embedViewport: EmbedFrameViewport | null = null;
const viewportListeners = new Set<() => void>();

export function setEmbedViewport(next: EmbedFrameViewport): void {
  if (
    embedViewport &&
    Math.abs(embedViewport.top - next.top) < 1 &&
    Math.abs(embedViewport.height - next.height) < 1
  ) {
    return;
  }
  embedViewport = next;
  for (const listener of viewportListeners) listener();
}

function subscribeEmbedViewport(listener: () => void): () => void {
  viewportListeners.add(listener);
  return () => viewportListeners.delete(listener);
}

/** Null unless the store page's bridge script is sizing the frame. */
export function useEmbedViewport(): EmbedFrameViewport | null {
  return useSyncExternalStore(
    subscribeEmbedViewport,
    () => embedViewport,
    () => null,
  );
}

export type TglSinglesOutboundMessage =
  | { source: typeof TGL_SINGLES_SOURCE; type: "scroll" }
  | {
      source: typeof TGL_SINGLES_SOURCE;
      type: "height";
      height: number;
    }
  | {
      source: typeof TGL_SINGLES_SOURCE;
      type: "state";
      mode: "replace" | "push";
      pathQuery: string;
    }
  | {
      source: typeof TGL_SINGLES_SOURCE;
      type: "ready";
    };

export type TglSinglesInboundMessage =
  | {
      source: typeof TGL_SINGLES_SOURCE;
      type: "apply" | "pop";
      pathQuery: string;
    }
  | {
      source: typeof TGL_SINGLES_SOURCE;
      type: "viewport";
      top: number;
      height: number;
    };

const ALLOWED_PARENT_ORIGINS = [
  "https://thegamelodge.store",
  "https://www.thegamelodge.store",
  "https://kiosk.thegamelodge.store",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3010",
  "http://127.0.0.1:3010",
];

/** Shopify theme previews run on the shop's myshopify.com host. */
const SHOPIFY_PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.myshopify\.com$/;

export function isEmbeddedSinglesFrame(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.parent != null && window.parent !== window;
  } catch {
    return true;
  }
}

/** Put this page, and the store window around the iframe, back at the top. */
export function openSinglesPageAtTop(): void {
  if (typeof window === "undefined") return;
  try {
    history.scrollRestoration = "manual";
  } catch {
    /* ignore */
  }
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  postToSinglesParent({ source: TGL_SINGLES_SOURCE, type: "scroll" });
}

export function postToSinglesParent(message: TglSinglesOutboundMessage): void {
  if (!isEmbeddedSinglesFrame()) return;
  const target = window.parent;
  let referrerOrigin: string | null = null;
  try {
    referrerOrigin = document.referrer ? new URL(document.referrer).origin : null;
  } catch {
    referrerOrigin = null;
  }
  const origins =
    referrerOrigin &&
    SHOPIFY_PREVIEW_ORIGIN.test(referrerOrigin) &&
    !ALLOWED_PARENT_ORIGINS.includes(referrerOrigin)
      ? [...ALLOWED_PARENT_ORIGINS, referrerOrigin]
      : ALLOWED_PARENT_ORIGINS;
  for (const origin of origins) {
    try {
      target.postMessage(message, origin);
    } catch {
      /* ignore */
    }
  }
}

let lastReportedHeight = 0;

export function reportSinglesContentHeight(force = false): void {
  if (!isEmbeddedSinglesFrame()) return;
  // The document is never shorter than the frame, so measuring it would only
  // ever let the frame grow. The app root's own box can shrink too.
  const root =
    document.querySelector<HTMLElement>("[data-singles-root]") ??
    document.querySelector<HTMLElement>("[data-binder-root]");
  const height = Math.ceil(
    root
      ? root.getBoundingClientRect().bottom + window.scrollY
      : document.documentElement.scrollHeight,
  );
  if (!force && Math.abs(height - lastReportedHeight) < 2) return;
  lastReportedHeight = height;
  postToSinglesParent({ source: TGL_SINGLES_SOURCE, type: "height", height });
}

export function isAllowedSinglesParentOrigin(origin: string): boolean {
  return ALLOWED_PARENT_ORIGINS.includes(origin) || SHOPIFY_PREVIEW_ORIGIN.test(origin);
}

// The store page's half of this bridge lives in tgl-storefront/assets/tgl-singles-embed.js.
