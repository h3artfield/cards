"use client";

import { useParams } from "next/navigation";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { MagicNewsBoard } from "@/components/MagicNewsBoard";
import { useCustomer } from "@/context/CustomerContext";

export default function StoreNewsPage() {
  const { slug } = useParams<{ slug: string }>();
  const { customer } = useCustomer();
  return (
    <div
      className="storefront-theme lodge-singles min-h-screen bg-[var(--ink-850)] text-[var(--text)]"
      style={{ backgroundColor: "var(--ink-850)" }}
    >
      <div className="sticky top-0 z-30 border-b border-[var(--line-subtle)] bg-[var(--ink-850)] px-6 pt-3">
        <CustomerStoreNavV1 slug={slug} active="news" loggedIn={Boolean(customer)} tabsAlways />
      </div>
      <div className="mx-auto max-w-3xl px-4 py-6">
        <MagicNewsBoard variant="dark" href={`/api/store/${encodeURIComponent(slug)}/news`} />
      </div>
    </div>
  );
}
