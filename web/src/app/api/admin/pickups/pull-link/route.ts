import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { cardLinkBaseUrlV1 } from "@/lib/inventory/card-link-base";
import { pickupPullPageUrl } from "@/lib/pickup/pull-link";
import { dataStore } from "@/lib/storage/data-store";

/** The phone address for the current store's pull list. Staff only. */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    const store = await dataStore.getStore(scope.storeId);
    const slug = store?.storeSlug?.trim();
    if (!slug) return jsonError("This store has no public address.", 400);
    return jsonOk({ url: pickupPullPageUrl(cardLinkBaseUrlV1(), slug) });
  } catch (err) {
    return handleRouteError(err);
  }
}
