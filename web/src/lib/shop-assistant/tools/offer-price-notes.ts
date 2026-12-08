import type { OfferPriceNote } from "../../types";
import type { ShopAnswer, ShopArgsResult } from "../types";

export const OFFER_PRICE_NOTES_MAX_ROWS = 100;

export function readOfferPriceNoteArgs(raw: unknown): ShopArgsResult<{ orderNumber?: string }> {
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const orderNumber = typeof body.orderNumber === "string" ? body.orderNumber.trim() : "";
  return { ok: true, args: orderNumber ? { orderNumber } : {} };
}

function money(value: number | null): string {
  return value == null ? "" : `$${value.toFixed(2)}`;
}

/** Every saved price note, newest first. A note is never left out because someone asked to drop it. */
export function offerPriceNotesAnswer(
  notes: ReadonlyArray<OfferPriceNote>,
  args: { orderNumber?: string },
  now: Date,
): ShopAnswer {
  const wanted = args.orderNumber?.trim().toLowerCase();
  const matched = notes.filter((note) => !wanted || note.orderNumber.toLowerCase() === wanted);
  const shown = matched.slice(0, OFFER_PRICE_NOTES_MAX_ROWS);
  const title = wanted ? `Price notes for ${args.orderNumber}` : "Price notes";
  if (!shown.length) {
    return {
      title,
      lines: [wanted ? "No price notes on that order." : "No one has overridden a price yet."],
      asOf: now.toISOString(),
    };
  }
  return {
    title,
    lines: [
      `${matched.length} price note${matched.length === 1 ? "" : "s"}. Each one stays, with the name of the person who changed the price.`,
    ],
    columns: ["When", "Who", "Order", "Card", "Cash", "Credit", "Note"],
    rows: shown.map((note) => [
      note.createdAt.slice(0, 16).replace("T", " "),
      note.authorName,
      note.orderNumber,
      note.cardName ?? "",
      money(note.cash),
      money(note.credit),
      note.note,
    ]),
    note:
      "These notes cannot be erased." +
      (matched.length > shown.length ? ` Showing the newest ${shown.length} of ${matched.length}.` : ""),
    asOf: now.toISOString(),
  };
}
