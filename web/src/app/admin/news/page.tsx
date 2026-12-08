"use client";

import { AdminLayout } from "@/components/AdminLayout";
import { MagicNewsBoard } from "@/components/MagicNewsBoard";

export default function AdminNewsPage() {
  return (
    <AdminLayout>
      <div className="h-[calc(100dvh-10.5rem)] min-h-[28rem]">
        <MagicNewsBoard variant="light" href="/api/admin/news" admin />
      </div>
    </AdminLayout>
  );
}
