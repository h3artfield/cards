"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Button } from "@/components/Button";
import { CancelOrderButton } from "@/components/CancelOrderButton";
import { STORE_SLUG_SESSION_KEY } from "@/lib/store-slug";

function storedStoreSlug(): string | null {
  try {
    return sessionStorage.getItem(STORE_SLUG_SESSION_KEY);
  } catch {
    return null;
  }
}

export function OrderSubmittedScreen({
  orderId,
  orderNumber,
  customerEmail,
  arrivalNote,
  storeSlug,
  canCancel = false,
  cancelled = false,
  onCancelled,
}: {
  orderId?: string;
  orderNumber: string;
  customerEmail?: string;
  arrivalNote?: string;
  storeSlug?: string;
  canCancel?: boolean;
  cancelled?: boolean;
  onCancelled?: () => void;
}) {
  const storedSlug = useSyncExternalStore(
    () => () => {},
    storedStoreSlug,
    () => null,
  );
  const slug = storeSlug?.trim() || storedSlug;
  const anotherHref = slug
    ? `/s/${encodeURIComponent(slug)}/collection?sell=start`
    : "/";

  const emailLine = customerEmail?.trim()
    ? customerEmail.trim()
    : "your email on file";

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 py-16 text-center">
      <h1 className="text-2xl font-bold text-[var(--text-hi)]">
        {cancelled ? "Order cancelled" : "Thank you!"}
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed text-[var(--text)]">
        {cancelled ? (
          <>This order is cancelled. The cards are back in your collection.</>
        ) : (
          <>
            We will notify you at{" "}
            <span className="font-semibold text-[var(--text-hi)]">{emailLine}</span> when
            your order has finished processing.
          </>
        )}
      </p>

      <div className="mt-8 w-full max-w-xs rounded-2xl border border-[var(--accent-lo)] bg-[var(--accent-wash)] px-6 py-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-hi)]">
          Your order number
        </p>
        <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-[var(--text-hi)]">
          {orderNumber}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-[var(--text)]">
          Give this number to a store associate when you hand in your cards.
        </p>
        {arrivalNote ? (
          <p className="mt-2 text-xs leading-relaxed text-[var(--text)]">{arrivalNote}</p>
        ) : null}
      </div>

      <div className="mt-10 w-full max-w-xs space-y-3">
        {canCancel && !cancelled && orderId && onCancelled ? (
          <CancelOrderButton orderId={orderId} onCancelled={onCancelled} />
        ) : null}
        <Link href={anotherHref}>
          <Button fullWidth>Create another order</Button>
        </Link>
        <Link href="/orders">
          {/* `secondary` is the light-ground white button, which this page no
              longer is; glassSecondary is its dark counterpart. */}
          <Button fullWidth variant="glassSecondary">
            Account
          </Button>
        </Link>
      </div>
    </div>
  );
}
