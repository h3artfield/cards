import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonOk } from "@/lib/api-utils";

/**
 * The app calendar is the store calendar. Pulling the old Shopify list back in
 * restored events that had been deleted, so this no longer changes anything.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = requireAdminSession(request);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, request);
    if (scope instanceof Response) return scope;
    return jsonOk({ disabled: true, upserted: 0, removed: 0 });
  } catch (err) {
    return handleRouteError(err);
  }
}
