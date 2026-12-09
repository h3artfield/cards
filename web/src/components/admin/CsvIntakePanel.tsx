"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { adminFetch } from "@/lib/api-client";
import type { CardLabelV1 } from "@/lib/inventory/card-label";

type IntakeCard = {
  id: string;
  name: string;
  where: string;
};

type ChannelCounts = {
  shelfAndOnline: number;
  onlineOnly: number;
  inStoreOnly: number;
};

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** A store sheet names In Store or Online. Everything else is a TCGplayer export or binder scan. */
function isStoreSheet(text: string): boolean {
  const header = (text.split(/\r?\n/, 1)[0] ?? "").toLowerCase();
  return header.includes("in store") || /\bonline\b/.test(header);
}

/**
 * Drop the new-card spreadsheets. The top 500 Commander cards are filed on
 * the shelf and online; every other card is online only. Shopify listings
 * and QR stickers follow, in the order of the file.
 */
export function CsvIntakePanel({ onImported }: { onImported: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [cards, setCards] = useState<IntakeCard[]>([]);
  const [channels, setChannels] = useState<ChannelCounts | null>(null);
  const [ids, setIds] = useState<string[]>([]);

  async function bringIn() {
    if (!files.length) return;
    setBusy("Reading the files…");
    setError(null);
    setNote(null);
    setCards([]);
    setIds([]);
    setChannels(null);
    try {
      const read = await Promise.all(files.map(async (file) => ({ name: file.name, text: await readFile(file) })));
      const tcgplayerFiles = read.filter((file) => !isStoreSheet(file.text));
      const storeFiles = read.filter((file) => isStoreSheet(file.text));
      const combinedRes = await adminFetch("/api/admin/inventory/combined-import/combine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tcgplayerFiles, storeFiles, intake: true }),
      });
      const combined = await combinedRes.json();
      if (!combinedRes.ok) throw new Error(combined.error ?? "Could not read the files");
      if (!combined.csv || !combined.rowCount) throw new Error("Those files did not contain any cards.");

      setBusy("Adding the cards…");
      const applyRes = await adminFetch("/api/admin/inventory/tcgplayer-import/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv: combined.csv, mode: "add", skipConflicts: true }),
      });
      const applied = await applyRes.json();
      if (!applyRes.ok) throw new Error(applied.error ?? "Could not add the cards");

      const outcomes = (applied.result?.rowOutcomes ?? []) as Array<{
        action?: string;
        inventoryId?: string;
        tcgplayerProductId?: string;
        condition?: string;
      }>;
      const addedIds = outcomes
        .filter((row) => row.inventoryId && (row.action === "created" || row.action === "updated" || row.action === "increased"))
        .map((row) => row.inventoryId!);
      const uniqueIds = [...new Set(addedIds)];
      setIds(uniqueIds);
      setChannels(combined.channels ?? null);
      const shown = (combined.cards ?? []) as Array<{
        name?: string;
        condition?: string;
        setName?: string;
        inStore?: number;
        online?: number;
        location?: string;
      }>;
      setCards(
        shown.map((row, index) => ({
          id: String(index),
          name: [row.name, row.setName].filter(Boolean).join(" · "),
          where:
            (row.inStore ?? 0) > 0 && (row.online ?? 0) > 0
              ? `Shelf and online${row.location ? ` · ${row.location}` : ""}`
              : (row.inStore ?? 0) > 0
                ? `In the shop${row.location ? ` · ${row.location}` : ""}`
                : `Online only${row.location ? ` · ${row.location}` : ""}`,
        })),
      );

      const listIds = uniqueIds;
      let listed = 0;
      let already = 0;
      let failed = 0;
      const failures: string[] = [];
      for (let start = 0; start < listIds.length; start += 25) {
        setBusy(`Putting them on Shopify… ${Math.min(start + 25, listIds.length)} of ${listIds.length}`);
        const exportRes = await adminFetch("/api/admin/shopify/export-inventory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ inventoryItemIds: listIds.slice(start, start + 25) }),
        });
        const exported = await exportRes.json();
        if (!exportRes.ok) {
          failed += listIds.length - start;
          failures.push(exported.error ?? "Shopify listing failed");
          break;
        }
        const results = (exported.results ?? []) as Array<{ ok?: boolean; displayName?: string; error?: string }>;
        for (const result of results) {
          if (result.ok) listed += 1;
          else if (result.error && /already listed/i.test(result.error)) already += 1;
          else if (result.error) {
            failed += 1;
            if (failures.length < 5) failures.push(`${result.displayName ?? "Card"}: ${result.error}`);
          }
        }
      }

      const counts = combined.channels as ChannelCounts | undefined;
      const where = counts
        ? `${counts.shelfAndOnline.toLocaleString()} on the shelf and online, ${counts.onlineOnly.toLocaleString()} online only.`
        : "";
      setNote(
        `Added ${Number(applied.result?.unitsAdded ?? 0).toLocaleString()} copies ` +
          `(${Number(applied.result?.created ?? 0).toLocaleString()} new cards). ${where} ` +
          `Shopify: ${listed.toLocaleString()} new listings` +
          (already ? `, ${already.toLocaleString()} already there` : "") +
          (failed ? `, ${failed.toLocaleString()} not listed.` : ".") +
          (failures.length ? ` ${failures.join(" ")}` : ""),
      );
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the cards");
    } finally {
      setBusy(null);
    }
  }

  async function printLabels() {
    if (!ids.length) return;
    setBusy("Making labels…");
    setError(null);
    try {
      const labels: CardLabelV1[] = [];
      for (let start = 0; start < ids.length; start += 200) {
        const res = await adminFetch("/api/admin/inventory/labels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: ids.slice(start, start + 200), addedOnly: true }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not make the labels");
        labels.push(...((data.labels ?? []) as CardLabelV1[]));
      }
      if (!labels.length) throw new Error("None of these cards have a sticker yet.");
      const { buildCardLabelPdfV1 } = await import("@/lib/inventory/card-label-pdf");
      const blob = await buildCardLabelPdfV1(labels, { perCopy: true });
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not make the labels");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-xl border bg-white p-4 shadow-sm">
      <h3 className="text-sm font-semibold text-slate-900">Add cards from a spreadsheet</h3>
      <p className="mt-1 text-sm text-slate-600">
        Drop in the TCGplayer export, a binder scan, or the store sheet. The 500 most-played Commander cards go on
        the shelf and online. Every other card is online only. Each card is priced, given a shelf spot and a QR
        sticker, and listed on Shopify. Nothing already in stock is removed. Labels print in the order of the file.
      </p>
      <label className="mt-3 block text-xs font-medium text-slate-700">
        Spreadsheet files
        <input
          type="file"
          multiple
          accept=".csv,text/csv"
          className="mt-1 block w-full text-sm"
          onChange={(event) => {
            const picked = Array.from(event.target.files ?? []);
            const seen = new Set(files.map((file) => `${file.name}:${file.size}`));
            setFiles([...files, ...picked.filter((file) => !seen.has(`${file.name}:${file.size}`))]);
            event.target.value = "";
          }}
        />
      </label>
      {files.length ? (
        <ul className="mt-2 space-y-1 text-xs">
          {files.map((file, index) => (
            <li key={`${file.name}:${file.size}`} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1">
              <span className="truncate">{file.name}</span>
              <button type="button" className="shrink-0 text-red-700 hover:underline" onClick={() => setFiles(files.filter((_, i) => i !== index))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" disabled={Boolean(busy) || !files.length} onClick={() => void bringIn()}>
          {busy ?? "Add these cards"}
        </Button>
        <Button type="button" variant="secondary" disabled={Boolean(busy) || !ids.length} onClick={() => void printLabels()}>
          Print labels
        </Button>
      </div>
      {channels ? (
        <p className="mt-3 text-xs text-slate-600">
          {channels.shelfAndOnline.toLocaleString()} on the shelf and online · {channels.onlineOnly.toLocaleString()} online only
          {channels.inStoreOnly ? ` · ${channels.inStoreOnly.toLocaleString()} in the shop only` : ""}
        </p>
      ) : null}
      {note ? <p className="mt-3 text-sm text-slate-700">{note}</p> : null}
      {error ? <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p> : null}
      {cards.length ? (
        <ol className="mt-3 max-h-64 list-decimal space-y-1 overflow-y-auto pl-5 text-xs text-slate-700">
          {cards.map((card) => (
            <li key={`${card.id}:${card.where}`}>
              {card.name} <span className="text-slate-500">({card.where})</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
