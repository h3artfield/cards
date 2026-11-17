import type { AdminSession } from "../types";
import { CUSTOMER_ID_MAX_CHARS, isCustomerToolId, readCustomerLookupArgs, runCustomerLookup, type CustomerSources, type CustomerToolId } from "./customer-lookups";
import type { ShopAnswer } from "./types";

/**
 * The one route that accepts a customer id from the browser: it opens a
 * picked customer's store credit, purchases or buybacks on the person's own
 * screen. The model cannot call it and never sees what it returns.
 */

export const CUSTOMER_RATE_LIMIT = 30;
export const CUSTOMER_RATE_WINDOW_MS = 60_000;

export type CustomerLookupOutcome = "shown" | "sign_in_needed" | "rate_limited" | "bad_request" | "not_this_store" | "unavailable" | "error";

/** One line per request. Never the customer id, a name, or anything that was shown. */
export type CustomerLookupAudit = {
  severity: "INFO" | "WARNING";
  event: "shop_agent_customer";
  userId: string;
  staffId: string | null;
  storeId: string;
  tool: CustomerToolId | null;
  outcome: CustomerLookupOutcome;
  rows: number;
  ms: number;
};

export type CustomerLookupInput = {
  body: unknown;
  /** From the signed-in session's store scope. Never from the body. */
  storeId: string;
  session: Pick<AdminSession, "userId" | "role">;
  staff: { staffId: string; role?: string } | null;
  /** The same rule as the assistant itself: a person signed in with their PIN. */
  signedIn: boolean;
};

export type CustomerLookupDeps = {
  sources: CustomerSources;
  now: () => Date;
  allow: (key: string) => boolean;
  audit: (line: CustomerLookupAudit) => void;
};

export type CustomerLookupResponse =
  | { status: 200; body: { tool: CustomerToolId; answer: ShopAnswer } }
  | { status: 400 | 403 | 404 | 429 | 500 | 503; body: { error: string } };

export async function handleCustomerLookup(input: CustomerLookupInput, deps: CustomerLookupDeps): Promise<CustomerLookupResponse> {
  const started = Date.now();
  let tool: CustomerToolId | null = null;
  const done = (outcome: CustomerLookupOutcome, response: CustomerLookupResponse, rows = 0): CustomerLookupResponse => {
    deps.audit({
      severity: outcome === "shown" || outcome === "bad_request" ? "INFO" : "WARNING",
      event: "shop_agent_customer",
      userId: input.session.userId,
      staffId: input.staff?.staffId ?? null,
      storeId: input.storeId,
      tool,
      outcome,
      rows,
      ms: Date.now() - started,
    });
    return response;
  };

  try {
    if (!input.signedIn) return done("sign_in_needed", { status: 403, body: { error: "Sign in with your PIN to open customer details." } });
    const person = input.staff?.staffId ?? input.session.userId;
    if (!deps.allow(`shop-agent-customer:${person}`)) return done("rate_limited", { status: 429, body: { error: "Too many requests at once. Wait a minute and try again." } });

    const body = input.body && typeof input.body === "object" && !Array.isArray(input.body) ? (input.body as Record<string, unknown>) : null;
    const customerId = body?.customerId;
    if (!body || !isCustomerToolId(body.tool) || typeof customerId !== "string" || !customerId.trim() || customerId.length > CUSTOMER_ID_MAX_CHARS) {
      return done("bad_request", { status: 400, body: { error: "Pick the customer again." } });
    }
    tool = body.tool;

    const args = readCustomerLookupArgs(body);
    if (!args.ok) return done("bad_request", { status: 400, body: { error: "Those days can't be read. Ask again." } });
    const result = await runCustomerLookup(tool, { storeId: input.storeId, customerId, args: args.args }, deps.sources, deps.now());
    if (!result.ok && result.reason === "bad_period") return done("bad_request", { status: 400, body: { error: result.message } });
    if (!result.ok && result.reason === "unavailable") return done("unavailable", { status: 503, body: { error: "That can't be looked up yet." } });
    // One answer for "no such customer" and "another store's customer", so the route cannot be used to find out which ids exist.
    if (!result.ok) return done("not_this_store", { status: 404, body: { error: "That customer isn't on file for this store. Pick them again." } });
    return done("shown", { status: 200, body: { tool, answer: result.answer } }, result.answer.rows?.length ?? 0);
  } catch {
    return done("error", { status: 500, body: { error: "Couldn't open that just now. Try again in a moment." } });
  }
}
