"use client";

import { useEffect, useState } from "react";
import { STORE_SLUG_SESSION_KEY } from "@/lib/store-slug";

export type PublicStoreBranding = {
  storeName: string;
  storeSlug: string;
  storeLogoUrl?: string;
};

const GENERIC: PublicStoreBranding = {
  storeName: "Card Shop Buyback",
  storeSlug: "",
};

export function usePublicStoreBranding(preferredSlug?: string | null) {
  const [branding, setBranding] = useState<PublicStoreBranding>(GENERIC);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let slug = preferredSlug ?? null;
    let active = true;
    try {
      slug ||= sessionStorage.getItem(STORE_SLUG_SESSION_KEY);
    } catch {
      /* ignore */
    }

    const request: Promise<PublicStoreBranding> = slug
      ? fetch(`/api/store/${encodeURIComponent(slug)}`).then(async (r) => {
          if (!r.ok) throw new Error("Store not found");
          const { store } = await r.json();
          return { storeName: store.name, storeSlug: store.slug, storeLogoUrl: store.logoUrl ?? undefined };
        })
      : Promise.resolve(GENERIC);
    request
      .then((value) => {
        if (active) setBranding(value);
      })
      .catch(() => {
        if (active) setBranding(GENERIC);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [preferredSlug]);

  return { branding, loading };
}
