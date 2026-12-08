import type { InventoryRemovalNote } from "../../types";
import type { ShopAnswer, ShopArgsResult } from "../types";

export const INVENTORY_REMOVALS_MAX_ROWS = 200;

export function readInventoryRemovalArgs(raw: unknown): ShopArgsResult<{ orderNumber?: string }> {
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const orderNumber = typeof body.orderNumber === "string" ? body.orderNumber.trim() : "";
  return { ok: true, args: orderNumber ? { orderNumber } : {} };
}

function cardLabel(note: InventoryRemovalNote): string {
  const where = [note.setName, note.cardNumber ? `#${note.cardNumber}` : ""].filter(Boolean).join(" ");
  return where ? `${note.cardName} (${where})` : note.cardName;
}

/** Every copy a clerk removed from inventory off a pickup, newest first. A record is never dropped because someone asked. */
export function inventoryRemovalsAnswer(
  notes: ReadonlyArray<InventoryRemovalNote>,
  args: { orderNumber?: string },
  now: Date,
): ShopAnswer {
  const wanted = args.orderNumber?.trim().toLowerCase();
  const matched = notes.filter((note) => !wanted || note.orderNumber.toLowerCase() === wanted);
  const shown = matched.slice(0, INVENTORY_REMOVALS_MAX_ROWS);
  const title = wanted ? `Inventory removals for ${args.orderNumber}` : "Cards removed from inventory";
  if (!shown.length) {
    return {
      title,
      lines: [
        wanted
          ? "No card was removed from inventory on that order."
          : "No card has been removed from inventory off a pickup yet.",
      ],
      asOf: now.toISOString(),
    };
  }
  return {
    title,
    lines: [
      `${matched.length} removal${matched.length === 1 ? "" : "s"}. Each one stays, with the date, the card, and the name of the person who removed it.`,
    ],
    columns: ["When", "Who", "Order", "Card", "What happened"],
    rows: shown.map((note) => [
      note.createdAt.slice(0, 16).replace("T", " "),
      note.authorName,
      note.orderNumber,
      cardLabel(note),
      note.alreadyGone ? "Already gone" : "Taken out of inventory",
    ]),
    note:
      "These records cannot be erased." +
      (matched.length > shown.length ? ` Showing the newest ${shown.length} of ${matched.length}.` : ""),
    asOf: now.toISOString(),
  };
}
