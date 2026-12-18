import { LODGE_STORE_ID, pickupSupportNotifyEmail, singleMailbox, resolvedShopInbox, sendShopMail } from "@/lib/pickup/confirmation-email";
import type { CollectionCard, Customer } from "@/lib/types";
import { sellOfferSummary, type SellOfferQuote } from "./sell-offer";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const CONDITION_LABEL: Record<string, string> = {
  NM: "Near Mint",
  LP: "Lightly Played",
  MP: "Moderately Played",
  HP: "Heavily Played",
  DMG: "Damaged",
};

function cardLine(card: CollectionCard): string {
  const qty = Math.max(1, Math.floor(card.quantity ?? 1));
  const set = card.setName?.trim();
  const number = card.cardNumber?.trim();
  const detail = [set, number ? `#${number}` : null].filter(Boolean).join(" ");
  const name = `${qty > 1 ? `${qty}× ` : ""}${card.displayName}`;
  const titled = detail ? `${name} (${detail})` : name;
  const condition = card.conditionEstimate
    ? CONDITION_LABEL[card.conditionEstimate]
    : undefined;
  return condition ? `${titled} · ${condition}` : titled;
}

export function sellDropOffCardLines(cards: CollectionCard[]): string[] {
  return cards.map(cardLine);
}

function uniqueEmails(emails: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const email of emails) {
    const trimmed = email?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

/** Keep the legacy owner copy for the Lodge. New shops receive only their approved inbox. */
export function sellDropOffStoreRecipients(storeId: string, ownerEmail?: string): string[] {
  return uniqueEmails([
    pickupSupportNotifyEmail(storeId),
    storeId === LODGE_STORE_ID ? singleMailbox(ownerEmail) : undefined,
  ]);
}

async function verifiedRecipients(input:{storeId:string;ownerEmail?:string}){
 const recipients=sellDropOffStoreRecipients(input.storeId,input.ownerEmail);
 if(recipients.length)return recipients;
 const verified=await resolvedShopInbox(input.storeId,input.ownerEmail);
 return verified?[verified]:[];
}

export function sellOfferEmailHtml(quote: SellOfferQuote): string {
  return `<p>${escapeHtml(sellOfferSummary(quote))}</p>`;
}

export async function sendSellDropOffEmails(input: {
  storeId: string;
  storeName: string;
  ownerEmail?: string;
  customer: Customer;
  whenLabel: string;
  cards: CollectionCard[];
  quote?: SellOfferQuote;
}): Promise<{ customerSent: boolean; storeSent: boolean }> {
  const who = `${input.customer.firstName} ${input.customer.lastName}`.trim() || "there";
  const lines = sellDropOffCardLines(input.cards)
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join("");
  const subject = `Card drop-off ${input.whenLabel} — ${input.storeName}`;
  const list = `<ul>${lines}</ul>`;
  const offer = input.quote ? sellOfferEmailHtml(input.quote) : "";

  const customerHtml = `<p>Hi ${escapeHtml(who)},</p>
<p>You're set to bring these cards to <strong>${escapeHtml(input.storeName)}</strong> on <strong>${escapeHtml(input.whenLabel)}</strong>.</p>
${list}
${offer}
<p>We'll look at them at the counter that day.</p>
<p>— ${escapeHtml(input.storeName)}</p>`;

  const storeHtml = `<p>${escapeHtml(who)} is bringing these cards in on <strong>${escapeHtml(input.whenLabel)}</strong>.</p>
<p><strong>Customer</strong><br/>
Name: ${escapeHtml(who)}<br/>
Email: ${escapeHtml(input.customer.email)}<br/>
Phone: ${escapeHtml(input.customer.phone?.trim() || "Not provided")}</p>
${list}
${offer}
<p>— ${escapeHtml(input.storeName)}</p>`;

  const customerSent = input.customer.email.trim()
    ? await sendShopMail({
        to: input.customer.email.trim(),
        subject,
        html: customerHtml,
      })
    : false;

  const storeRecipients = (await verifiedRecipients(input));
  const storeResults = await Promise.all(
    storeRecipients.map((to) =>
      sendShopMail({
        to,
        subject: `[Store] ${subject}`,
        html: storeHtml,
      }),
    ),
  );

  return { customerSent, storeSent: storeResults.some(Boolean) };
}

export async function sendOrderCancelledEmails(input: {
  storeId: string;
  storeName: string;
  ownerEmail?: string;
  customer: Customer;
  orderNumber: string;
}): Promise<{ customerSent: boolean; storeSent: boolean }> {
  const who = `${input.customer.firstName} ${input.customer.lastName}`.trim() || "there";
  const subject = `Order ${input.orderNumber} cancelled — ${input.storeName}`;
  const customerHtml = `<p>Hi ${escapeHtml(who)},</p>
<p>Order <strong>${escapeHtml(input.orderNumber)}</strong> is cancelled. Those cards are back in your collection, and <strong>${escapeHtml(input.storeName)}</strong> has been told you are not bringing them in.</p>
<p>— ${escapeHtml(input.storeName)}</p>`;
  const storeHtml = `<p>${escapeHtml(who)} cancelled order <strong>${escapeHtml(input.orderNumber)}</strong>. They are not bringing those cards in.</p>
<p><strong>Customer</strong><br/>
Name: ${escapeHtml(who)}<br/>
Email: ${escapeHtml(input.customer.email)}<br/>
Phone: ${escapeHtml(input.customer.phone?.trim() || "Not provided")}</p>
<p>— ${escapeHtml(input.storeName)}</p>`;

  const customerSent = input.customer.email.trim()
    ? await sendShopMail({
        to: input.customer.email.trim(),
        subject,
        html: customerHtml,
      })
    : false;

  const storeResults = await Promise.all(
    (await verifiedRecipients(input)).map((to) =>
      sendShopMail({
        to,
        subject: `[Store] ${subject}`,
        html: storeHtml,
      }),
    ),
  );

  return { customerSent, storeSent: storeResults.some(Boolean) };
}
