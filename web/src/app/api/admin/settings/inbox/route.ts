import { randomInt } from "node:crypto";
import type { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { requireStoreSettings } from "@/lib/staff/owner-access";
import { signSessionPayload, sessionSignatureMatches } from "@/lib/auth/admin-session";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { requireFirestore } from "@/lib/firebase/admin";
import { dataStore } from "@/lib/storage/data-store";
import { storeHasActiveSubscription } from "@/lib/subscription-access";
import {
  pickupSupportNotifyEmail,
  sendShopMail,
  singleMailbox,
  LODGE_STORE_ID,
} from "@/lib/pickup/confirmation-email";

export async function POST(req: NextRequest) {
  try {
    const session = requireAdminSession(req);
    if (session instanceof Response) return session;
    const scope = requireStoreScope(session, req);
    if (scope instanceof Response) return scope;
    const { storeId } = scope;
    const forbidden = await requireStoreSettings(req, session, storeId);
    if (forbidden) return forbidden;
    const body = await req.json().catch(() => null);
    if (body?.storeId !== storeId) return jsonError("Refresh the selected shop.", 409);
    const store = await dataStore.getStore(storeId);
    if (!store || !storeHasActiveSubscription(store)) return jsonError("Activate the shop first.", 403);
    if (storeId === LODGE_STORE_ID || pickupSupportNotifyEmail(storeId))
      return jsonError("This shop has a managed inbox.", 409);
    const address = singleMailbox(store.ownerEmail)?.toLowerCase();
    if (!address) return jsonError("Check your login email in Account first.", 400);
    const confirm = body.action === "verify";
    if (!confirm && body.action !== "send") return jsonError("Choose send or verify.", 400);
    if (confirm && (typeof body.code !== "string" || !/^\d{6}$/.test(body.code)))
      return jsonError("Enter all six digits.", 400);
    if (!process.env.RESEND_API_KEY?.trim())
      return jsonError("Mail service is unavailable. No code sent.", 503);
    const db = requireFirestore();
    const ref = db.collection("shopInboxVerification").doc(storeId);
    const code = confirm ? body.code : String(randomInt(100000, 1000000));
    const payload = JSON.stringify(["shop-inbox", storeId, address, code]);
    const result = await db.runTransaction(async (tx) => {
      const doc = (await tx.get(ref)).data();
      const now = Date.now();
      if (doc?.verified === address) return "done";
      if (!confirm) {
        if (doc && now - doc.sentAt < 60_000) return "wait";
        tx.set(ref, {
          digest: signSessionPayload(payload),
          expires: now + 600_000,
          sentAt: now,
          remaining: 5,
        });
        return "send";
      }
      if (!doc || doc.expires <= now || !doc.remaining) return "expired";
      if (!sessionSignatureMatches(payload, doc.digest)) {
        tx.update(ref, { remaining: doc.remaining - 1 });
        return "wrong";
      }
      tx.set(ref, { verified: address, verifiedAt: now });
      return "done";
    });
    if (result === "wait") return jsonError("Wait a minute before requesting another code.", 429);
    if (result === "wrong") return jsonError("That code didn’t match. Check the most recent email.", 400);
    if (result === "expired") return jsonError("Request a new code and try again.", 400);
    if (result === "done") return jsonOk({ verified: true });
    const sent = await sendShopMail({
      to: address,
      subject: "Verify your Card Scanner 9000 shop inbox",
      html:
        "<p>Enter this code in Shop setup to receive pickup and drop-off messages. It expires in ten minutes.</p><strong>" +
        code +
        "</strong><p>If you didn’t request this, ignore this message.</p>",
    });
    return sent
      ? jsonOk({ sent: true })
      : jsonError("Delivery failed. Check your account email and retry in one minute.", 502);
  } catch (error) {
    return handleRouteError(error);
  }
}
