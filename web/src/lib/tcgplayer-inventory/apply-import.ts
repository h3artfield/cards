import type { InventoryItem } from "../types";
import {
  inventoryEffectiveQuantity,
  inventoryEffectiveStatus,
  isTcgplayerImportItem,
} from "../inventory/status";
import {
  assessTcgplayerWithdrawalRisk,
  TcgplayerImportWithdrawalBlockedError,
} from "./import-guard";
import {
  addCsvToInventoryItem,
  buildTcgplayerImportPreview,
  inventoryItemFromCsvRow,
  mergeCsvIntoInventoryItem,
} from "./import-preview";
import type { TcgplayerImportApplyResult, TcgplayerImportMode } from "./types";
import { decideNewInventoryMatch, stockRowFromInventory } from "../collectible-variant/match-new-stock";

function stock(item: InventoryItem | undefined): { total: number; inStore: number } {
  if (!item || inventoryEffectiveStatus(item) === "withdrawn" || inventoryEffectiveStatus(item) === "sold") {
    return { total: 0, inStore: 0 };
  }
  const total = inventoryEffectiveQuantity(item);
  return { total, inStore: item.quantityInStore != null ? Math.min(total, item.quantityInStore) : total };
}

/** Stamps the copies this import put on the shelf, so only those need new labels. */
function withAddedCopies(
  before: InventoryItem | undefined,
  after: InventoryItem,
  now: string,
  ordinal: number,
): InventoryItem {
  const was = stock(before);
  const is = stock(after);
  const added = Math.max(0, is.total - was.total);
  if (!added) return after;
  return {
    ...after,
    lastImportBatchAt: now,
    lastImportAddedQuantity: added,
    lastImportAddedInStore: Math.min(added, Math.max(0, is.inStore - was.inStore)),
    lastImportOrdinal: ordinal,
  };
}

