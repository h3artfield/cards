import type { InventoryItem, ShopTicketLine } from "../types";
import { inferInventoryFinish, type InventoryFinishSource } from "../inventory/inventory-finish-v1";
import { shelfConditionLabel } from "../inventory/shelf-row-edit";

/**
 * The finish a ticket line and a sale record carry: the three choices of the Add cards form. A foil and a
 * non-foil of one card are different things to sell, so the line says which it was at the time, whatever
 * happens to the inventory row afterwards.
 */
export const LINE_FINISHES = ["nonfoil", "foil", "etched"] as const;
export type LineFinish = (typeof LINE_FINISHES)[number];

export const LINE_FINISH_LABELS: Record<LineFinish, string> = { nonfoil: "Non-foil", foil: "Foil", etched: "Etched foil" };

const CONDITION_MAX_CHARS = 60;

export function readLineFinish(value: unknown): LineFinish | undefined {
  return typeof value === "string" && (LINE_FINISHES as readonly string[]).includes(value) ? (value as LineFinish) : undefined;
}

export function readLineCondition(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim().slice(0, CONDITION_MAX_CHARS);
  return text || undefined;
}

/**
 * The finish of an inventory row. Inventory rows hold no finish field; it is read from the row's condition and
 * name text, the way the shelf and the register already do. Every special foil treatment counts as "foil".
 */
export function lineFinishOf(item: InventoryFinishSource): LineFinish {
  const kind = inferInventoryFinish(item);
  if (kind === "nonfoil") return "nonfoil";
  return kind === "foil_etched" ? "etched" : "foil";
}

/** What a new ticket line records about the card besides its name: the shelf's condition text and the finish. */
export function lineDetailsOf(item: InventoryItem): Pick<ShopTicketLine, "condition" | "finish"> {
  return { condition: readLineCondition(shelfConditionLabel(item)), finish: lineFinishOf(item) };
}

/**
 * The small print under a line's name: "Near Mint · Foil". The finish word is left out when the condition
 * text already says it ("Near Mint Foil"), and a non-foil says nothing. A line from before these fields
 * existed gives an empty string.
 */
export function lineDetailWords(line: { condition?: string; finish?: string }): string {
  const condition = readLineCondition(line.condition);
  const finish = readLineFinish(line.finish);
  const parts = [condition];
  if (finish && finish !== "nonfoil") {
    const said = finish === "etched" ? /etched/i.test(condition ?? "") : /foil/i.test(condition ?? "");
    if (!said) parts.push(LINE_FINISH_LABELS[finish]);
  }
  return parts.filter(Boolean).join(" · ");
}
