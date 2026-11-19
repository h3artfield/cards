import { NextRequest } from "next/server";
import { dataStore } from "@/lib/storage/data-store";
import { sanitizeCustomers } from "@/lib/auth/sanitize-customer";
import {
  requireAdminSession,
  requireStoreScope,
} from "@/lib/admin-auth";
import { jsonOk, handleRouteError } from "@/lib/api-utils";
import { storeCustomerList } from "@/lib/trade-credit/shopify-credit";

/**
 * `?include=shopify` adds the store's Shopify customers, for the lists that
 * look people up (the Customers report, the assistant). The Register keeps
 * the app's own accounts: a ticket needs one.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;

    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    if (req.nextUrl.searchParams.get("include") === "shopify") {
      const { customers, shopify, complete } = await storeCustomerList(scope.storeId);
      return jsonOk({ customers: sanitizeCustomers(customers), shopify, complete });
    }
    const customers = await dataStore.getCustomers(scope.storeId);
    return jsonOk({ customers: sanitizeCustomers(customers) });
  } catch (err) {
    return handleRouteError(err);
  }
}
