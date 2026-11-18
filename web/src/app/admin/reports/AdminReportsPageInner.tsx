"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { inventoryHrefFromReports } from "@/lib/admin/inventory-views";
import { AdminReportsContent, type ReportSectionId } from "./AdminReportsContent";

const SECTIONS = new Set(["overview", "daily", "customers", "shipping"]);

export function AdminReportsPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  // Inventory has its own tab now; older links (and the assistant's) to the Reports section land there.
  const movedToInventory = searchParams.get("section") === "inventory";
  useEffect(() => {
    if (!movedToInventory) return;
    const target = inventoryHrefFromReports(new URLSearchParams(searchParams.toString()), window.location.hash);
    if (target) router.replace(target);
  }, [movedToInventory, searchParams, router]);

  if (movedToInventory) return null;

  const rawSection = searchParams.get("section") ?? "overview";
  const initialSection: ReportSectionId = SECTIONS.has(rawSection)
    ? (rawSection as ReportSectionId)
    : "overview";
  const initialCustomerId = searchParams.get("customer");
  const rawDay = searchParams.get("day") ?? "";
  const initialDay = /^\d{4}-\d{2}-\d{2}$/.test(rawDay) ? rawDay : null;

  return (
    <AdminReportsContent
      initialSection={initialSection}
      initialCustomerId={initialCustomerId}
      initialDay={initialDay}
    />
  );
}
