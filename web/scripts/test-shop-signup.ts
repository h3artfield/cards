/** Offline fixtures only. No Firebase, checkout client, keys or network calls. */
import assert from "node:assert/strict";
import type Stripe from "stripe";
import { DEFAULT_STORE_SETTINGS } from "../src/lib/constants";
import type { StoreSettings } from "../src/lib/types";
import { isStorePublic } from "../src/lib/subscription-access";
import { BillingConflict, resumeCheckout } from "../src/lib/stripe/signup-checkout";

async function main() {
  const legacy: StoreSettings = { ...DEFAULT_STORE_SETTINGS, id: "fixture" };
  const subscription = { provider: "stripe", status: "incomplete", updatedAt: "2026-01-01" } as const;
  const draft = { ...legacy, signupPending: true, subscription };
  assert.equal(isStorePublic(legacy), true);
  assert.equal(isStorePublic({ ...legacy, subscription }), false);
  assert.equal(isStorePublic(draft), false);
  assert.equal(isStorePublic({ ...draft, subscription: { ...subscription, status: "past_due" } }), false);
  assert.equal(
    isStorePublic({ ...draft, signupPending: false, subscription: { ...subscription, status: "active" } }),
    true,
  );

  const subscriptions: Array<{ id: string; status: string }> = [];
  const sessions: Array<Partial<Stripe.Checkout.Session>> = [];
  const created: string[] = [];
  const customers: string[] = [];
  const fake = {
    customers: {
      create: (_: unknown, options: Stripe.RequestOptions) => {
        customers.push(options.idempotencyKey!);
        return { id: "customer" };
      },
    },
    subscriptions: { list: () => ({ data: subscriptions }) },
    checkout: {
      sessions: {
        list: () => ({ data: sessions }),
        create: (_: unknown, options: Stripe.RequestOptions) => {
          created.push(options.idempotencyKey!);
          return { url: "https://checkout.example.test/new" };
        },
      },
    },
  } as unknown as Stripe;
  const run = (store: StoreSettings, save: (customer: string) => Promise<void> = async () => {}) =>
    resumeCheckout(fake, store, "test-price", "https://example.test", "test@example.test", save);
  await assert.rejects(run(legacy), BillingConflict);
  await assert.rejects(
    run({ ...draft, subscription: { ...subscription, status: "active" } }),
    BillingConflict,
  );
  await assert.rejects(
    run(draft, async () => {
      throw new Error("simulated save failure");
    }),
    /save failure/,
  );
  assert.equal(created.length, 0);
  assert.equal(await run(draft), "https://checkout.example.test/new");
  assert.equal(customers.length, 2);
  assert.equal(customers[0], customers[1]);
  const retry = { ...draft, subscription: { ...subscription, stripeCustomerId: "customer" } };
  await run(retry);
  assert.equal(created[0], created[1]);
  assert.equal(customers.length, 2);

  sessions.push({
    mode: "subscription",
    id: "previous",
    status: "open",
    metadata: { storeId: "fixture" },
    url: "https://checkout.example.test/resume",
  });
  assert.equal(await run(retry), "https://checkout.example.test/resume");
  sessions[0]!.metadata = { storeId: "other" };
  await assert.rejects(run(retry), BillingConflict);
  sessions[0]!.metadata = { storeId: "fixture" };
  sessions[0]!.status = "complete";
  sessions[0]!.subscription = "sub";
  await assert.rejects(run(retry), BillingConflict);
  for (const status of ["active", "incomplete", "past_due", "trialing", "unpaid", "paused"]) {
    subscriptions[0] = { id: "sub", status };
    await assert.rejects(run(retry), BillingConflict);
  }
  assert.equal(created.length, 2);
  subscriptions[0]!.status = "canceled";
  await run(retry);
  assert.notEqual(created[2], created[1]);
  console.log("Shop signup visibility, billing recovery and duplicate checkout guards passed.");
}

void main();
