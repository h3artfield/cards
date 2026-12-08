"use client";

import { useState } from "react";
import { Button } from "@/components/Button";

export function CancelOrderButton({
  orderId,
  onCancelled,
}: {
  orderId: string;
  onCancelled: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    if (!window.confirm("Cancel this order? The cards go back to your collection.")) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        credentials: "include",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not cancel this order");
      onCancelled();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel this order");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <Button type="button" fullWidth variant="glassSecondary" disabled={busy} onClick={() => void cancel()}>
        {busy ? "Cancelling…" : "Cancel this order"}
      </Button>
      {error ? <p className="mt-2 text-center text-sm text-red-300">{error}</p> : null}
    </div>
  );
}
