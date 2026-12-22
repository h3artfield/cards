import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonOk } from "@/lib/api-utils";
import {
  syncPickupReservations,
  syncPickupReservationsIfStale,
} from "@/lib/pickup/reservations";
import { pickupPullDetails } from "@/lib/pickup/pull-list";
import { pickupLinesSoldElsewhere, pickupShelfLocations } from "@/lib/pickup/shelf-locations";
import { supportsCounterPickup } from "@/lib/pickup/counter";
import { dataStore } from "@/lib/storage/data-store";

/** Pickup orders for the store; `?sync=1` checks every open one against Shopify now. */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    let sync = null;
    if (req.nextUrl.searchParams.get("sync") === "1") {
      sync = await syncPickupReservations(scope.storeId);
    } else {
      await syncPickupReservationsIfStale(scope.storeId);
    }

    const [reservations, settings, missingNotes] = await Promise.all([
      dataStore.getPickupReservations(scope.storeId),
      dataStore.getSettings(scope.storeId),
      dataStore.listPickupMissingNotes(scope.storeId),
    ]);
    // Where each card to be pulled is on the shelf. Inventory is read only when something is waiting.
    const waiting = reservations.some((r) => r.status === "active" || (r.payOnline === true && r.status === "completed" && !r.pickedUpAt));
    const inventory = waiting ? await dataStore.getInventory(scope.storeId) : [];
    const locations = waiting ? pickupShelfLocations(reservations, inventory, scope.storeId) : {};
    const soldElsewhere = waiting ? pickupLinesSoldElsewhere(reservations, inventory, scope.storeId) : {};
    const details = waiting ? pickupPullDetails(reservations, inventory, scope.storeId) : {};
    return jsonOk({
      reservations,
      locations,
      soldElsewhere,
      details,
      sync,
      counterPickup: supportsCounterPickup(settings),
      shopDomain: settings.shopifyIntegration?.shopDomain ?? null,
      missingNotes: missingNotes.slice(0, 40),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
