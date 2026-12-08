import type { NextRequest } from "next/server";
import type { CustomerEmailVerificationMode, StoreSettings } from "./types";
import {
  getPublicRequestOriginFromParts,
} from "./app-url";

export function isGoogleAuthEnabled(): boolean {
  return (
    process.env.AUTH_GOOGLE_ENABLED !== "false" &&
    Boolean(process.env.GOOGLE_CLIENT_ID?.trim()) &&
    Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim())
  );
}

export function isAppleAuthEnabled(): boolean {
  return (
    process.env.AUTH_APPLE_ENABLED === "true" &&
    Boolean(process.env.APPLE_CLIENT_ID?.trim())
  );
}

export function isCustomerEmailVerificationEnabled(): boolean {
  return process.env.CUSTOMER_EMAIL_VERIFICATION_ENABLED !== "false";
}

export function resolveStoreCustomerSettings(store: StoreSettings): {
  guestModeEnabled: boolean;
  emailVerificationMode: CustomerEmailVerificationMode;
} {
  return {
    guestModeEnabled:
      store.customerGuestModeEnabled === true &&
      process.env.CUSTOMER_GUEST_MODE_ENABLED === "true",
    emailVerificationMode:
      store.customerEmailVerificationMode ?? "required_before_submit",
  };
}

export function googleRedirectUri(): string {
  const configured = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (configured) return configured;
  const base =
    process.env.APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    "http://localhost:3000";
  return `${base.replace(/\/$/, "")}/api/auth/google/callback`;
}

/**
 * Always prefer the registered GOOGLE_REDIRECT_URI so Google accepts the
 * callback on every public host (kiosk subdomain, Cloud Run URL, etc.).
 * Session cookies are restored on the start host via customer-auth handoff.
 */
export function googleRedirectUriForRequest(req: NextRequest): string {
  const configured = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (configured) return configured;
  const origin = getPublicRequestOriginFromParts({
    url: req.url,
    forwardedHost: req.headers.get("x-forwarded-host"),
    forwardedProto: req.headers.get("x-forwarded-proto"),
    host: req.headers.get("host"),
  });
  return `${origin.replace(/\/$/, "")}/api/auth/google/callback`;
}

export function publicRequestOrigin(req: NextRequest): string {
  return getPublicRequestOriginFromParts({
    url: req.url,
    forwardedHost: req.headers.get("x-forwarded-host"),
    forwardedProto: req.headers.get("x-forwarded-proto"),
    host: req.headers.get("host"),
  });
}

export function originFromGoogleRedirectUri(redirectUri: string): string {
  return new URL(redirectUri).origin;
}

function originFromEnvUrl(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/** Hosts that may receive the post-Google session (kiosk, APP_URL, etc.). */
export function allowedAuthReturnOrigins(): Set<string> {
  const origins = new Set<string>();
  const candidates = [
    process.env.GOOGLE_REDIRECT_URI,
    process.env.APP_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.CARD_LINK_BASE_URL,
    process.env.NEXT_PUBLIC_CARD_LINK_BASE_URL,
    process.env.WEB_URL,
  ];
  for (const candidate of candidates) {
    const origin = originFromEnvUrl(candidate);
    if (origin) origins.add(origin);
  }
  return origins;
}

export function isAllowedAuthReturnOrigin(origin: string): boolean {
  try {
    const normalized = new URL(origin).origin;
    if (allowedAuthReturnOrigins().has(normalized)) return true;
    // Local / tunnel development: allow any http(s) localhost origin.
    const host = new URL(normalized).hostname;
    if (host === "localhost" || host === "127.0.0.1") return true;
    return false;
  } catch {
    return false;
  }
}

export function googleAuthErrorMessage(code: string): string {
  switch (code) {
    case "google_cancelled":
      return "Google sign-in was cancelled.";
    case "google_failed":
      return "Google sign-in failed. Try again or use email sign-in.";
    case "google_profile":
      return "Could not read your Google profile. Try again.";
    case "account_conflict":
      return "This Google account does not match the email account on file. Contact the store for help.";
    case "wrong_store":
      return "This account is registered at another store. Sign in from that store's page, or use a different email here.";
    case "store_required":
      return "Start from your store's page to sign in.";
    default:
      return "Sign-in failed. Try again.";
  }
}
