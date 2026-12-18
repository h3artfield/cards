"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ReviewPrinting } from "@/components/admin/ReviewPrinting";
import { canOpenStoreSettings } from "@/lib/staff/settings-access";
import { Suspense, useEffect, useState } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { AdminPricingHeader, AdminPricingSubNav } from "@/components/admin/AdminPricingSubNav";
import { PriceNewsList } from "@/components/admin/PriceNewsList";
import { useAdmin } from "@/context/AdminContext";
import { adminFetch } from "@/lib/api-client";
import type { PriceNewsReview } from "@/lib/pricing/news-review";

function Review({ storeId }: { storeId: string }) {
  const { session, staff } = useAdmin();
  const itemId = useSearchParams().get("reviewItem");
  const [data, setData] = useState<PriceNewsReview | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    adminFetch("/api/admin/pricing/news-review?storeId=" + encodeURIComponent(storeId), {
      cache: "no-store", signal: controller.signal,
    }).then(async (res) => {
      const body = await res.json();
      if (!res.ok || body.storeId !== storeId) throw new Error(body.error || "Select the store again.");
      if (!controller.signal.aborted) setData(body);
    }).catch((err) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Review unavailable.");
    });
    return () => controller.abort();
  }, [storeId]);
  if (error) return <p role="alert" className="py-5 text-rose-300">{error}</p>;
  if (!data) return <p role="status" className="py-5 text-slate-600">Checking this store’s inventory…</p>;
  if (itemId) return (
    <ReviewPrinting key={itemId} data={data} itemId={itemId}
      canSave={canOpenStoreSettings(session, storeId, staff?.role)}
      onSaved={(saved) => setData({
        ...data,
        entries: data.entries.map((entry) => ({
          ...entry, rows: entry.rows.map((row) => row.itemId === saved.itemId ? saved : row),
        })),
      })} />
  );
  return <PriceNewsList data={data} />;
}

export default function NewsReviewPage() {
  const { activeStore } = useAdmin();
  const [reload, setReload] = useState(0);
  return (
    <AdminLayout>
      <AdminPricingHeader />
      <div className="my-4"><AdminPricingSubNav /></div>
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Wizards news · Manual price review</h3>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Check recent sales for the same printing, condition and finish before editing a price.
              News never changes your prices. Scheduled market updates run separately.
            </p>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <Link className="text-indigo-300 underline" href="/admin/inventory?view=alerts">Nightly price alerts</Link>
            {activeStore && <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-slate-800 hover:bg-slate-100" onClick={() => setReload((count) => count + 1)}>Reload</button>}
          </div>
        </div>
        {activeStore ? (
          <>
            <p className="mt-5 text-sm font-semibold text-slate-800">{activeStore.storeName}</p>
            <Suspense fallback={<p role="status">Loading…</p>}>
              <Review key={activeStore.id + ":" + reload} storeId={activeStore.id} />
            </Suspense>
          </>
        ) : <p className="mt-4 text-slate-600">Select a store to see its inventory.</p>}
      </section>
    </AdminLayout>
  );
}
