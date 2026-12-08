import { NextRequest, NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import {
  createCustomerSessionToken,
  customerSessionCookieHeader,
} from "@/lib/auth/customer-session";
import { createCustomerAuthHandoffToken } from "@/lib/auth/customer-auth-handoff";
import {
  resolveStoreForSlug,
  touchCustomerLogin,
} from "@/lib/auth/customer-auth";
import { customerCanActAtStore } from "@/lib/auth/customer-store-binding";
import { mergeGoogleOAuthCustomer } from "@/lib/auth/google-oauth-customer";
import { normalizeCustomer } from "@/lib/auth/normalize-customer";
import {
  googleRedirectUri,
  googleRedirectUriForRequest,
  isAllowedAuthReturnOrigin,
  originFromGoogleRedirectUri,
  publicRequestOrigin,
  isGoogleAuthEnabled,
} from "@/lib/customer-auth-config";
import { dataStore } from "@/lib/storage/data-store";
import type { CustomerSession } from "@/lib/types";

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
}

interface GoogleUserInfo {
  sub: string;
  email?: string;
  email_verified?: boolean;
  given_name?: string;
  family_name?: string;
  name?: string;
}

function parseState(state: string | null): {
  storeSlug: string;
  redirectUri?: string;
  returnOrigin?: string;
  afterLoginPath?: string;
} {
  if (!state) return { storeSlug: "" };
  try {
    const parsed = JSON.parse(
      Buffer.from(state, "base64url").toString("utf8"),
    ) as {
      storeSlug?: string;
      redirectUri?: string;
      returnOrigin?: string;
      afterLoginPath?: string;
    };
    return {
      storeSlug: parsed.storeSlug?.trim() ?? "",
      redirectUri: parsed.redirectUri?.trim(),
      returnOrigin: parsed.returnOrigin?.trim(),
      afterLoginPath: parsed.afterLoginPath?.trim(),
    };
  } catch {
    return { storeSlug: "" };
  }
}

function safeAfterLoginPath(path: string | undefined, origin: string): string | null {
  if (!path?.startsWith("/")) return null;
  if (path.includes("://")) return null;
  try {
    return new URL(path, origin).toString();
  } catch {
    return null;
  }
}

function redirectAfterAuth(
  origin: string,
  storeSlug: string,
  afterLoginPath: string | undefined,
  query?: Record<string, string>,
): string {
  const target = safeAfterLoginPath(afterLoginPath, origin);
  if (target) {
    const url = new URL(target);
    if (query) {
      for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    }
    return url.toString();
  }
  return redirectToStore(origin, storeSlug, query);
}

function redirectToStore(
  origin: string,
  storeSlug: string,
  query?: Record<string, string>,
): string {
  const path = storeSlug ? `/s/${encodeURIComponent(storeSlug)}` : "/";
  const url = new URL(path, origin);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      url.searchParams.set(k, v);
    }
  }
  return url.toString();
}

function resolvePostAuthOrigin(
  returnOrigin: string | undefined,
  stateRedirectUri: string | undefined,
  redirectUri: string,
  req: NextRequest,
): string {
  if (returnOrigin && isAllowedAuthReturnOrigin(returnOrigin)) {
    return new URL(returnOrigin).origin;
  }
  if (stateRedirectUri) {
    return originFromGoogleRedirectUri(redirectUri);
  }
  return publicRequestOrigin(req);
}