export function applyTcgplayerInventoryImport(input: {
  csvText: string;
  storeId: string;
  existingInventory: InventoryItem[];
  skipConflicts?: boolean;
  /** Operator acknowledged a mass withdrawal after reviewing the preview. */
  confirmLargeWithdrawal?: boolean;
  mode?: TcgplayerImportMode;
}): TcgplayerImportApplyResult {
  const mode = input.mode ?? "replace";
  const preview = buildTcgplayerImportPreview(
    input.csvText,
    input.existingInventory,
    mode,
  );

  if (mode === "replace") {
    const risk = assessTcgplayerWithdrawalRisk(preview);
    if (risk.requiresConfirmation && !input.confirmLargeWithdrawal) {
      throw new TcgplayerImportWithdrawalBlockedError(risk);
    }
  }
  const now = new Date().toISOString();
  const byId = new Map(input.existingInventory.map((i) => [i.id, i]));
  const saved: InventoryItem[] = [];
  let created = 0;
  let updated = 0;
  let withdrawn = 0;
  let skipped = 0;
  let conflicts = 0;
  const rowOutcomes: TcgplayerImportApplyResult["rowOutcomes"] = [];

  for (let index = 0; index < preview.rows.length; index += 1) {
    const row = preview.rows[index]!;
    if (row.action === "unchanged") {
      skipped += 1;
      rowOutcomes.push({
        tcgplayerProductId: row.csvRow.tcgplayerProductId,
        condition: row.csvRow.condition,
        action: "skipped",
        inventoryId: row.inventoryItemId,
      });
      continue;
    }
    if (row.action === "conflict") {
      conflicts += 1;
      rowOutcomes.push({
        tcgplayerProductId: row.csvRow.tcgplayerProductId,
        condition: row.csvRow.condition,
        action: "conflict",
        inventoryId: row.inventoryItemId,
        reason: row.message,
      });
      if (input.skipConflicts) continue;
      continue;
    }

    if (row.action === "create") {
      const item = inventoryItemFromCsvRow(row.csvRow, input.storeId, now);
      const decision = decideNewInventoryMatch({
        storeId: input.storeId,
        cardLinkKey: item.cardLinkKey ?? "",
        providerProductId: row.csvRow.tcgplayerProductId,
        setCode: row.csvRow.setName,
        collectorNumber: row.csvRow.number,
        displayName: `${row.csvRow.productName} ${row.csvRow.condition}`,
        rows: [...byId.values()].map(stockRowFromInventory),
      });
      if (decision.action === "staff") {
        conflicts += 1;
        rowOutcomes.push({
          tcgplayerProductId: row.csvRow.tcgplayerProductId,
          condition: row.csvRow.condition,
          action: "conflict",
          reason: decision.reason,
        });
        continue;
      }
      if (decision.action === "increase") {
        const existing = byId.get(decision.inventoryId);
        if (existing) {
          const next = withAddedCopies(existing, addCsvToInventoryItem(existing, row.csvRow, now), now, index);
          saved.push(next);
          byId.set(next.id, next);
          updated += 1;
          rowOutcomes.push({
            tcgplayerProductId: row.csvRow.tcgplayerProductId,
            condition: row.csvRow.condition,
            action: "increased",
            inventoryId: next.id,
            reason: decision.reason,
          });
          continue;
        }
      }
      const createdItem = withAddedCopies(undefined, item, now, index);
      saved.push(createdItem);
      byId.set(createdItem.id, createdItem);
      created += 1;
      rowOutcomes.push({
        tcgplayerProductId: row.csvRow.tcgplayerProductId,
        condition: row.csvRow.condition,
        action: "created",
        inventoryId: createdItem.id,
      });
      continue;
    }

    const existing = row.inventoryItemId
      ? byId.get(row.inventoryItemId)
      : undefined;
    if (!existing) {
      skipped += 1;
      continue;
    }

    if (row.action === "withdraw") {
      const next: InventoryItem = {
        ...existing,
        quantity: 0,
        status: "withdrawn",
        lastTcgplayerImportAt: now,
      };
      saved.push(next);
      byId.set(next.id, next);
      withdrawn += 1;
      continue;
    }

    if (row.action === "update") {
      const decision = decideNewInventoryMatch({
        storeId: input.storeId,
        cardLinkKey: existing.cardLinkKey ?? "",
        condition: existing.condition,
        providerProductId: row.csvRow.tcgplayerProductId,
        setCode: row.csvRow.setName,
        collectorNumber: row.csvRow.number,
        displayName: `${row.csvRow.productName} ${row.csvRow.condition}`,
        rows: [...byId.values()].map(stockRowFromInventory),
      });
      if (decision.action === "staff") {
        conflicts += 1;
        rowOutcomes.push({
          tcgplayerProductId: row.csvRow.tcgplayerProductId,
          condition: row.csvRow.condition,
          action: "conflict",
          inventoryId: existing.id,
          reason: decision.reason,
        });
        continue;
      }
      const next = withAddedCopies(
        existing,
        mode === "add"
          ? addCsvToInventoryItem(existing, row.csvRow, now)
          : mergeCsvIntoInventoryItem(existing, row.csvRow, now),
        now,
        index,
      );
      saved.push(next);
      byId.set(next.id, next);
      updated += 1;
      rowOutcomes.push({
        tcgplayerProductId: row.csvRow.tcgplayerProductId,
        condition: row.csvRow.condition,
        action: "updated",
        inventoryId: next.id,
      });
    }
  }

  for (const missing of preview.missingFromCsv) {
    if (missing.action === "conflict") {
      conflicts += 1;
      if (input.skipConflicts) continue;
      continue;
    }
    const existing = byId.get(missing.inventoryItemId);
    if (!existing || !isTcgplayerImportItem(existing) || existing.status === "sold") {
      continue;
    }
    const next: InventoryItem = {
      ...existing,
      quantity: 0,
      status: "withdrawn",
      lastTcgplayerImportAt: now,
    };
    saved.push(next);
    byId.set(next.id, next);
    withdrawn += 1;
  }

  return {
    mode,
    unitsAdded: preview.unitsAdded,
    created,
    updated,
    withdrawn,
    skipped,
    conflicts,
    csvRowCount: preview.parsedCount,
    csvProductLines: preview.csvProductLines,
    outOfScopeRows: preview.outOfScopeRows,
    items: saved,
    rowOutcomes,
  };
}

export { buildTcgplayerImportPreview } from "./import-preview";
