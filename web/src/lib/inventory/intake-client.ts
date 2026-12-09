import { adminFetch } from "@/lib/api-client";
import type { CardLabelV1 } from "@/lib/inventory/card-label";

export type IntakeJobView = {
  id: string;
  createdAt: string;
  by: string;
  status: "review" | "publishing" | "live";
  cardCount: number;
  unitCount: number;
  fileNames: string[];
  channels: { shelfAndOnline: number; onlineOnly: number; inStoreOnly: number };
  liveAt?: string;
};

export function intakeWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", {
    timeZone: "America/Chicago",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function intakeWhere(job: IntakeJobView): string {
  const parts = [
    `${job.channels.shelfAndOnline.toLocaleString()} on the shelf and online`,
    `${job.channels.onlineOnly.toLocaleString()} online only`,
  ];
  if (job.channels.inStoreOnly) parts.push(`${job.channels.inStoreOnly.toLocaleString()} in the shop only`);
  return parts.join(" · ");
}

/** Writes the batch to the inventory sheet, then lists those cards on Shopify. */
export async function addIntakeJobToInventory(
  jobId: string,
  onProgress?: (text: string) => void,
): Promise<string> {
  onProgress?.("Adding the cards to the inventory sheet…");
  const res = await adminFetch(`/api/admin/inventory/intake/${jobId}/publish`, {
    method: "POST",
    body: "{}",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Could not add this batch");

  const ids = [...new Set((data.inventoryIds ?? []) as string[])];
  let listed = 0;
  let already = 0;
  let failed = 0;
  const failures: string[] = [];
  for (let start = 0; start < ids.length; start += 25) {
    onProgress?.(`Putting them on Shopify… ${Math.min(start + 25, ids.length)} of ${ids.length}`);
    const exportRes = await adminFetch("/api/admin/shopify/export-inventory", {
      method: "POST",
      body: JSON.stringify({ inventoryItemIds: ids.slice(start, start + 25) }),
    });
    const exported = await exportRes.json();
    if (!exportRes.ok) {
      failed += ids.length - start;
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

  const added = data.alreadyLive
    ? "This batch was already on the inventory sheet."
    : `Added ${Number(data.unitsAdded ?? 0).toLocaleString()} copies (${Number(data.created ?? 0).toLocaleString()} new cards) to the inventory sheet.`;
  return (
    `${added} Shopify: ${listed.toLocaleString()} new listings` +
    (already ? `, ${already.toLocaleString()} already there` : "") +
    (failed ? `, ${failed.toLocaleString()} not listed.` : ".") +
    (failures.length ? ` ${failures.join(" ")}` : "")
  );
}

export async function printIntakeLabels(jobId: string): Promise<string | null> {
  const res = await adminFetch(`/api/admin/inventory/intake/${jobId}/labels`, { method: "POST", body: "{}" });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Could not make the labels");
  const labels = (data.labels ?? []) as CardLabelV1[];
  if (!labels.length) throw new Error("None of these cards can have a sticker yet. Set a printing and a copy count first.");
  const { buildCardLabelPdfV1 } = await import("@/lib/inventory/card-label-pdf");
  const blob = await buildCardLabelPdfV1(labels, { perCopy: true });
  window.open(URL.createObjectURL(blob), "_blank", "noopener");
  const skipped = Number(data.skipped ?? 0);
  return skipped ? `${skipped.toLocaleString()} cards were left off the sheet because they have no printing or no copies.` : null;
}
