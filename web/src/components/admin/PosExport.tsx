"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { adminFetch } from "@/lib/api-client";
import { inventoryHref } from "@/lib/admin/inventory-views";

const template =
  "Product Line,Product Name,Set,Number,Condition,In Store,Online,Saved Price,Location,TCGplayer Id\r\n";

export function PosExport({ storeId }: { storeId: string }) {
  return <ShopExport key={storeId} storeId={storeId} />;
}

function ShopExport({ storeId }: { storeId: string }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function download() {
    if (!storeId || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setNote("");
    setError("");
    try {
      const response = await adminFetch(
        "/api/admin/pos-export?expectedStoreId=" + encodeURIComponent(storeId),
        {
          cache: "no-store",
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? "Could not export inventory.");
      }
      if (!response.headers.get("content-type")?.startsWith("text/csv"))
        throw new Error("Please sign in again.");
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download =
        response.headers.get("content-disposition")?.match(/filename="(inventory-[0-9TZ-]+\.csv)"/)?.[1] ??
        "inventory.csv";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      const rows = response.headers.get("X-Inventory-Rows");
      setNote(
        rows === "0"
          ? "This shop has no current listings. The file contains column names only."
          : `${rows} listings · ${response.headers.get("X-Inventory-Available")} available copies. Download started.`,
      );
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err instanceof Error ? err.message : "Could not export inventory.");
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }

  return (
    <section id="pos-export" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div>
        <h3 className="font-semibold text-slate-900">Square, Clover and other registers</h3>
        <p className="mt-1 text-sm text-slate-600">
          Move inventory by spreadsheet. This is a snapshot. Sales and stock changes do not sync
          automatically.
        </p>
      </div>
      <div>
        <h4 className="text-sm font-semibold text-slate-900">Bring cards into this shop</h4>
        <p className="mt-1 text-sm text-slate-600">
          Copy a few products from your register export into the template, one printing and condition per row.
          Use separate counts for In Store and Online. Include the TCGplayer ID when known. Run intake and
          check the matches, quantities and prices before adding the batch.
        </p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium underline underline-offset-4">
          <a
            href={"data:text/csv;charset=utf-8," + encodeURIComponent(template)}
            download="card-intake-template.csv"
          >
            Download intake template
          </a>
          <Link href={inventoryHref({ view: "tools" })}>Open spreadsheet intake</Link>
          <Link href={inventoryHref({ add: true })}>Add cards manually</Link>
        </div>
      </div>
      <div className="border-t border-slate-200 pt-4">
        <h4 className="text-sm font-semibold text-slate-900">Take current stock to your register</h4>
        <p className="my-2 text-sm text-slate-600">
          Map the CSV to your register’s template. Use Available for sellable copies after holds. Shelf and
          online allocations can overlap, so never add them. Keep SKU and collector numbers as text. Check
          blank prices before importing.
        </p>
        <Button type="button" disabled={busy || !storeId} onClick={() => void download()}>
          {busy ? "Preparing CSV…" : "Download inventory CSV"}
        </Button>
        {note && (
          <p role="status" className="mt-2 text-sm text-slate-700">
            {note}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
