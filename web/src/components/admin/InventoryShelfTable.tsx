"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/api-client";
import {
  SHELF_CONDITIONS,
  SHELF_FINISH_LABELS,
  SHELF_FINISHES,
  shelfConditionGrade,
  describeShelfChange,
  shelfConditionShort,
  shelfCustomerName,
  type ShelfRowEdit,
} from "@/lib/inventory/shelf-row-edit";
import { inventoryEffectiveQuantity, inventoryInStoreQuantity, inventoryOnlineQuantity, isCatalogImportItem } from "@/lib/inventory/status";
import { FixCopiesPanel } from "@/components/admin/FixCopiesPanel";
import type { CardLabelV1 } from "@/lib/inventory/card-label";
import {
  inferInventoryFinish,
  inventoryFinishBadgeLabel,
} from "@/lib/inventory/inventory-finish-v1";
import {
  SHELF_BINDERS_V1,
  SHELF_CABINETS_V1,
  SHELF_CONTENTS_V1,
} from "@/lib/inventory/shelf-location";
import type { InventoryItem } from "@/lib/types";

const COLUMNS = [
  { id: "image", label: "Image" },
  { id: "name", label: "Name" },
  { id: "location", label: "Location" },
  { id: "set", label: "Set" },
  { id: "number", label: "Number" },
  { id: "finish", label: "Finish" },
  { id: "condition", label: "Condition" },
  { id: "instore", label: "In-store" },
  { id: "online", label: "Online" },
  { id: "price", label: "Price" },
  { id: "notes", label: "Notes" },
] as const;

const LOCATION_GROUPS = [
  { label: "Cases", spots: [...SHELF_CABINETS_V1] as string[] },
  { label: "Binders", spots: [...SHELF_BINDERS_V1] as string[] },
  { label: "Other", spots: ["Bulk"] },
];

function locationOptionLabel(spot: string): string {
  return spot.replace(/^Binder /, "");
}

function changeDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

type ColumnId = (typeof COLUMNS)[number]["id"];

const PREVIEW_WIDTH = 224;
const PREVIEW_HEIGHT = 312;

/** How the sheet is ordered. "newest" has no column of its own; it is chosen from the Sort menu. */
export type ShelfSort = { key: "name" | "location" | "qty" | "price" | "newest"; dir: "asc" | "desc" };

