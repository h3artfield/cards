"use client";

import { useParams } from "next/navigation";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { MagicNewsBoard } from "@/components/MagicNewsBoard";
import { useCustomer } from "@/context/CustomerContext";

export default function StoreNewsPage() {
  const { slug } = useParams<{ slug: string }>();
  const { customer } = useCustomer();
  return (
    <div className="min-h-screen bg-[var(--ink-850)] px-4 py-6 text-[var(--text-hi)]">
      <div className="mx-auto max-w-3xl">
        <CustomerStoreNavV1 slug={slug} active="news" loggedIn={Boolean(customer)} />
        <div className="mt-6">
          <MagicNewsBoard variant="dark" href={`/api/store/${encodeURIComponent(slug)}/news`} />
        </div>
      </div>
    </div>
  );
}
