import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { cardLinkBaseUrlV1 } from "@/lib/inventory/card-link-base";
import { pickupPullPageUrl } from "@/lib/pickup/pull-link";
import { pickupStillToPull } from "@/lib/pickup/pull-list";
import { dataStore } from "@/lib/storage/data-store";

/** A phone address for each order still to pull. Staff only. */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    const store = await dataStore.getStore(scope.storeId);
    const slug = store?.storeSlug?.trim();
    if (!slug) return jsonError("This store has no public address.", 400);
    const reservations = await dataStore.getPickupReservations(scope.storeId);
    const urls: Record<string, string> = {};
    const base = cardLinkBaseUrlV1();
    for (const reservation of reservations) {
      if (!pickupStillToPull(reservation)) continue;
      urls[reservation.id] = pickupPullPageUrl(base, slug, reservation.id);
    }
    return jsonOk({ urls });
  } catch (err) {
    return handleRouteError(err);
  }
}
