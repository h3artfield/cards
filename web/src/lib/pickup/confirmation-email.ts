import { sendEmail } from "../processing/notifications";

const DEFAULT_SUPPORT = "support@thegamelodge.store";

export function pickupSupportNotifyEmail(): string {
  return (
    process.env.PICKUP_ORDER_NOTIFY_EMAIL?.trim() ||
    process.env.STORE_SUPPORT_EMAIL?.trim() ||
    DEFAULT_SUPPORT
  );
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
export async function sendPickupOrderConfirmationEmail(input: {
  orderName: string;
  storeName: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  payOnline: boolean;
  paid: boolean;
  subtotal: number;
  reserveUntil?: string;
  lines: Array<{ displayName: string; quantity: number; unitPrice: number }>;
}): Promise<{ customerSent: boolean; supportSent: boolean }> {
  const support = pickupSupportNotifyEmail();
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

  const customerSent = input.customerEmail?.trim()
    ? await sendEmail({
        to: input.customerEmail.trim(),
        subject,
        html: customerHtml,
      })
    : false;

  const supportSent = await sendEmail({
    to: support,
    subject: `[Store] ${subject}`,
    html: supportHtml,
  });

  return { customerSent, supportSent };
}
