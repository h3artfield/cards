"use client";

import { useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { StoreInventoryApp } from "@/components/store-inventory/StoreInventoryApp";

/**
 * Where a shelf label's QR code (or a shared card link) lands: the store's
 * inventory page with that card's detail open in the middle, exactly as if the
 * shopper had clicked it. The card is looked up once, by its link key.
 */
export default function CardLinkPage() {
  const { slug, key } = useParams<{ slug: string; key: string }>();
  const searchParams = useSearchParams();
  // Later in-place card opens rewrite this URL; the first key is the one to open.
  const [initialKey] = useState(key);

  if (!slug) return null;

  return (
    <StoreInventoryApp
      slug={slug}
      initialSearch={searchParams?.toString() ?? ""}
      initialCardKey={initialKey}
    />
  );
}
