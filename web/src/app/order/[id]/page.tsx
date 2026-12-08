"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { OrderSubmittedScreen } from "@/components/OrderSubmittedScreen";
import { CancelOrderButton } from "@/components/CancelOrderButton";
import { Button } from "@/components/Button";
import { isOrderLockedForScanning } from "@/lib/customer-order-display";
import { customerCanCancelOrder } from "@/lib/orders/customer-can-cancel";
import type { BuybackOrder, Customer } from "@/lib/types";

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<BuybackOrder | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch(`/api/orders/${id}`, { credentials: "include" });
        const d = await res.json();
        if (cancelled) return;
        if (res.ok) {
          setOrder(d.order);
          setCustomer(d.customer);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <Shell>
        <p className="text-center text-[var(--text)]">Loading your order…</p>
      </Shell>
    );
  }

  if (!order) {
    return <Shell>Order not found.</Shell>;
  }

  const isDraft = !isOrderLockedForScanning(order.status);

  function markCancelled() {
    setOrder((current) => (current ? { ...current, status: "cancelled" } : current));
  }

  if (isDraft) {
    return (
      <Shell slug={order.storeSlug}>
        <h1 className="text-2xl font-bold">{order.orderNumber}</h1>
        <p className="mt-2 text-sm text-[var(--text)]">Continue scanning your cards.</p>
        <Link href={`/order/${id}/scan`} className="mt-6 block">
          <Button fullWidth>Continue Scanning</Button>
        </Link>
        {customerCanCancelOrder(order.status) ? (
          <div className="mt-3">
            <CancelOrderButton orderId={order.id} onCancelled={markCancelled} />
          </div>
        ) : null}
      </Shell>
    );
  }

  return (
    <Shell slug={order.storeSlug}>
      <OrderSubmittedScreen
        orderId={order.id}
        orderNumber={order.orderNumber}
        customerEmail={customer?.email}
        arrivalNote={order.customerNotes}
        storeSlug={order.storeSlug}
        canCancel={customerCanCancelOrder(order.status)}
        cancelled={order.status === "cancelled"}
        onCancelled={markCancelled}
      />
    </Shell>
  );
}

// Like the account page, this had no background of its own and so rendered on
// the browser-default light body in the middle of a dark customer journey.
function Shell({ children, slug }: { children: React.ReactNode; slug?: string }) {
  return (
    <div className="storefront-theme min-h-screen bg-[var(--ink-850)] text-[var(--text)]">
      {slug ? (
        <div className="px-4 pt-3">
          <CustomerStoreNavV1 slug={slug} active="orders" />
        </div>
      ) : null}
      <div className="mx-auto max-w-lg px-6 pb-10">{children}</div>
    </div>
  );
}
