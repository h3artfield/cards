import { NextRequest } from "next/server";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { pickupLinesSoldElsewhere, pickupShelfLocations } from "@/lib/pickup/shelf-locations";
import { pickupPullCards, pickupPullDetails, pickupStillToPull } from "@/lib/pickup/pull-list";
import { pickupPullTokenReservation } from "@/lib/pickup/pull-link";
import { dataStore } from "@/lib/storage/data-store";

/** One order's pull list, opened from that order's QR. The code in the link is the permission. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await ctx.params;
    const reservationId = pickupPullTokenReservation(req.nextUrl.searchParams.get("t") ?? "");
    if (!reservationId) return jsonError("This code has expired. Scan the pickup screen again.", 403);
    const store = await dataStore.getStoreBySlug(slug);
    if (!store) return jsonError("Store not found.", 404);
    const reservation = await dataStore.getPickupReservation(reservationId);
    if (!reservation || reservation.storeId !== store.id) {
      return jsonError("This code has expired. Scan the pickup screen again.", 403);
    }
    const waiting = pickupStillToPull(reservation);
    const inventory = waiting ? await dataStore.getInventory(store.id) : [];
    const locations = waiting ? pickupShelfLocations([reservation], inventory, store.id) : {};
    const soldElsewhere = waiting ? pickupLinesSoldElsewhere([reservation], inventory, store.id) : {};
    return jsonOk({
      orderName: reservation.draftOrderName,
      customerName: reservation.customerName?.trim() || "Online customer",
      cards: waiting
        ? pickupPullCards([reservation], locations, soldElsewhere, pickupPullDetails([reservation], inventory, store.id))
        : [],
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
