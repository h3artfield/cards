import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonError } from "@/lib/api-utils";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { agentAvailableTo } from "@/lib/shop-assistant/agent-handle";
import { CUSTOMER_RATE_LIMIT, CUSTOMER_RATE_WINDOW_MS, handleCustomerLookup } from "@/lib/shop-assistant/customer-handle";
import { getStaffContext } from "@/lib/staff/owner-access";
import { customerSources } from "./sources";

/**
 * Opens one picked customer's store credit, purchases or buybacks on the
 * person's own screen. Body: `{ tool, customerId }`, and for purchases the sales lookups' period fields (`period`, `date`, `from`, `to`).
 *
 * The store always comes from the session. The customer must belong to that
 * store exactly. Nothing returned here is ever sent to a model.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    const { staff, setupNeeded } = await getStaffContext(req, scope.storeId);
    const body: unknown = await req.json().catch(() => null);
    const result = await handleCustomerLookup(
      { body, storeId: scope.storeId, session: auth, staff, signedIn: agentAvailableTo({ session: auth, staff, setupNeeded }) },
      {
        sources: customerSources,
        now: () => new Date(),
        allow: (key) => checkRateLimit(key, CUSTOMER_RATE_LIMIT, CUSTOMER_RATE_WINDOW_MS),
        audit: (line) => console.info(JSON.stringify(line)),
      },
    );
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    console.warn("[shop-agent-customer] request failed before it could be handled");
    return jsonError("Couldn't open that just now. Try again in a moment.", 500);
  }
}
