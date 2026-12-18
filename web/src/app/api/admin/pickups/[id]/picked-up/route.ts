import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { settleCounterPickup } from "@/lib/pickup/counter-local";
import { dataStore } from "@/lib/storage/data-store";

/** Records that a paid-online pickup order was handed to the customer. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const { id } = await params;
    const reservation = await dataStore.getPickupReservation(id);
    if (!reservation || reservation.storeId !== scope.storeId) {
      return jsonError("Pickup order not found", 404);
    }
    if (reservation.fulfillment === "counter") {
      const body = await req.json().catch(() => null);
      if (body?.paymentCollected !== true) return jsonError("Confirm payment at the register first.", 400);
      try {
        const updated = await settleCounterPickup(reservation, "complete");
        if (updated.status !== "completed") return jsonError("The hold has expired or was cancelled.", 409);
        return jsonOk({ reservation: updated });
      } catch {
        return jsonError("Check stock and the pickup status before confirming handoff.", 409);
      }
    }
    if (reservation.status !== "completed") {
      return jsonError("This order hasn't been paid yet.", 409);
    }

    const now = new Date().toISOString();
    const updated = await dataStore.savePickupReservation({
      ...reservation,
      pickedUpAt: reservation.pickedUpAt ?? now,
      updatedAt: now,
    });
    return jsonOk({ reservation: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
