"use client";
import { PickupContact } from "@/components/PickupContact";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useCustomer } from "@/context/CustomerContext";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { CustomerTradeCreditPanel } from "@/components/CustomerTradeCreditPanel";
import { OrderStatusBadge } from "@/components/OrderStatusBadge";
import { Button } from "@/components/Button";
import { StoreBrandMark } from "@/components/StoreBrandMark";
import { usePublicStoreBranding } from "@/hooks/usePublicStoreBranding";
import { useStoreHomeHref } from "@/hooks/useStoreHomeHref";
import { glassLink } from "@/lib/glass-styles";
import { STORE_SLUG_SESSION_KEY } from "@/lib/store-slug";
import type { BuybackOrder } from "@/lib/types";

type CustomerPurchase = {
  id: string;
  at: string;
  title: string;
  status: string;
  total: number;
  lines: { name: string; quantity: number }[];
};

function readStoredStoreSlug(): string | null {
  try {
    return sessionStorage.getItem(STORE_SLUG_SESSION_KEY);
  } catch {
    return null;
  }
}

export default function OrdersPage() {
  const {
    customer,
    store,
    loading: customerLoading,
    canViewOrderHistory,
  } = useCustomer();
  const [orders, setOrders] = useState<BuybackOrder[]>([]);
  const [purchases, setPurchases] = useState<CustomerPurchase[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  // Which store the visitor came from is browser-only state, so it is read
  // through an external store rather than mirrored into React state.
  const storedSlug = useSyncExternalStore(
    () => () => {},
    readStoredStoreSlug,
    () => null,
  );

  const slug = store?.slug ?? storedSlug;
  const signInHref = slug
    ? `/sign-in?store=${encodeURIComponent(slug)}&return=1`
    : "/sign-in?return=1";
  const loading = customerLoading || (Boolean(customer) && !ordersLoaded);

  useEffect(() => {
    if (customerLoading || !customer) return;

    const storeQuery = slug ? `&store=${encodeURIComponent(slug)}` : "";
    fetch(`/api/orders?customerId=${customer.id}${storeQuery}`, {
      credentials: "include",
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) {
          setAccessError(d.error ?? "Could not load orders");
          return;
        }
        setOrders(d.orders ?? []);
        setPurchases(d.purchases ?? []);
      })
      .finally(() => setOrdersLoaded(true));
  }, [customer, customerLoading, slug]);

  if (loading) {
    return <PageShell slug={slug}>Loading account...</PageShell>;
  }

  if (!customer) {
    return (
      <PageShell slug={slug}>
        <p className="text-[var(--text)]">Sign in to view your account.</p>
        <Link href={signInHref}>
          <Button fullWidth className="mt-4">
            Sign in
          </Button>
        </Link>
      </PageShell>
    );
  }

  if (!canViewOrderHistory || accessError) {
    return (
      <PageShell slug={slug}>
        <h1 className="text-2xl font-bold">Verify your email</h1>
        <p className="mt-2 text-sm text-[var(--text)]">
          {accessError ??
            "Verify your email to view your order history and manage submissions."}
        </p>
        <p className="mt-1 text-sm text-[var(--text)]">{customer.email}</p>
        <Link href="/verify-email">
          <Button fullWidth className="mt-6" variant="glassSecondary">
            I verified — refresh
          </Button>
        </Link>
        <Link href={signInHref.replace("return=1", "")}>
          <Button fullWidth className="mt-3">
            Back to store
          </Button>
        </Link>
      </PageShell>
    );
  }

  return (
    <PageShell slug={slug}>
      <h1 className="text-2xl font-bold">Account</h1>
      <p className="mt-1 text-sm text-[var(--text)]">
        {customer.email}
      </p>
      <PickupContact key={customer.id} />

      <Link href={slug ? `/s/${encodeURIComponent(slug)}/collection?sell=start` : "/"}>
        <Button fullWidth className="mt-6">
          Create another order
        </Button>
      </Link>

      {store ? (
        <>
          <Link
            href={`/s/${store.slug}/collection`}
            className="mt-3 block rounded-xl border border-[var(--line-subtle)] bg-[var(--ink-800)] p-4 text-center text-sm font-medium text-[var(--text-hi)] hover:border-[var(--accent-lo)]"
          >
            My collection
          </Link>
          <CustomerTradeCreditPanel slug={store.slug} />
        </>
      ) : null}

      <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-[var(--text-lo)]">
        Your orders
      </h2>

      {orders.length === 0 ? (
        <p className="mt-4 text-[var(--text-lo)]">No orders yet.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/order/${order.id}`}
                className="block rounded-xl border border-[var(--line-subtle)] bg-[var(--ink-800)] p-4 hover:border-[var(--accent-lo)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-[var(--text-lo)]">
                      Order number
                    </p>
                    <p className="font-mono text-lg font-bold text-[var(--text-hi)]">
                      {order.orderNumber}
                    </p>
                  </div>
                  <OrderStatusBadge status={order.status} />
                </div>
                <p className="mt-2 text-xs text-[var(--text-lo)]">
                  Submitted {new Date(order.submittedAt ?? order.createdAt).toLocaleString()}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-[var(--text-lo)]">
        Purchases
      </h2>
      {purchases.length === 0 ? (
        <p className="mt-4 text-[var(--text-lo)]">No purchases yet.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {purchases.map((purchase) => (
            <li
              key={purchase.id}
              className="rounded-xl border border-[var(--line-subtle)] bg-[var(--ink-800)] p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold text-[var(--text-hi)]">{purchase.title}</p>
                <p className="shrink-0 text-sm font-semibold text-[var(--text-hi)]">
                  ${purchase.total.toFixed(2)}
                </p>
              </div>
              <p className="mt-1 text-xs text-[var(--text-lo)]">
                {purchase.status} · {new Date(purchase.at).toLocaleString()}
              </p>
              <ul className="mt-2 space-y-1">
                {purchase.lines.slice(0, 8).map((line, index) => (
                  <li key={`${purchase.id}-${index}`} className="text-sm text-[var(--text)]">
                    {line.quantity > 1 ? `${line.quantity}× ` : ""}
                    {line.name}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}

function PageShell({ children, slug }: { children: React.ReactNode; slug?: string | null }) {
  const { branding } = usePublicStoreBranding(slug);
  const homeHref = useStoreHomeHref();

  // This page had no background of its own, so it rendered on the browser
  // default white while the rest of the customer journey was dark. The `compact`
  // brand mark it used pairs dark text with a white glow for light grounds and
  // would have disappeared here, so it moves to the shared `auth` lockup.
  return (
    <div className="storefront-theme min-h-screen bg-[var(--ink-850)] text-[var(--text)]">
      {slug ? (
        <div className="px-4 pt-3">
          <CustomerStoreNavV1 slug={slug} active="orders" />
        </div>
      ) : null}
      <div className="mx-auto max-w-lg px-6 pb-10">
        <StoreBrandMark
          storeName={branding.storeName}
          logoUrl={branding.storeLogoUrl}
          variant="auth"
          subtitle="Account"
        />
        <div>{children}</div>
        <Link
          href={slug ? `/s/${encodeURIComponent(slug)}` : homeHref}
          className={`mt-8 block text-center text-sm ${glassLink}`}
        >
          Back to home
        </Link>
      </div>
    </div>
  );
}
