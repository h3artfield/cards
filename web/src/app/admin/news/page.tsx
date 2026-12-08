"use client";

import { MagicNewsBoard } from "@/components/MagicNewsBoard";

export default function AdminNewsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <MagicNewsBoard variant="light" href="/api/admin/news" admin />
    </div>
  );
}
