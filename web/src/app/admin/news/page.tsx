"use client";

import { AdminLayout } from "@/components/AdminLayout";
import { MagicNewsBoard } from "@/components/MagicNewsBoard";

export default function AdminNewsPage() {
  return (
    <AdminLayout>
      <div className="mx-auto max-w-3xl">
        <MagicNewsBoard variant="light" href="/api/admin/news" admin />
      </div>
    </AdminLayout>
  );
}
