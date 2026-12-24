import type Stripe from "stripe";
import type { StoreSettings } from "../types";

export class BillingConflict extends Error {}

/** Reuse an unfinished checkout. Never open another while a subscription is pending or active. */
export async function resumeCheckout(
  stripe: Stripe,
  store: StoreSettings,
  priceId: string,
  baseUrl: string,
  billingContact: string,
  saveCustomer: (customerId: string) => Promise<void>,
): Promise<string> {
  const storeId = store.id;
  const status = store.subscription?.status;
  const conflict = "Check your subscription in Manage billing before starting another checkout.";
  if (status !== "incomplete" && status !== "canceled") throw new BillingConflict(conflict);
  let customer = store.subscription?.stripeCustomerId;
  if (!customer) {
    if (store.subscription?.stripeSubscriptionId) throw new BillingConflict(conflict);
    const created = await stripe.customers.create(
      {
        email: store.ownerEmail,
        name: store.ownerName ?? store.storeName,
        metadata: { storeId, storeName: store.storeName },
      },
      { idempotencyKey: `store-signup-customer:${storeId}` },
    );
    customer = created.id;
    await saveCustomer(customer);
  }

  const [subscriptions, sessions] = await Promise.all([
    stripe.subscriptions.list({ customer, status: "all", limit: 100 }),
    stripe.checkout.sessions.list({ customer, limit: 100 }),
  ]);
  if (
    subscriptions.has_more ||
    sessions.has_more ||
    subscriptions.data.some((s) => s.status !== "canceled" && s.status !== "incomplete_expired")
  ) {
    throw new BillingConflict(conflict);
  }
  const checkouts = sessions.data.filter((s) => s.mode === "subscription");
  const open = checkouts.find((s) => s.status === "open");
  if (open) {
    if (open.metadata?.storeId !== storeId || !open.url) throw new BillingConflict(conflict);
    return open.url;
  }
  const previous = checkouts[0];
  if (previous?.status === "complete") {
    const id = typeof previous.subscription === "string" ? previous.subscription : previous.subscription?.id;
    if (!subscriptions.data.some((sub) => sub.id === id)) throw new BillingConflict(conflict);
  }

  // Concurrent starts and lost responses resolve to the same session until it expires.
  const session = await stripe.checkout.sessions.create(
    {
      mode: "subscription",
      customer,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/billing?canceled=1`,
      metadata: { storeId, platformBillingEmail: billingContact },
      subscription_data: { metadata: { storeId } },
      allow_promotion_codes: true,
    },
    { idempotencyKey: `store-checkout:${customer}:${previous?.id ?? "first"}` },
  );
  if (!session.url) throw new Error("Checkout unavailable");
  return session.url;
}
