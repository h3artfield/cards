import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { CustomerSession } from "../types";

const TTL_SECONDS = 2 * 60;

export type CustomerAuthHandoffPayload = {
  customerId: string;
  email: string;
  nextPath: string;
  exp: number;
  jti: string;
};

function handoffSecret(): string {
  return (
    process.env.CUSTOMER_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SECRET?.trim() ||
    "dev-customer-session-change-me"
  );
}

function signPayload(payload: string): string {
  return createHmac("sha256", handoffSecret()).update(payload).digest("base64url");
}

export function createCustomerAuthHandoffToken(input: {
  session: CustomerSession;
  nextPath: string;
  exp?: number;
  jti?: string;
}): string {
  const nextPath = input.nextPath.startsWith("/") ? input.nextPath : "/";
  const body: CustomerAuthHandoffPayload = {
    customerId: input.session.customerId,
    email: input.session.email,
    nextPath,
    exp: input.exp ?? Math.floor(Date.now() / 1000) + TTL_SECONDS,
    jti: input.jti ?? randomBytes(16).toString("base64url"),
  };
  const payload = Buffer.from(JSON.stringify(body)).toString("base64url");
  return `${payload}.${signPayload(payload)}`;
}

export function parseCustomerAuthHandoffToken(
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): CustomerAuthHandoffPayload | null {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = signPayload(payload);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as Partial<CustomerAuthHandoffPayload>;
    if (
      !parsed.customerId ||
      !parsed.email ||
      !parsed.nextPath ||
      !parsed.jti ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (!parsed.nextPath.startsWith("/") || parsed.nextPath.includes("://")) {
      return null;
    }
    if (parsed.exp < nowSeconds) return null;
    return {
      customerId: parsed.customerId,
      email: parsed.email,
      nextPath: parsed.nextPath,
      exp: parsed.exp,
      jti: parsed.jti,
    };
  } catch {
    return null;
  }
}
