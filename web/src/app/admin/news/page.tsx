"use client";

import Link from "next/link";
import { AdminLayout } from "@/components/AdminLayout";
import { MagicNewsBoard } from "@/components/MagicNewsBoard";

export default function AdminNewsPage() {
  return (
    <AdminLayout>
      <div className="mb-2 text-right text-sm"><Link href="/admin/pricing/news-review" className="text-indigo-300 underline">Review prices for Wizards news →</Link></div>
      <div className="h-[calc(100dvh-12.5rem)] min-h-[28rem]">
        <MagicNewsBoard variant="light" href="/api/admin/news" admin />
      </div>
    </AdminLayout>
  );
}