export function InventoryShelfTable({
  items,
  pinnedItems = [],
  thumbSrc,
  onSaved,
  onReload,
  sort,
  onSort,
  selectedIds,
  filterTotal,
  onToggleSelected,
  onSelectPage,
  onSelectFilter,
  onClearSelected,
  selectingFilter,
}: {
  items: InventoryItem[];
  /** Checked cards from earlier searches, shown above this page and kept in check order. */
  pinnedItems?: InventoryItem[];
  thumbSrc: (item: InventoryItem) => string | undefined;
  onSaved: (item: InventoryItem) => void;
  /** Loads the sheet again, for changes that touch more than one row. */
  onReload: () => void;
  /** The order the rows came in. Given with `onSort`, the Name, Location, Qty and Price headings become buttons. */
  sort?: ShelfSort;
  onSort?: (next: ShelfSort) => void;
  selectedIds: ReadonlySet<string>;
  filterTotal: number;
  onToggleSelected: (id: string) => void;
  onSelectPage: (ids: string[], selected: boolean) => void;
  onSelectFilter: () => void;
  onClearSelected: () => void;
  selectingFilter: boolean;
}) {
  /** A column heading: a sort button when the column can be sorted, plain text otherwise. */
  const heading = (label: string, key?: ShelfSort["key"]) => {
    if (!key || !sort || !onSort) return label;
    const active = sort.key === key;
    // First click sorts the natural way for the column; a second click turns it round.
    const natural = key === "name" || key === "location" ? "asc" : "desc";
    const next: ShelfSort = { key, dir: active ? (sort.dir === "asc" ? "desc" : "asc") : natural };
    return (
      <button
        type="button"
        onClick={() => onSort(next)}
        className={`inline-flex items-center gap-1 font-medium uppercase tracking-wide hover:text-slate-900 ${active ? "text-slate-900" : ""}`}
        title={`Sort by ${label.toLowerCase()}`}
      >
        {label}
        <span aria-hidden="true">{active ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </button>
    );
  };
  const sorted = (key: ShelfSort["key"]) => (sort?.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : sort && onSort ? "none" : undefined);
  const [visible, setVisible] = useState<Set<ColumnId>>(
    () => new Set(COLUMNS.map((column) => column.id)),
  );
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [rowNote, setRowNote] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [printing, setPrinting] = useState<string | null>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [fixing, setFixing] = useState<InventoryItem | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<{ item: InventoryItem; left: number; top: number } | null>(null);
  const [bulkNote, setBulkNote] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkLocation, setBulkLocation] = useState("");
  const [bulkCondition, setBulkCondition] = useState("");
  const [bulkFinish, setBulkFinish] = useState("");
  const [bulkNoteText, setBulkNoteText] = useState("");
  const [proposals, setProposals] = useState<Array<{ id: string; name: string; from: string; to: string | null }>>([]);

  useEffect(() => {
    if (!hovered) return;
    const clear = () => setHovered(null);
    window.addEventListener("scroll", clear, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", clear, { capture: true });
  }, [hovered]);

  function hoverRow(item: InventoryItem, row: HTMLTableRowElement) {
    const sheet = sheetRef.current?.getBoundingClientRect();
    if (!sheet) return;
    // The picture sits in the page margin left of the sheet; skip it when the margin is too narrow.
    const left = sheet.left - PREVIEW_WIDTH - 40;
    if (left < 8) {
      setHovered(null);
      return;
    }
    const rowRect = row.getBoundingClientRect();
    const top = Math.min(
      Math.max(8, rowRect.top + rowRect.height / 2 - PREVIEW_HEIGHT / 2),
      window.innerHeight - PREVIEW_HEIGHT - 48,
    );
    setHovered({ item, left, top });
  }

  function toggleColumn(id: ColumnId) {
    if (id === "name") return;
    setVisible((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** One DYMO QR sticker sheet for this row (one label per copy on hand). */
  async function printQrStickers(item: InventoryItem) {
    setPrinting(item.id);
    setRowError((current) => {
      const next = { ...current };
      delete next[item.id];
      return next;
    });
    setRowNote((current) => {
      const next = { ...current };
      delete next[item.id];
      return next;
    });
    try {
      const res = await adminFetch("/api/admin/inventory/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [item.id] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load the label");
      const labels = ((data.labels ?? []) as CardLabelV1[]).filter(
        (label) => label.inventoryItemId === item.id,
      );
      if (!labels.length) {
        throw new Error("No QR label for this card (needs a TCGplayer id, and stock on hand).");
      }
      const { buildCardLabelPdfV1 } = await import("@/lib/inventory/card-label-pdf");
      const blob = await buildCardLabelPdfV1(labels, { perCopy: true });
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
      const stickers = labels.reduce((n, label) => n + Math.max(1, label.copies), 0);
      setRowNote((current) => ({
        ...current,
        [item.id]: `${stickers} ${stickers === 1 ? "sticker" : "stickers"} ready. Print at 100% (actual size) to the LabelWriter.`,
      }));
    } catch (err) {
      setRowError((current) => ({
        ...current,
        [item.id]: err instanceof Error ? err.message : "Could not make the sticker",
      }));
    } finally {
      setPrinting(null);
    }
  }

  const selectedList = [...selectedIds];
  const pins = pinnedItems.filter((item) => selectedIds.has(item.id));
  const pinIds = new Set(pins.map((item) => item.id));
  const shown = [...pins, ...items.filter((item) => !pinIds.has(item.id))];
  const pageIds = items.map((item) => item.id);
  const pageAllSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));

  async function runBulk(body: Record<string, unknown>) {
    setBulkBusy(true);
    setBulkError(null);
    setBulkNote(null);
    try {
      const payload = { ids: selectedList, ...body };
      const ids = (payload.ids as string[]).filter(Boolean);
      const assignments = Array.isArray(payload.assignments)
        ? (payload.assignments as Array<{ id: string; shelfLocation: string }>)
        : null;
      const merged = {
        saved: 0,
        errors: [] as { error: string }[],
        proposals: [] as Array<{ id: string; name: string; from: string; to: string | null }>,
        unchanged: 0,
        unknown: 0,
      };
      for (let start = 0; start < ids.length; start += 400) {
        const slice = ids.slice(start, start + 400);
        const res = await adminFetch("/api/admin/inventory/sheet-bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload,
            ids: slice,
            assignments: assignments?.filter((row) => slice.includes(row.id)),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not update those cards");
        merged.saved += data.saved ?? 0;
        merged.errors.push(...(data.errors ?? []));
        merged.proposals.push(...(data.proposals ?? []));
        merged.unchanged += data.unchanged ?? 0;
        merged.unknown += data.unknown ?? 0;
      }
      return merged;
    } finally {
      setBulkBusy(false);
    }
  }

  async function printSelected() {
    if (!selectedList.length) return;
    setBulkBusy(true);
    setBulkError(null);
    setBulkNote(null);
    try {
      const labels: CardLabelV1[] = [];
      for (let start = 0; start < selectedList.length; start += 200) {
        const res = await adminFetch("/api/admin/inventory/labels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: selectedList.slice(start, start + 200) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not load the labels");
        labels.push(...((data.labels ?? []) as CardLabelV1[]));
      }
      if (!labels.length) throw new Error("None of the selected cards have a QR label and stock on hand.");
      const { buildCardLabelPdfV1 } = await import("@/lib/inventory/card-label-pdf");
      const blob = await buildCardLabelPdfV1(labels, { perCopy: true });
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
      const stickers = labels.reduce((n, label) => n + Math.max(1, label.copies), 0);
      setBulkNote(`${stickers} ${stickers === 1 ? "sticker" : "stickers"} ready. Print at 100% (actual size) to the LabelWriter.`);
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "Could not make the stickers");
    } finally {
      setBulkBusy(false);
    }
  }

  async function suggestLocations() {
    try {
      const data = await runBulk({ action: "suggest" });
      const rows = data?.proposals ?? [];
      setProposals(rows);
      if (!rows.length) {
        setBulkNote(
          `No new spots. ${data?.unchanged ?? 0} already match the price and color rule. ${data?.unknown ?? 0} still need a price or, for Magic, a color.`,
        );
      }
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "Could not suggest locations");
    }
  }

  async function applyEdit(edit: ShelfRowEdit) {
    try {
      const data = await runBulk({ action: "apply", edit });
      const failed = data?.errors?.length ?? 0;
      setBulkNote(`Updated ${data?.saved ?? 0}.${failed ? ` ${failed} could not be saved.` : ""}`);
      setProposals([]);
      onReload();
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "Could not update those cards");
    }
  }

  async function applySuggested() {
    const assignments = proposals
      .filter((row): row is { id: string; name: string; from: string; to: string } => Boolean(row.to))
      .map((row) => ({ id: row.id, shelfLocation: row.to }));
    if (!assignments.length) return;
    try {
      const data = await runBulk({
        action: "assign",
        ids: assignments.map((row) => row.id),
        assignments,
      });
      setBulkNote(`Filed ${data?.saved ?? 0} cards.`);
      setProposals([]);
      onReload();
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "Could not save the locations");
    }
  }

  async function removeSelected() {
    if (!selectedList.length) return;
    const ok = window.confirm(
      `Remove ${selectedList.length} ${selectedList.length === 1 ? "card" : "cards"} from inventory and Shopify? A card with no real sale is deleted. A card that was actually sold stays in the sales report and leaves the shelf.`,
    );
    if (!ok) return;
    try {
      const data = await runBulk({ action: "remove" });
      setBulkNote(`Removed ${data?.saved ?? 0}.`);
      setProposals([]);
      onClearSelected();
      onReload();
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "Could not remove those cards");
    }
  }

  async function save(item: InventoryItem, edit: ShelfRowEdit) {
    setSaving(item.id);
    setRowError((current) => {
      const next = { ...current };
      delete next[item.id];
      return next;
    });
    try {
      const res = await adminFetch(`/api/admin/inventory/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        body: JSON.stringify(edit),
      });
      const body = (await res.json()) as { item?: InventoryItem; error?: string };
      if (!res.ok || !body.item) throw new Error(body.error ?? "Could not save");
      onSaved(body.item);
    } catch (err) {
      setRowError((current) => ({
        ...current,
        [item.id]: err instanceof Error ? err.message : "Could not save",
      }));
    } finally {
      setSaving(null);
    }
  }

  const show = (id: ColumnId) => visible.has(id);

  return (
    <div className="mt-4 min-w-0 max-w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-xs font-medium text-slate-600">Columns</p>
        {COLUMNS.map((column) => (
          <label key={column.id} className="flex items-center gap-1 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={visible.has(column.id)}
              disabled={column.id === "name"}
              onChange={() => toggleColumn(column.id)}
            />
            {column.label}
          </label>
        ))}
      </div>
      <p className="mt-2 max-w-full text-xs leading-relaxed text-slate-500">
        Name, location, condition, in-store copies, online copies, price, and notes save on this
        inventory, and every change is kept in the card&apos;s history. In-store and online add up
        to the copies on the line. A card that was never split shows 0 in-store and all of its
        copies online. A top Commander card can show the same copies in both columns, because
        those copies sit on the shelf and also sell online. Search finds cards by name, location, or note. A checked card stays
        checked and moves to the top when you search another name, so Print QR, Remove, and the
        other buttons apply to the whole group. Print QR follows the order the cards were checked.
        Shopify checkout still charges the last exported
        price. This list starts with cards that are in stock. Empty rows stay out of it until
        the stock filter is set to empty rows. Edit fixes copies that were entered as the wrong
        card. QR reprints that card&apos;s stickers for the LabelWriter (one per copy on hand).
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-slate-700">{selectedList.length.toLocaleString()} selected</span>
        <span className="text-slate-500">Checked cards stay at the top when you search another name.</span>
        <button type="button" className="rounded border border-slate-200 px-2 py-1" onClick={() => onSelectPage(pageIds, !pageAllSelected)}>
          {pageAllSelected ? "Clear this page" : "Select this page"}
        </button>
        <button type="button" className="rounded border border-slate-200 px-2 py-1" disabled={selectingFilter} onClick={onSelectFilter}>
          {selectingFilter ? "Selecting…" : `Select all ${filterTotal.toLocaleString()} in this filter`}
        </button>
        {selectedList.length ? (
          <button type="button" className="rounded border border-slate-200 px-2 py-1" onClick={onClearSelected}>
            Clear selection
          </button>
        ) : null}
      </div>
      {selectedList.length ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <button type="button" className="rounded bg-[var(--accent)] px-2 py-1 font-semibold text-[var(--ink-900)] disabled:opacity-60" disabled={bulkBusy} onClick={() => void printSelected()}>
            Print QR
          </button>
          <button type="button" className="rounded border border-slate-200 px-2 py-1 disabled:opacity-60" disabled={bulkBusy} onClick={() => void suggestLocations()}>
            Suggest locations
          </button>
          <select aria-label="Location for the selection" className="rounded border border-slate-200 px-2 py-1" value={bulkLocation} onChange={(event) => setBulkLocation(event.target.value)}>
            <option value="">Set location…</option>
            {LOCATION_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.spots.map((spot) => (
                  <option key={spot} value={spot}>{locationOptionLabel(spot)}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <button type="button" className="rounded border border-slate-200 px-2 py-1 disabled:opacity-60" disabled={bulkBusy || !bulkLocation} onClick={() => void applyEdit({ shelfLocation: bulkLocation })}>
            Apply location
          </button>
          <select aria-label="Condition for the selection" className="rounded border border-slate-200 px-2 py-1" value={bulkCondition} onChange={(event) => setBulkCondition(event.target.value)}>
            <option value="">Condition…</option>
            {SHELF_CONDITIONS.map((row) => (
              <option key={row.condition} value={row.label}>{row.condition}</option>
            ))}
          </select>
          <button type="button" className="rounded border border-slate-200 px-2 py-1 disabled:opacity-60" disabled={bulkBusy || !bulkCondition} onClick={() => void applyEdit({ condition: bulkCondition })}>
            Apply condition
          </button>
          <select aria-label="Finish for the selection" className="rounded border border-slate-200 px-2 py-1" value={bulkFinish} onChange={(event) => setBulkFinish(event.target.value)}>
            <option value="">Finish…</option>
            {SHELF_FINISHES.map((id) => (
              <option key={id} value={id}>{SHELF_FINISH_LABELS[id]}</option>
            ))}
          </select>
          <button type="button" className="rounded border border-slate-200 px-2 py-1 disabled:opacity-60" disabled={bulkBusy || !bulkFinish} onClick={() => void applyEdit({ finish: bulkFinish as "nonfoil" | "foil" | "etched" })}>
            Apply finish
          </button>
          <input
            aria-label="Note for the selection"
            placeholder="Note"
            className="w-36 rounded border border-slate-200 px-2 py-1"
            value={bulkNoteText}
            onChange={(event) => setBulkNoteText(event.target.value)}
          />
          <button type="button" className="rounded border border-slate-200 px-2 py-1 disabled:opacity-60" disabled={bulkBusy} onClick={() => void applyEdit({ staffNote: bulkNoteText })}>
            Apply note
          </button>
          <button type="button" className="rounded border border-red-200 px-2 py-1 text-red-700 disabled:opacity-60" disabled={bulkBusy} onClick={() => void removeSelected()}>
            Remove
          </button>
        </div>
      ) : null}
      {bulkNote ? <p className="mt-2 text-xs text-emerald-700">{bulkNote}</p> : null}
      {bulkError ? <p className="mt-2 text-xs text-red-600">{bulkError}</p> : null}
      {proposals.length ? (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-slate-800">
          <p className="font-medium">{proposals.length.toLocaleString()} cards would move. Nothing is saved yet.</p>
          <ul className="mt-2 max-h-40 space-y-1 overflow-auto">
            {proposals.slice(0, 30).map((row) => (
              <li key={row.id}>{row.name}: {row.from || "No location"} → {row.to}</li>
            ))}
            {proposals.length > 30 ? <li>and {proposals.length - 30} more</li> : null}
          </ul>
          <button
            type="button"
            className="mt-2 rounded bg-[var(--accent)] px-2 py-1 font-semibold text-[var(--ink-900)] disabled:opacity-60"
            disabled={bulkBusy}
            onClick={() => void applySuggested()}
          >
            Save these locations
          </button>
        </div>
      ) : null}
      <div
        ref={sheetRef}
        onMouseLeave={() => setHovered(null)}
        className="mt-3 w-full max-w-full overflow-x-auto rounded-lg border border-slate-200"
      >
        <table className="w-max min-w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-2 py-2 font-medium">
                <input
                  type="checkbox"
                  aria-label={pageAllSelected ? "Clear this page" : "Select this page"}
                  checked={pageAllSelected}
                  onChange={() => onSelectPage(pageIds, !pageAllSelected)}
                />
              </th>
              <th className="px-2 py-2 font-medium">
                <span className="sr-only">Actions</span>
              </th>
              {show("image") ? <th className="px-2 py-2 font-medium">Image</th> : null}
              {show("name") ? <th className="px-2 py-2 font-medium" aria-sort={sorted("name")}>{heading("Name", "name")}</th> : null}
              {show("location") ? <th className="px-2 py-2 font-medium" aria-sort={sorted("location")}>{heading("Location", "location")}</th> : null}
              {show("set") ? <th className="px-2 py-2 font-medium">Set</th> : null}
              {show("number") ? <th className="px-2 py-2 font-medium">Number</th> : null}
              {show("finish") ? <th className="px-2 py-2 font-medium">Finish</th> : null}
              {show("condition") ? <th className="px-2 py-2 font-medium">Condition</th> : null}
              {show("instore") ? <th className="px-2 py-2 font-medium" title="Copies in the shop. The rest of the line is online.">In-store</th> : null}
              {show("online") ? (
                <th className="px-2 py-2 font-medium" title="Copies that can be bought online; the rest are in-store only">
                  Online
                </th>
              ) : null}
              {show("price") ? <th className="px-2 py-2 font-medium" aria-sort={sorted("price")}>{heading("Price", "price")}</th> : null}
              {show("notes") ? <th className="w-36 px-2 py-2 font-medium">Notes</th> : null}
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => {
              const qty = inventoryEffectiveQuantity(item);
              const online = inventoryOnlineQuantity(item);
              const inStore = inventoryInStoreQuantity(item);
              const condition = shelfConditionGrade(item);
              const finishKind = inferInventoryFinish(item);
              const finishValue =
                finishKind === "foil_etched" ? "etched" : finishKind === "nonfoil" || finishKind === "foil" ? finishKind : finishKind;
              const src = thumbSrc(item);
              const busy = saving === item.id;
              const location = item.shelfLocation?.trim() ?? "";
              const knownLocation = LOCATION_GROUPS.some((g) => g.spots.includes(location));
              const changes = item.changeLog ?? [];
              const lastChange = changes[changes.length - 1];
              const historyOpen = openHistory === item.id;
              return (
                <Fragment key={item.id}>
                <tr
                  className={`border-t border-slate-100 align-middle ${pinIds.has(item.id) ? "bg-amber-50" : ""}`}
                  onMouseEnter={(event) => hoverRow(item, event.currentTarget)}
                >
                  <td className="px-2 py-1.5">
                    <input
                      type="checkbox"
                      aria-label={`Select ${shelfCustomerName(item)}`}
                      checked={selectedIds.has(item.id)}
                      onChange={() => onToggleSelected(item.id)}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    {isCatalogImportItem(item) && qty > 0 ? (
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setFixing(fixing?.id === item.id ? null : item)}
                          className="rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          aria-expanded={fixing?.id === item.id}
                          title="Fix copies entered as the wrong card"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void printQrStickers(item)}
                          disabled={printing === item.id || busy}
                          className="rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                          title="Reprint QR stickers for this card (one per copy on hand)"
                        >
                          {printing === item.id ? "QR…" : "QR"}
                        </button>
                      </div>
                    ) : null}
                  </td>
                  {show("image") ? (
                    <td className="px-2 py-1.5">
                      {src && !broken.has(item.id) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={src}
                          alt=""
                          className="h-12 w-9 max-w-none rounded object-cover ring-1 ring-slate-200"
                          onError={() => setBroken((current) => new Set(current).add(item.id))}
                        />
                      ) : (
                        <div className="flex h-12 w-9 items-center justify-center rounded bg-slate-100 text-[9px] text-slate-400">
                          No img
                        </div>
                      )}
                    </td>
                  ) : null}
                  {show("name") ? (
                    <td className="min-w-56 px-2 py-1.5">
                      <DraftInput
                        ariaLabel={`Name for ${shelfCustomerName(item)}`}
                        value={shelfCustomerName(item)}
                        disabled={busy}
                        onCommit={(displayName) => void save(item, { displayName })}
                      />
                      {rowError[item.id] ? (
                        <p className="mt-0.5 text-[11px] text-red-600">{rowError[item.id]}</p>
                      ) : null}
                      {rowNote[item.id] ? (
                        <p className="mt-0.5 text-[11px] text-emerald-700" role="status">
                          {rowNote[item.id]}
                        </p>
                      ) : null}
                    </td>
                  ) : null}
                  {show("location") ? (
                    <td className="w-28 px-2 py-1.5">
                      <select
                        aria-label={`Location for ${shelfCustomerName(item)}`}
                        title={SHELF_CONTENTS_V1[location]?.label ?? location}
                        className="w-full rounded border border-transparent bg-transparent px-1 py-1 font-medium hover:border-slate-200 focus:border-indigo-400 focus:outline-none"
                        value={location}
                        disabled={busy}
                        onChange={(event) => void save(item, { shelfLocation: event.target.value })}
                      >
                        {!location ? <option value="">No location</option> : null}
                        {location && !knownLocation ? <option value={location}>{location}</option> : null}
                        {LOCATION_GROUPS.map((group) => (
                          <optgroup key={group.label} label={group.label}>
                            {group.spots.map((spot) => (
                              <option key={spot} value={spot}>
                                {locationOptionLabel(spot)}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      {item.suggestedLocation && item.suggestedLocation !== location ? (
                        <p className="mt-0.5 text-[11px] text-amber-500">
                          Price says {item.suggestedLocation}
                        </p>
                      ) : null}
                    </td>
                  ) : null}
                  {show("set") ? (
                    <td className="max-w-48 truncate px-2 py-1.5 text-slate-600">
                      {item.setName ?? item.productLine ?? "—"}
                    </td>
                  ) : null}
                  {show("number") ? (
                    <td className="px-2 py-1.5 tabular-nums text-slate-600">
                      {item.cardNumber ?? "—"}
                    </td>
                  ) : null}
                  {show("finish") ? (
                    <td className="min-w-28 px-2 py-1.5">
                      <select
                        aria-label={`Finish for ${shelfCustomerName(item)}`}
                        className="w-full rounded border border-transparent bg-transparent px-1 py-1 hover:border-slate-200 focus:border-indigo-400 focus:outline-none"
                        value={finishValue}
                        disabled={busy}
                        onChange={(event) => {
                          const finish = event.target.value;
                          if (finish !== "nonfoil" && finish !== "foil" && finish !== "etched") return;
                          void save(item, { finish });
                        }}
                      >
                        {finishValue !== "nonfoil" && finishValue !== "foil" && finishValue !== "etched" ? (
                          <option value={finishValue}>{inventoryFinishBadgeLabel(finishKind) ?? finishValue}</option>
                        ) : null}
                        {SHELF_FINISHES.map((id) => (
                          <option key={id} value={id}>
                            {SHELF_FINISH_LABELS[id]}
                          </option>
                        ))}
                      </select>
                    </td>
                  ) : null}
                  {show("condition") ? (
                    <td className="px-2 py-1.5">
                      <select
                        aria-label={`Condition for ${shelfCustomerName(item)}`}
                        className="w-full rounded border border-transparent bg-transparent px-1 py-1 hover:border-slate-200 focus:border-indigo-400 focus:outline-none"
                        title={condition}
                        value={condition}
                        disabled={busy}
                        onChange={(event) => void save(item, { condition: event.target.value })}
                      >
                        {condition &&
                        !SHELF_CONDITIONS.some((row) => row.label === condition) ? (
                          <option value={condition}>{shelfConditionShort(condition)}</option>
                        ) : null}
                        {SHELF_CONDITIONS.map((row) => (
                          <option key={row.condition} value={row.label}>
                            {row.condition}
                          </option>
                        ))}
                      </select>
                    </td>
                  ) : null}
                  {show("instore") ? (
                    <td className="w-16 px-2 py-1.5">
                      <DraftInput
                        ariaLabel={`In-store copies of ${shelfCustomerName(item)}`}
                        value={String(inStore)}
                        inputMode="numeric"
                        disabled={busy}
                        onCommit={(raw) => {
                          const inStoreQuantity = Number(raw);
                          if (!raw.trim() || !Number.isInteger(inStoreQuantity)) return;
                          void save(item, { inStoreQuantity });
                        }}
                      />
                    </td>
                  ) : null}
                  {show("online") ? (
                    <td className="w-16 px-2 py-1.5">
                      <DraftInput
                        ariaLabel={`Online copies of ${shelfCustomerName(item)}`}
                        value={String(online)}
                        inputMode="numeric"
                        disabled={busy}
                        onCommit={(raw) => {
                          const onlineQuantity = Number(raw);
                          if (!raw.trim() || !Number.isInteger(onlineQuantity)) return;
                          void save(item, { onlineQuantity });
                        }}
                      />
                    </td>
                  ) : null}
                  {show("price") ? (
                    <td className="w-36 px-2 py-1.5">
                      <DraftInput
                        ariaLabel={`Price for ${shelfCustomerName(item)}`}
                        value={item.listPrice != null ? item.listPrice.toFixed(2) : ""}
                        inputMode="decimal"
                        disabled={busy}
                        onCommit={(raw) => {
                          const listPrice = Number(raw);
                          if (!raw.trim() || !Number.isFinite(listPrice)) return;
                          void save(item, { listPrice });
                        }}
                      />
                      <label className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                        <input
                          type="checkbox"
                          checked={item.priceLocked === true}
                          disabled={busy}
                          onChange={(event) => void save(item, { priceLocked: event.target.checked })}
                          aria-label={`Lock price for ${shelfCustomerName(item)}`}
                        />
                        Lock
                      </label>
                    </td>
                  ) : null}
                  {show("notes") ? (
                    <td className="w-36 px-2 py-1.5">
                      <DraftInput
                        ariaLabel={`Notes for ${shelfCustomerName(item)}`}
                        value={item.staffNote ?? ""}
                        placeholder="Add a note…"
                        disabled={busy}
                        onCommit={(staffNote) => void save(item, { staffNote })}
                      />
                      {lastChange ? (
                        <button
                          type="button"
                          onClick={() => setOpenHistory(historyOpen ? null : item.id)}
                          className="mt-0.5 block max-w-64 truncate text-left text-[11px] text-slate-500 hover:text-slate-800"
                          title="Show every change"
                        >
                          {[changeDate(lastChange.at), lastChange.by, describeShelfChange(lastChange)].filter(Boolean).join(" · ")}
                          {changes.length > 1 ? ` (+${changes.length - 1})` : ""}
                        </button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
                {fixing?.id === item.id ? (
                  <tr className="bg-slate-50">
                    <td colSpan={COLUMNS.length + 2} className="px-4 py-2">
                      <FixCopiesPanel
                        item={fixing}
                        imageSrc={thumbSrc(fixing)}
                        onClose={(changed) => {
                          setFixing(null);
                          if (changed) onReload();
                        }}
                      />
                    </td>
                  </tr>
                ) : null}
                {historyOpen ? (
                  <tr className="bg-slate-50">
                    <td colSpan={COLUMNS.length + 2} className="px-4 py-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Change history · {shelfCustomerName(item)}
                      </p>
                      <ul className="mt-1 space-y-0.5 text-xs text-slate-700">
                        {[...changes].reverse().map((c, idx) => (
                          <li key={`${c.at}-${c.field}-${idx}`}>
                            <span className="tabular-nums text-slate-500">{changeDate(c.at)}</span>
                            {c.by ? <span className="text-slate-600"> · {c.by}</span> : null} · {describeShelfChange(c)}
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {hovered ? <RowPreview key={hovered.item.id} item={hovered.item} src={thumbSrc(hovered.item)} left={hovered.left} top={hovered.top} /> : null}
    </div>
  );
}

function RowPreview({ item, src, left, top }: { item: InventoryItem; src?: string; left: number; top: number }) {
  const [broken, setBroken] = useState(false);
  const detail = [item.setName, item.cardNumber ? `#${item.cardNumber}` : null].filter(Boolean).join(" ");
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed z-40 rounded-xl bg-white p-2 shadow-lg ring-1 ring-slate-200"
      style={{ left, top, width: PREVIEW_WIDTH }}
    >
      {src && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          onError={() => setBroken(true)}
          className="w-full max-w-none rounded-lg object-cover"
          style={{ height: PREVIEW_HEIGHT - 64 }}
        />
      ) : (
        <div
          className="flex w-full items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-500"
          style={{ height: PREVIEW_HEIGHT - 64 }}
        >
          No picture
        </div>
      )}
      <p className="mt-1.5 truncate text-xs font-medium text-slate-800">{shelfCustomerName(item)}</p>
      {detail ? <p className="truncate text-[11px] text-slate-500">{detail}</p> : null}
    </div>
  );
}

function DraftInput({
  value,
  ariaLabel,
  disabled,
  inputMode,
  placeholder,
  onCommit,
}: {
  value: string;
  ariaLabel: string;
  disabled?: boolean;
  inputMode?: "text" | "numeric" | "decimal";
  placeholder?: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const skip = useRef(false);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <input
      aria-label={ariaLabel}
      className="w-full rounded border border-transparent bg-transparent px-1 py-1 hover:border-slate-200 focus:border-indigo-400 focus:outline-none disabled:opacity-60"
      value={draft}
      inputMode={inputMode}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (skip.current) {
          skip.current = false;
          return;
        }
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(value);
          skip.current = true;
          event.currentTarget.blur();
        }
      }}
    />
  );
}
