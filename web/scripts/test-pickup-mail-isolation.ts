/** Offline, no app bootstrap, network, credentials, or real email. */
import assert from "node:assert/strict";
import {
  confirmPickup,
  pickupSupportNotifyEmail,
  sendShopMail,
} from "../src/lib/pickup/confirmation-email";
import { sellDropOffStoreRecipients } from "../src/lib/collection/sell-dropoff-email";
import type { PickupReservation } from "../src/lib/types";

const shop = { id: "alpha", storeName: "Alpha Cards" };
const hold: PickupReservation = {
  id: "fixture",
  storeId: shop.id,
  status: "active",
  customerName: "Fixture",
  customerEmail: "buyer@example.test",
  customerPhone: "demo phone",
  draftOrderId: "demo",
  draftOrderName: "#A",
  lines: [],
  subtotal: 0,
  reserveUntil: "2026-12-24T12:00:00Z",
  createdAt: "2026-12-17T12:00:00Z",
  updatedAt: "2026-12-17T12:00:00Z",
};

async function run() {
  const lodge = "the-game-lodge";
  const alpha = "alpha@example.test";
  const beta = "beta@example.test";
  const legacy = "lodge@example.test";
  delete process.env.RESEND_API_KEY;
  delete process.env.STORE_SUPPORT_EMAIL;
  delete process.env.PICKUP_ORDER_NOTIFY_EMAIL;
  delete process.env.PICKUP_NOTIFY_EMAILS_JSON;
  assert.equal(pickupSupportNotifyEmail(lodge), "support@thegamelodge.store");
  process.env.STORE_SUPPORT_EMAIL = "backup@example.test";
  assert.equal(pickupSupportNotifyEmail(lodge), "backup@example.test");
  process.env.PICKUP_ORDER_NOTIFY_EMAIL = legacy;
  assert.equal(pickupSupportNotifyEmail(lodge), legacy);
  assert.equal(pickupSupportNotifyEmail("alpha"), undefined);
  assert.equal(await sendShopMail({ to: alpha, subject: "mock", html: "" }), false);

  const calls: string[] = [];
  const record = async ({ to }: { to: string }) => { calls.push(to); return true; };
  const missing = await confirmPickup(shop, hold, false, record);
  assert.deepEqual(calls.splice(0), [hold.customerEmail]);
  assert.deepEqual(missing.confirmationDelivery, { customer: "sent", staff: "unconfigured" });
  assert.equal(missing.confirmationEmailSentAt, undefined);
  assert.deepEqual(sellDropOffStoreRecipients("alpha", legacy), []);
  for (const raw of ["{", "null", "[]", '{"alpha":42}', '{"alpha":"a@b.test,b@c.test"}']) {
    process.env.PICKUP_NOTIFY_EMAILS_JSON = raw;
    assert.equal(pickupSupportNotifyEmail("alpha"), undefined);
  }
  process.env.PICKUP_NOTIFY_EMAILS_JSON = JSON.stringify({ alpha, beta });
  assert.equal(pickupSupportNotifyEmail("constructor"), undefined);
  assert.deepEqual(sellDropOffStoreRecipients("alpha", legacy), [alpha]);
  assert.deepEqual(sellDropOffStoreRecipients(lodge, legacy.toUpperCase()), [legacy]);
  assert.deepEqual(sellDropOffStoreRecipients(lodge, "owner@example.test"), [legacy, "owner@example.test"]);
  const restored = await confirmPickup(shop, missing, false, record);
  assert.ok(restored.confirmationEmailSentAt);
  assert.deepEqual(calls.splice(0), [alpha]);
  await confirmPickup(shop, restored, false, record);
  await confirmPickup(shop, { ...hold, confirmationEmailSentAt: hold.createdAt }, false, record);
  await confirmPickup({ ...shop, id: "beta" }, hold, false, record);
  assert.deepEqual(calls, []);

  const other = { id: "beta", storeName: "Beta Cards" };
  const second = await confirmPickup(other, { ...hold, storeId: other.id }, false, record);
  assert.ok(second.confirmationEmailSentAt);
  assert.deepEqual(calls.splice(0), [hold.customerEmail, beta]);

  const customerFailed = await confirmPickup(shop, hold, false, async ({ to }) => {
    if (to === hold.customerEmail) throw new Error("offline customer failure");
    return true;
  });
  assert.deepEqual(customerFailed.confirmationDelivery, { customer: "failed", staff: "sent" });
  assert.equal(customerFailed.confirmationEmailSentAt, undefined);
  assert.ok((await confirmPickup(shop, customerFailed, false, record)).confirmationEmailSentAt);
  assert.deepEqual(calls.splice(0), [hold.customerEmail]);

  const staffFailed = await confirmPickup(shop, hold, false, async ({ to }) => to !== alpha);
  assert.deepEqual(staffFailed.confirmationDelivery, { customer: "sent", staff: "failed" });
  assert.equal(staffFailed.confirmationEmailSentAt, undefined);
  assert.ok((await confirmPickup(shop, staffFailed, false, record)).confirmationEmailSentAt);
  assert.deepEqual(calls.splice(0), [alpha]);
  const noCustomer = await confirmPickup(shop, { ...hold, customerEmail: undefined }, false, record);
  assert.deepEqual(noCustomer.confirmationDelivery, { customer: "not_requested", staff: "sent" });
  assert.deepEqual(calls.splice(0), [alpha]);
  console.log("pickup mail isolation and partial retries: passed");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
