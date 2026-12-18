"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CustomerAuthShell } from "@/components/CustomerAuthShell";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { StoreBrandMark } from "@/components/StoreBrandMark";
import { LodgeDaySky } from "@/components/storefront/LodgeDaySky";
import { LodgeNightSky } from "@/components/storefront/LodgeNightSky";
import { useCustomer } from "@/context/CustomerContext";
import {
  authButton,
  authButtonSecondary,
  storeAccentButton,
  authError,
  authSubtext,
} from "@/lib/customer-auth-ui";
import { googleAuthErrorMessage } from "@/lib/customer-auth-config";
import { storeHomeTheme } from "@/lib/store-home-theme";
import { STORE_SLUG_SESSION_KEY } from "@/lib/store-slug";

type StoreAuthConfig = {
  googleEnabled: boolean;
  appleEnabled: boolean;
};

type StoreHomePageProps = {
  slug: string;
  storeName: string;
  logoUrl?: string | null;
  loading?: boolean;
  error?: string | null;
};

export function StoreHomePage({
  slug,
  storeName,
  logoUrl,
  loading = false,
  error = null,
}: StoreHomePageProps) {
  const { customer, loading: customerLoading, logout, canViewOrderHistory, refresh } =
    useCustomer();
  const [actionError, setActionError] = useState<string | null>(null);
  const [authConfig, setAuthConfig] = useState<StoreAuthConfig>({
    googleEnabled: false,
    appleEnabled: false,
  });

  useEffect(() => {
    if (!slug) return;
    try {
      sessionStorage.setItem(STORE_SLUG_SESSION_KEY, slug);
    } catch {
      /* ignore */
    }
  }, [slug]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const authError = params.get("auth_error");
    const signedIn = params.get("signed_in");

    if (authError) {
      setActionError(googleAuthErrorMessage(authError));
      params.delete("auth_error");
      const qs = params.toString();
      window.history.replaceState(
        {},
        "",
        `${window.location.pathname}${qs ? `?${qs}` : ""}`,
      );
    }

    if (signedIn) {
      void refresh().finally(() => {
        params.delete("signed_in");
        const qs = params.toString();
        window.history.replaceState(
          {},
          "",
          `${window.location.pathname}${qs ? `?${qs}` : ""}`,
        );
      });
    }
  }, [refresh]);

  useEffect(() => {
    fetch(`/api/store/${encodeURIComponent(slug)}`)
      .then(async (r) => {
        const data = await r.json();
        if (r.ok) {
          setAuthConfig({
            googleEnabled: Boolean(data.auth?.googleEnabled),
            appleEnabled: Boolean(data.auth?.appleEnabled),
          });
        }
      })
      .catch(() => {});
  }, [slug]);

  const signInEmail = `/sign-in?store=${encodeURIComponent(slug)}`;
  const signInReturn = `/sign-in?store=${encodeURIComponent(slug)}&return=1`;

  if (error) {
    return (
      <CustomerAuthShell>
        <p className={authError}>{error}</p>
      </CustomerAuthShell>
    );
  }

  const loggedIn = Boolean(customer);
  const shellBusy = loading || customerLoading;

  return (
    <CustomerAuthShell wide backdrop={storeHomeTheme(slug) === "lodge-night" ? <><LodgeDaySky /><LodgeNightSky /></> : undefined}>
      <CustomerStoreNavV1 slug={slug} active="dashboard" loggedIn={loggedIn} hideDesktop />
      {slug === "the-game-lodge" && (
        <a href="https://thegamelodge.store/" target="_top" className="mx-auto max-lg:-mt-11 max-lg:relative lg:mb-4 flex min-h-10 w-fit items-center gap-2 rounded-full border border-current px-3 text-xs sm:text-sm font-semibold text-[var(--text-hi)] hover:underline">
          ← Back to thegamelodge.store
        </a>
      )}
      <StoreBrandMark
        storeName={storeName || "Your store"}
        logoUrl={logoUrl}
        variant="auth"
        subtitle={
          shellBusy ? "Loading your store…" : loggedIn ? "Welcome back" : "Sell your cards"
        }
      />

      {shellBusy ? (
        <p className={`mt-10 text-center ${authSubtext}`}>Getting things ready…</p>
      ) : null}

      {loggedIn && customer && !shellBusy ? (
        <div className="mt-8 text-center">
          <p className="text-sm text-[var(--text-hi)]">
            {customer.firstName} {customer.lastName}
          </p>
          <p className="mt-1 break-all text-xs text-[var(--text-lo)]">{customer.email}</p>
        </div>
      ) : null}

      {actionError && <p className={`mt-8 ${authError}`}>{actionError}</p>}

      {!shellBusy ? (
        <div className="mt-10 space-y-3">
          {loggedIn ? (
            <>
              <Link
                href={`/s/${slug}/inventory`}
                className={`block store-home-action ${storeAccentButton} no-underline`}
              >
                Shop
              </Link>
              <Link
                href={`/s/${slug}/calendar`}
                className={`block store-home-action ${storeAccentButton} no-underline`}
              >
                Events
              </Link>
              <Link
                href={`/s/${slug}/news`}
                className={`block store-home-action ${storeAccentButton} no-underline`}
              >
                News
              </Link>
              <Link
                href={`/s/${slug}/collection`}
                className={`block store-home-action ${storeAccentButton} no-underline`}
              >
                My collection
              </Link>
              <Link
                href={`/s/${slug}/tokens/create`}
                className={`block store-home-action ${storeAccentButton} no-underline`}
              >
                Token Creator
              </Link>
              {canViewOrderHistory ? (
                <Link
                  href="/orders"
                  className={`block store-home-action ${storeAccentButton} no-underline`}
                >
                  Orders
                </Link>
              ) : null}
              <button
                type="button"
                className="store-home-signout w-full px-4 py-3 text-center text-xs uppercase tracking-wide text-[var(--text-lo)] transition hover:text-[var(--text)]"
                onClick={() => void logout()}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link
                href={`/s/${slug}/inventory`}
                className={`block store-home-action ${storeAccentButton} no-underline`}
              >
                Shop
              </Link>
              <Link
                href={`/s/${slug}/calendar`}
                className={`block store-home-action ${storeAccentButton} no-underline`}
              >
                Events
              </Link>
              <Link
                href={`/s/${slug}/news`}
                className={`block store-home-action ${storeAccentButton} no-underline`}
              >
                News
              </Link>
              {authConfig.googleEnabled ? (
                <Link
                  href={`/api/auth/google?store=${encodeURIComponent(slug)}`}
                  className={`block ${authButton} text-center no-underline`}
                >
                  Continue with Google
                </Link>
              ) : null}
              {authConfig.appleEnabled ? (
                <Link
                  href={`/api/auth/apple?store=${encodeURIComponent(slug)}`}
                  className={`block ${authButtonSecondary} text-center no-underline`}
                >
                  Continue with Apple
                </Link>
              ) : null}
              <Link href={signInEmail} className={`block ${authButton} text-center no-underline`}>
                Create account
              </Link>
              <Link
                href={signInReturn}
                className={`block ${authButtonSecondary} text-center no-underline`}
              >
                Sign in
              </Link>
            </>
          )}
        </div>
      ) : null}
    </CustomerAuthShell>
  );
}