export async function GET(req: NextRequest) {
  if (!isGoogleAuthEnabled()) {
    return NextResponse.json({ error: "Google sign-in is not enabled" }, { status: 404 });
  }

  const code = req.nextUrl.searchParams.get("code");
  const error = req.nextUrl.searchParams.get("error");
  const {
    storeSlug,
    redirectUri: stateRedirectUri,
    returnOrigin: stateReturnOrigin,
    afterLoginPath,
  } = parseState(req.nextUrl.searchParams.get("state"));
  const redirectUri =
    stateRedirectUri ||
    googleRedirectUriForRequest(req) ||
    googleRedirectUri();
  const postAuthOrigin = resolvePostAuthOrigin(
    stateReturnOrigin,
    stateRedirectUri,
    redirectUri,
    req,
  );
  const callbackOrigin = publicRequestOrigin(req);

  if (error || !code) {
    return NextResponse.redirect(
      redirectAfterAuth(postAuthOrigin, storeSlug, afterLoginPath, { auth_error: "google_cancelled" }),
    );
  }

  const clientId = process.env.GOOGLE_CLIENT_ID!.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET!.trim();

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    return NextResponse.redirect(
      redirectAfterAuth(postAuthOrigin, storeSlug, afterLoginPath, { auth_error: "google_failed" }),
    );
  }

  const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const profile = (await userRes.json()) as GoogleUserInfo;

  if (!userRes.ok || !profile.sub || !profile.email) {
    return NextResponse.redirect(
      redirectAfterAuth(postAuthOrigin, storeSlug, afterLoginPath, { auth_error: "google_profile" }),
    );
  }

  const email = profile.email.trim().toLowerCase();
  const store = await resolveStoreForSlug(storeSlug);
  if (!store) {
    return NextResponse.redirect(
      redirectAfterAuth(postAuthOrigin, storeSlug, afterLoginPath, { auth_error: "store_required" }),
    );
  }
  const now = new Date().toISOString();

  const byGoogle = (await dataStore.getCustomers()).find(
    (c) => c.googleProviderId === profile.sub,
  );
  const byEmailRaw = await dataStore.getCustomerByEmail(email);
  const byEmail = byEmailRaw ? normalizeCustomer(byEmailRaw) : null;

  const existingAccount = byGoogle ?? byEmail;
  if (existingAccount && !customerCanActAtStore(existingAccount, store.id)) {
    return NextResponse.redirect(
      redirectAfterAuth(postAuthOrigin, storeSlug, afterLoginPath, { auth_error: "wrong_store" }),
    );
  }

  const merged = mergeGoogleOAuthCustomer(
    {
      sub: profile.sub,
      email: profile.email,
      email_verified: profile.email_verified,
      given_name: profile.given_name,
      family_name: profile.family_name,
      name: profile.name,
    },
    byGoogle,
    byEmail,
    {
      storeId: store.id,
      now,
      newCustomerId: () => uuidv4(),
    },
  );

  if (!merged.ok) {
    return NextResponse.redirect(
      redirectAfterAuth(postAuthOrigin, storeSlug, afterLoginPath, {
        auth_error: "account_conflict",
      }),
    );
  }

  const customer = merged.customer;

  await dataStore.upsertCustomer(customer);
  const loggedIn = await touchCustomerLogin(customer);

  const session: CustomerSession = {
    customerId: loggedIn.id,
    email: loggedIn.email,
    role: "customer",
  };

  const postLoginPath =
    (afterLoginPath?.startsWith("/") && !afterLoginPath.includes("://")
      ? afterLoginPath
      : null) ??
    (storeSlug ? `/s/${encodeURIComponent(storeSlug)}?signed_in=google` : "/?signed_in=google");

  // Cookie must be set on the host the shopper started on (e.g. kiosk subdomain).
  if (postAuthOrigin !== callbackOrigin) {
    const handoff = createCustomerAuthHandoffToken({
      session,
      nextPath: postLoginPath,
    });
    const handoffUrl = new URL("/api/auth/customer-handoff", postAuthOrigin);
    handoffUrl.searchParams.set("token", handoff);
    return NextResponse.redirect(handoffUrl.toString());
  }

  const token = createCustomerSessionToken(session);
  const postLoginTarget =
    safeAfterLoginPath(afterLoginPath, postAuthOrigin) ??
    redirectToStore(postAuthOrigin, storeSlug, { signed_in: "google" });
  return NextResponse.redirect(postLoginTarget, {
    headers: {
      "Set-Cookie": customerSessionCookieHeader(token),
    },
  });
}
