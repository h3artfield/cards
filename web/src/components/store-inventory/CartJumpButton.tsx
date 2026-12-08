"use client";

import { useEffect, useState } from "react";
import { useCart } from "@/hooks/useCart";
import { useEmbedViewport } from "@/lib/store-inventory/singles-embed-bridge";

/**
 * On a phone the cart sits below the whole card list, a long scroll away. A
 * shopper who scans a shelf label, adds the card and taps "Keep shopping"
 * lands at the top of that list with no sign of the cart they just filled.
 *
 * This is the way back: a bar pinned to the bottom of the screen whenever the
 * cart holds something and is not already on screen. Tapping it brings the
 * cart into view. It is not shown on wide screens, where the cart has its own
 * column and is always visible.
 */
export function CartJumpButton({ slug, targetId }: { slug: string; targetId: string }) {
  const { count, subtotal } = useCart(slug);
  // A frame sized to its content by the store page: pin to the visible part instead.
  const viewport = useEmbedViewport();
  const [cartOnScreen, setCartOnScreen] = useState(false);

  useEffect(() => {
    const target = document.getElementById(targetId);
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setCartOnScreen(Boolean(entry?.isIntersecting)), { threshold: 0.05 });
    observer.observe(target);
    return () => observer.disconnect();
  }, [targetId]);

  if (count === 0 || cartOnScreen) return null;

  return (
    <div
      className={`pointer-events-none inset-x-0 z-40 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden ${
        viewport ? "absolute" : "fixed bottom-0"
      }`}
      style={viewport ? { top: viewport.top + viewport.height - 72 } : undefined}
    >
      <button
        type="button"
        onClick={() => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" })}
        className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-xl border border-emerald-400/50 bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-xl shadow-black/40"
      >
        <span>View cart</span>
        <span className="font-medium">
          {count} {count === 1 ? "card" : "cards"} · ${subtotal.toFixed(2)}
        </span>
      </button>
    </div>
  );
}
