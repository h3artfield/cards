"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminLayout } from "@/components/AdminLayout";
import { useAdmin } from "@/context/AdminContext";
import { inventoryHref, inventoryViewForHash, readInventoryView } from "@/lib/admin/inventory-views";
import { ReportsInventorySection } from "../reports/ReportsInventorySection";

export function InventoryPageInner() {
  const { activeStore, loading } = useAdmin();
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromAddress = readInventoryView(searchParams.get("view"));
  const startAddOpen = searchParams.get("add") === "1";
  // A `#qr-labels` link needs the view that holds that panel; the hash is only readable in the browser.
  const [view, setView] = useState(fromAddress);
  useEffect(() => {
    setView(inventoryViewForHash(window.location.hash) ?? fromAddress);
  }, [fromAddress]);

  if (loading) {
    return (
      <AdminLayout>
        <p className="text-slate-500">Loading…</p>
      </AdminLayout>
    );
  }

  if (!activeStore) {
    return (
      <AdminLayout showStoreTabs={false}>
        <p className="text-slate-600">Select a store to see its inventory.</p>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Inventory</h2>
        <p className="mt-1 text-sm text-slate-600">{activeStore.storeName}: what&apos;s on the shelf, and adding cards.</p>
      </div>
      <div className="mt-4">
        <ReportsInventorySection
          initialView={view}
          startAddOpen={startAddOpen}
          onViewChange={(next) => router.replace(inventoryHref({ view: next }), { scroll: false })}
        />
      </div>
    </AdminLayout>
  );
}
