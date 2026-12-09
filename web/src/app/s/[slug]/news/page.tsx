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
      className="storefront-theme lodge-singles flex h-dvh flex-col overflow-hidden bg-[var(--ink-850)] text-[var(--text)]"
      style={{ backgroundColor: "var(--ink-850)" }}
    >
      <div className="shrink-0 border-b border-[var(--line-subtle)] bg-[var(--ink-850)] px-6 pt-3">
        <CustomerStoreNavV1 slug={slug} active="news" loggedIn={Boolean(customer)} tabsAlways />
      </div>
      <div className="min-h-0 flex-1 px-4 py-4">
        <MagicNewsBoard variant="dark" storeSlug={slug} href={`/api/store/${encodeURIComponent(slug)}/news`} />
      </div>
    </div>
  );
}
