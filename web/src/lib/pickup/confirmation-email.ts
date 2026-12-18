import { getAdminFirestore } from "../firebase/admin";
import { sendEmail } from "../processing/notifications";
import type { PickupReservation, StoreSettings } from "../types";

export const LODGE_STORE_ID = "the-game-lodge";
const DEFAULT_SUPPORT = "support@thegamelodge.store";

/** Only single mailbox addresses, never a display name or recipient list. */
export function singleMailbox(raw: unknown): string | undefined {
  if (typeof raw !== "string" || /[\r\n]/.test(raw)) return;
  const address = raw.trim();
  if (address.length > 254 || !/^[a-z0-9_+%.'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address)) return;
  return address;
}

/** Server-maintained routing keyed by immutable store ID, never a public slug. */
export function pickupSupportNotifyEmail(storeId: string): string | undefined {
  if (!storeId) return;
  if (storeId === LODGE_STORE_ID) {
    return singleMailbox(
      process.env.PICKUP_ORDER_NOTIFY_EMAIL?.trim() ||
      process.env.STORE_SUPPORT_EMAIL?.trim() ||
      DEFAULT_SUPPORT,
    );
  }
  const raw = process.env.PICKUP_NOTIFY_EMAILS_JSON;
  if (!raw) return;
  try {
    const inboxes = JSON.parse(raw);
    if (inboxes && typeof inboxes === "object" && !Array.isArray(inboxes)
        && Object.prototype.hasOwnProperty.call(inboxes, storeId)) {
      return singleMailbox(inboxes[storeId]);
    }
  } catch {
    // A malformed map must never route a customer's details to another shop.
    return;
  }
}

/** A verified owner inbox is valid only for this shop and its current login address. */
export async function resolvedShopInbox(storeId:string,ownerEmail?:string){
 const managed=pickupSupportNotifyEmail(storeId);
 const address=singleMailbox(ownerEmail)?.toLowerCase();
 if(managed||storeId===LODGE_STORE_ID||!address||!storeId)return managed;
 try{
 const db=getAdminFirestore();
 if(!db)return;
 const receipt=await db.collection("shopInboxVerification").doc(storeId).get();
 if(receipt.get("verified")===address)return address;
 }catch{ return; }
}

/** The generic sender logs mock success when unconfigured. Do not record that as delivery. */
export async function sendShopMail(payload: Parameters<typeof sendEmail>[0]): Promise<boolean> {
  if (!process.env.RESEND_API_KEY?.trim() || !singleMailbox(payload.to)) return false;
  try {
    return await sendEmail(payload);
  } catch {
    // Keep each recipient independent and exclude message contents from logs.
    return false;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function lineList(
  lines: Array<{ displayName: string; quantity: number; unitPrice: number }>,
): string {
  return lines
    .map(
      (l) =>
        `<li>${escapeHtml(l.displayName)} × ${l.quantity} — $${(l.unitPrice * l.quantity).toFixed(2)}</li>`,
    )
    .join("");
}

function contactBlock(input: {
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
}): string {
  const name = input.customerName.trim() || "Not provided";
  const email = input.customerEmail?.trim() || "Not provided";
  const phone = input.customerPhone?.trim() || "Not provided";
  return `<p><strong>Customer</strong><br/>
Name: ${escapeHtml(name)}<br/>
Email: ${escapeHtml(email)}<br/>
Phone: ${escapeHtml(phone)}</p>`;
}

/** Confirmation for an in-store pickup order (customer + store inbox). */
export async function confirmPickup(
  store: Pick<StoreSettings, "id" | "storeName"> & {ownerEmail?:string},
  reservation: PickupReservation,
  paid: boolean,
  send: typeof sendEmail = sendShopMail,
): Promise<PickupReservation> {
  if (!store.id || store.id !== reservation.storeId || reservation.confirmationEmailSentAt) return reservation;
  const support = await resolvedShopInbox(store.id,store.ownerEmail);
  const input = {
    ...reservation,
    orderName: reservation.draftOrderName,
    storeName: store.storeName.trim() || (store.id === LODGE_STORE_ID ? "The Game Lodge" : "your store"),
    paid,
  };
  const who = input.customerName.trim() || "there";
  const payLine = input.payOnline
    ? input.paid
      ? `<p>Payment received online. Your order is <strong>unfulfilled</strong> — we will have it ready for pickup at the shop.</p>`
      : `<p>Complete payment with the link you were given. Once paid, pick up at the shop.</p>`
    : `<p>Pay at the counter when you pick up. Held until ${
        input.reserveUntil
          ? escapeHtml(
              new Date(input.reserveUntil).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              }),
            )
          : "the hold date"
      }.</p>`;

  const orderBody = `<p>Your in-store pickup order at <strong>${escapeHtml(input.storeName)}</strong> is confirmed.</p>
<p>Order number: <strong>${escapeHtml(input.orderName)}</strong></p>
${payLine}
<ul>${lineList(input.lines)}</ul>
<p>Subtotal: <strong>$${input.subtotal.toFixed(2)}</strong></p>`;

  const customerHtml = `<p>Hi ${escapeHtml(who)},</p>
${orderBody}
<p>— ${escapeHtml(input.storeName)}</p>`;

  const supportHtml = `<p>Store copy of pickup confirmation.</p>
${contactBlock(input)}
${orderBody}
<p>— ${escapeHtml(input.storeName)}</p>`;

  const subject = `Pickup order ${input.orderName} — ${input.storeName}`;

  const previous = reservation.confirmationDelivery;
  async function deliver(
    alreadySent: boolean,
    to: string | undefined,
    title: string,
    html: string,
  ) {
    if (alreadySent) return "sent" as const;
    if (!to) return "unconfigured" as const;
    try {
      if (await send({ to, subject: title, html })) return "sent" as const;
    } catch {
      // Failure of either transport must not suppress the other recipient.
    }
    return "failed" as const;
  }
  const [customer, staff] = await Promise.all([
    input.customerEmail?.trim()
      ? deliver(previous?.customer === "sent", singleMailbox(input.customerEmail), subject, customerHtml)
      : "not_requested" as const,
    deliver(previous?.staff === "sent", support, `[Store] ${subject}`, supportHtml),
  ]);
  const now = new Date().toISOString();
  const complete = staff === "sent" && (customer === "sent" || customer === "not_requested");
  return {
    ...reservation,
    confirmationDelivery: { customer, staff },
    ...(complete ? { confirmationEmailSentAt: now } : {}),
    updatedAt: now,
  };
}
