"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { PickupPullSheet } from "@/components/admin/PickupPullSheet";
import type { PickupPullCard } from "@/lib/pickup/pull-list";

/** The list a phone opens after scanning one order's code. */
export default function PickupPullPage() {
  const { slug } = useParams<{ slug: string }>();
  const token = useSearchParams().get("t") ?? "";
  const [cards, setCards] = useState<PickupPullCard[] | null>(null);
  const [heading, setHeading] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug || !token) {
      setError("Scan the code on the pickup screen.");
      return;
    }
    let active = true;
    fetch(`/api/store/${encodeURIComponent(slug)}/pull?t=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = (await res.json()) as {
          cards?: PickupPullCard[];
          orderName?: string;
          customerName?: string;
          error?: string;
        };
        if (!active) return;
        if (!res.ok) throw new Error(data.error ?? "Could not open the pull list");
        const order = [data.orderName, data.customerName].filter(Boolean).join(" · ");
        setHeading(order);
        setCards(data.cards ?? []);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Could not open the pull list");
      });
    return () => {
      active = false;
    };
  }, [slug, token]);

  return (
    <main className="min-h-screen bg-white px-4 py-6 text-gray-900">
      <h1 className="text-xl font-semibold">{heading || "Cards to pull"}</h1>
      <p className="mt-1 text-sm text-gray-600">Shelf, then the card, with the printing to grab.</p>
      {error ? <p className="mt-6 text-base text-red-700">{error}</p> : null}
      {cards ? (
        <div className="mt-6">
          <PickupPullSheet cards={cards} roomy />
        </div>
      ) : error ? null : (
        <p className="mt-6 text-sm text-gray-600">Loading…</p>
      )}
    </main>
  );
}
