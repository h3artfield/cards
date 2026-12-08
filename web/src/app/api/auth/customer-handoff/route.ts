import { NextRequest, NextResponse } from "next/server";
import {
  createCustomerSessionToken,
  customerSessionCookieHeader,
} from "@/lib/auth/customer-session";
import { parseCustomerAuthHandoffToken } from "@/lib/auth/customer-auth-handoff";
import { publicRequestOrigin } from "@/lib/customer-auth-config";
import type { CustomerSession } from "@/lib/types";

function safeNextPath(path: string): string {
  if (!path.startsWith("/") || path.includes("://")) return "/";
  return path;
}

/** Redeem a short-lived Google OAuth handoff on the host the user started on. */
export async function GET(req: NextRequest) {
  const origin = publicRequestOrigin(req);
  const token = req.nextUrl.searchParams.get("token")?.trim() ?? "";
  const parsed = parseCustomerAuthHandoffToken(token);
  if (!parsed) {
    return NextResponse.redirect(`${origin}/?auth_error=google_failed`);
  }

  const session: CustomerSession = {
    customerId: parsed.customerId,
    email: parsed.email,
    role: "customer",
  };
  const sessionToken = createCustomerSessionToken(session);
  const next = safeNextPath(parsed.nextPath);
  const dest = new URL(next, origin);
  if (!dest.searchParams.has("signed_in")) {
    dest.searchParams.set("signed_in", "google");
  }

  return NextResponse.redirect(dest.toString(), {
    headers: {
      "Set-Cookie": customerSessionCookieHeader(sessionToken),
    },
  });
}
