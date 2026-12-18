"use client";

import type { ReactNode } from "react";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";

/**
 * The way out.
 *
 * The Professor screens had no link back to anywhere: once a customer entered
 * the setup screen or a build, the only exits were the browser's back button
 * and the address bar. One component rather than a link pasted into each page,
 * so the wording and the placement cannot drift.
 */
export function CustomerDeckNavV1({
  slug,
  after,
  hideMark = false,
}: {
  slug: string;
  /** Kept so existing callers can still pass the old flag. */
  showDecks?: boolean;
  after?: ReactNode;
  hideMark?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <CustomerStoreNavV1 slug={slug} active="collection" hideMark={hideMark} />
      {after ? <div className="flex justify-end">{after}</div> : null}
    </div>
  );
}
