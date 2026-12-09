"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { adminFetch } from "@/lib/api-client";
import {
  addIntakeJobToInventory,
  intakeWhen,
  intakeWhere,
  type IntakeJobView,
} from "@/lib/inventory/intake-client";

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
 * Drop the new-card spreadsheets. Running intake files the batch for review.
 * The inventory sheet and Shopify stay unchanged until Add to inventory.
 */
export function CsvIntakePanel({ onImported }: { onImported: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [jobs, setJobs] = useState<IntakeJobView[]>([]);

  async function loadJobs() {
    const res = await adminFetch("/api/admin/inventory/intake");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Could not load intake batches");
    setJobs((data.jobs ?? []) as IntakeJobView[]);
  }

  useEffect(() => {
    void loadJobs().catch((err) => setError(err instanceof Error ? err.message : "Could not load intake batches"));
  }, []);

  async function bringIn() {
    if (!files.length) return;
    setBusy("Reading the files…");
    setError(null);
    setNote(null);
    try {
      const read = await Promise.all(files.map(async (file) => ({ name: file.name, text: await readFile(file) })));
      const tcgplayerFiles = read.filter((file) => !isStoreSheet(file.text));
      const storeFiles = read.filter((file) => isStoreSheet(file.text));
      const combinedRes = await adminFetch("/api/admin/inventory/combined-import/combine", {
        method: "POST",
        body: JSON.stringify({ tcgplayerFiles, storeFiles, intake: true }),
      });
      const combined = await combinedRes.json();
      if (!combinedRes.ok) throw new Error(combined.error ?? "Could not read the files");
      if (!combined.csv || !combined.rowCount) throw new Error("Those files did not contain any cards.");

      setBusy("Saving the batch for review…");
      const savedRes = await adminFetch("/api/admin/inventory/intake", {
        method: "POST",
        body: JSON.stringify({
          csv: combined.csv,
          fileNames: files.map((file) => file.name),
          unmatched: combined.unmatched ?? [],
        }),
      });
      const saved = await savedRes.json();
      if (!savedRes.ok) throw new Error(saved.error ?? "Could not save the batch");
      setFiles([]);
      setNote("Saved for review. Open the batch to print stickers, change cards, then add it to inventory.");
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the files");
    } finally {
      setBusy(null);
    }
  }

  async function publish(job: IntakeJobView) {
    setBusy(job.status === "live" ? "Listing on Shopify…" : "Adding to inventory…");
    setError(null);
    setNote(null);
    try {
      const message = await addIntakeJobToInventory(job.id, setBusy);
      setNote(message);
      await loadJobs();
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add this batch");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-xl border bg-white p-4 shadow-sm">
      <h3 className="text-sm font-semibold text-slate-900">Add cards from a spreadsheet</h3>
      <p className="mt-1 text-sm text-slate-600">
        Drop in the TCGplayer export, a binder scan, or the store sheet. Running intake prices the cards and saves
        the batch for review. A TCGplayer export files the top 500 Commander cards on the shelf and online, and every
        other card online only. A store sheet keeps the in-store and online columns it already has. Nothing reaches
        the inventory sheet or Shopify until you add the batch to inventory.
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
      <div className="mt-3">
        <Button type="button" disabled={Boolean(busy) || !files.length} onClick={() => void bringIn()}>
          {busy?.startsWith("Reading") || busy?.startsWith("Saving") ? busy : "Run intake"}
        </Button>
      </div>
      {busy && !busy.startsWith("Reading") && !busy.startsWith("Saving") ? (
        <p className="mt-3 text-sm text-slate-700">{busy}</p>
      ) : null}
      {note ? <p className="mt-3 text-sm text-slate-700">{note}</p> : null}
      {error ? <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p> : null}

      <h4 className="mt-5 text-sm font-semibold text-slate-900">Intake batches</h4>
      {jobs.length ? (
        <ul className="mt-2 divide-y rounded-lg border">
          {jobs.map((job) => (
            <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
              <Link href={`/admin/inventory/intake/${job.id}`} className="min-w-0 flex-1 hover:underline">
                <span className="font-medium text-slate-900">
                  {job.cardCount.toLocaleString()} cards · {job.unitCount.toLocaleString()} copies
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  {intakeWhen(job.createdAt)} · {job.by}
                  {job.fileNames.length ? ` · ${job.fileNames.join(", ")}` : ""}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">{intakeWhere(job)}</span>
              </Link>
              <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
                {job.status === "live" ? "Live" : job.status === "publishing" ? "Adding" : "Review"}
              </span>
              <Button
                type="button"
                variant={job.status === "live" ? "secondary" : "primary"}
                disabled={Boolean(busy) || job.status === "publishing"}
                onClick={() => void publish(job)}
              >
                {job.status === "live" ? "Retry Shopify" : "Add to inventory"}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-500">No intake batches yet.</p>
      )}
    </div>
  );
}
