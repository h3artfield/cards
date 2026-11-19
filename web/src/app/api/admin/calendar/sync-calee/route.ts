import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonOk } from "@/lib/api-utils";
import { syncCaleeEventsIntoStore } from "@/lib/store-calendar/calee-sync";
import { dataStore } from "@/lib/storage/data-store";

/** Pull the Shopify Calee calendar into the app Events tab. */
export async function POST(request: NextRequest) {
  try {
    const auth = requireAdminSession(request);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, request);
    if (scope instanceof Response) return scope;

    const result = await syncCaleeEventsIntoStore(scope.storeId);
    await dataStore.logAdminAction({
      action: "sync_calee_calendar",
      upserted: result.upserted,
      removed: result.removed,
      removedAppOnly: result.removedAppOnly,
      totalFromCalee: result.totalFromCalee,
      totalOccurrences: result.totalOccurrences,
    });
    return jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
