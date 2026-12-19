"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCustomer } from "@/context/CustomerContext";
import { DeckLoading } from "@/components/professor/deck-editor/DeckLoading";
import {
  deckBuildSignInHref,
  normalizeDeckBuildRedirectPath,
} from "@/lib/store-inventory/deck-build-auth";

export function RequireCustomerForDeckBuild({
  slug,
  returnPath,
  signedOutHref,
  fallback,
  children,
}: {
  slug: string;
  returnPath: string;
  /** When set, a signed-out visitor goes here instead of the store sign-in form. */
  signedOutHref?: string;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { customer, loading } = useCustomer();
  const router = useRouter();

  useEffect(() => {
    if (loading || customer) return;
    const safePath = normalizeDeckBuildRedirectPath(returnPath) ?? returnPath;
    router.replace(signedOutHref ?? deckBuildSignInHref(slug, safePath));
  }, [customer, loading, returnPath, router, signedOutHref, slug]);

  if (loading || !customer) {
    return (
      fallback ?? (
        <div className="flex min-h-[40vh] items-center justify-center bg-[#07080c] text-neutral-400">
          <DeckLoading label="Checking sign-in…" />
        </div>
      )
    );
  }

  return <>{children}</>;
}
