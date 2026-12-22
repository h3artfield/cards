import { sendShopMail, singleMailbox } from "./confirmation-email";
import { pickupLineKey, pickupLinesSoldElsewhere } from "./shelf-locations";
import type { InventoryItem, PickupMissingNote, PickupReservation, StoreSettings } from "../types";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function storeName(store: Pick<StoreSettings, "id" | "storeName">): string {
  return store.storeName.trim() || (store.id === "the-game-lodge" ? "The Game Lodge" : "your store");
}

/** Cards that were on the pickup and are not in the bag. */
export function pickupCardsLeftOff(
  reservation: PickupReservation,
  missingNotes: PickupMissingNote[],
  inventory: Pick<InventoryItem, "id" | "storeId" | "quantity" | "soldAt" | "soldOrderId" | "soldChannel">[],
): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed || seen.has(trimmed.toLowerCase())) return;
    seen.add(trimmed.toLowerCase());
    names.push(trimmed);
  };
  for (const note of missingNotes) {
    if (note.orderId === reservation.id) add(note.cardName);
  }
  const sold = pickupLinesSoldElsewhere([reservation], inventory, reservation.storeId);
  for (const line of reservation.lines) {
    if (sold[pickupLineKey(reservation.id, line.inventoryItemId)]) add(line.displayName);
  }
  return names;
}

export function pickupReadyEmail(input: {
  reservation: PickupReservation;
  storeName: string;
  leftOff: string[];
}): { subject: string; html: string } {
  const who = input.reservation.customerName.trim() || "there";
  const order = input.reservation.draftOrderName.trim() || "your order";
  const ready = input.reservation.lines
    .filter((line) => !input.leftOff.some((name) => name.toLowerCase() === line.displayName.trim().toLowerCase()))
    .map((line) => `<li>${escapeHtml(line.displayName)}${line.quantity > 1 ? ` × ${line.quantity}` : ""}</li>`)
    .join("");
  const missing = input.leftOff.length
    ? `<p>These cards are not in the order:</p><ul>${input.leftOff.map((name) => `<li>${escapeHtml(name)}</li>`).join("")}</ul>`
    : "";
  return {
    subject: `Your order ${order} is ready — ${input.storeName}`,
    html: `<p>Hi ${escapeHtml(who)},</p>
<p>Your order <strong>${escapeHtml(order)}</strong> at <strong>${escapeHtml(input.storeName)}</strong> is ready for pickup.</p>
${ready ? `<p>These cards are ready:</p><ul>${ready}</ul>` : ""}
${missing}
<p>— ${escapeHtml(input.storeName)}</p>`,
  };
}

export function pickupNoteEmail(input: {
  reservation: PickupReservation;
  storeName: string;
  message: string;
}): { subject: string; html: string } {
  const who = input.reservation.customerName.trim() || "there";
  const order = input.reservation.draftOrderName.trim() || "your order";
  const body = escapeHtml(input.message.trim()).replace(/\n/g, "<br/>");
  return {
    subject: `About your order ${order} — ${input.storeName}`,
    html: `<p>Hi ${escapeHtml(who)},</p>
<p>${body}</p>
<p>Order <strong>${escapeHtml(order)}</strong></p>
<p>— ${escapeHtml(input.storeName)}</p>`,
  };
}

export async function sendPickupCustomerMail(
  store: Pick<StoreSettings, "id" | "storeName">,
  reservation: PickupReservation,
  mail: { subject: string; html: string },
  send: typeof sendShopMail = sendShopMail,
): Promise<void> {
  const to = singleMailbox(reservation.customerEmail);
  if (!to) throw new Error("This order has no customer email.");
  const sent = await send({ to, subject: mail.subject, html: mail.html });
  if (!sent) throw new Error("The email was not sent.");
}

export function pickupMailStoreName(store: Pick<StoreSettings, "id" | "storeName">): string {
  return storeName(store);
}
