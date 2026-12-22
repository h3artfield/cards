import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import {
  pickupCardsLeftOff,
  pickupMailStoreName,
  pickupNoteEmail,
  pickupReadyEmail,
  sendPickupCustomerMail,
} from "@/lib/pickup/order-mail";
import { dataStore } from "@/lib/storage/data-store";

/** Email the customer that the pickup is ready, or send them a note about the order. */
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
    const body = (await req.json().catch(() => ({}))) as { kind?: string; message?: string };
    const reservation = await dataStore.getPickupReservation(id);
    if (!reservation || reservation.storeId !== scope.storeId) {
      return jsonError("Pickup order not found", 404);
    }
    if (reservation.status === "cancelled" || reservation.status === "expired") {
      return jsonError("This order is closed.", 409);
    }

    const store = await dataStore.getSettings(scope.storeId);
    const name = pickupMailStoreName(store);

    if (body.kind === "note") {
      const message = body.message?.trim() ?? "";
      if (!message) return jsonError("Write the note before sending it.", 400);
      if (message.length > 2000) return jsonError("That note is too long.", 400);
      try {
        await sendPickupCustomerMail(store, reservation, pickupNoteEmail({ reservation, storeName: name, message }));
      } catch (err) {
        return jsonError(err instanceof Error ? err.message : "The email was not sent.", 502);
      }
      return jsonOk({ reservation });
    }

    if (body.kind !== "ready") return jsonError("Choose the ready email or a note.", 400);

    const [notes, inventory] = await Promise.all([
      dataStore.listPickupMissingNotes(scope.storeId),
      dataStore.getInventory(scope.storeId),
    ]);
    const leftOff = pickupCardsLeftOff(reservation, notes, inventory);
    try {
      await sendPickupCustomerMail(
        store,
        reservation,
        pickupReadyEmail({ reservation, storeName: name, leftOff }),
      );
    } catch (err) {
      return jsonError(err instanceof Error ? err.message : "The email was not sent.", 502);
    }
    const updated = await dataStore.savePickupReservation({
      ...reservation,
      readyEmailSentAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    return jsonOk({ reservation: updated, leftOff });
  } catch (err) {
    return handleRouteError(err);
  }
}
