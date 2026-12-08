"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useEmbedViewport } from "@/lib/store-inventory/singles-embed-bridge";

/**
 * Sticky for a frame that never scrolls itself. When the store page sizes the
 * Singles frame to its content, `position: sticky` has nothing to stick to, so
 * this follows the part of the frame the shopper can see, inside its column.
 */
export function EmbedPinned({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const viewport = useEmbedViewport();
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    const column = el?.parentElement;
    if (!viewport || !el || !column) {
      setOffset(0);
      return;
    }
    const columnTop = column.getBoundingClientRect().top + window.scrollY;
    const room = column.clientHeight - el.offsetHeight;
    setOffset(Math.max(0, Math.min(viewport.top + 12 - columnTop, room)));
  }, [viewport]);

  if (!viewport) return <div className={className}>{children}</div>;

  return (
    <div
      ref={ref}
      className={className}
      style={{
        flex: "none",
        transform: `translateY(${offset}px)`,
        height: Math.max(320, viewport.height - 24),
      }}
    >
      {children}
    </div>
  );
}
