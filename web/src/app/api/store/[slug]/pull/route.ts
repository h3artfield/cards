import { NextRequest } from "next/server";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { pickupLinesSoldElsewhere, pickupShelfLocations } from "@/lib/pickup/shelf-locations";
import { pickupPullCards, pickupStillToPull } from "@/lib/pickup/pull-list";
import { pickupPullTokenSlug } from "@/lib/pickup/pull-link";
import { dataStore } from "@/lib/storage/data-store";

/** The pull list a phone opens from the pickup-screen QR. The code in the link is the permission. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await ctx.params;
    const token = req.nextUrl.searchParams.get("t") ?? "";
    const allowed = pickupPullTokenSlug(token);
    if (!allowed || allowed.toLowerCase() !== slug.trim().toLowerCase()) {
      return jsonError("This code has expired. Scan the pickup screen again.", 403);
    }
    const store = await dataStore.getStoreBySlug(slug);
    if (!store) return jsonError("Store not found.", 404);
    const reservations = await dataStore.getPickupReservations(store.id);
    const waiting = reservations.some(pickupStillToPull);
    const inventory = waiting ? await dataStore.getInventory(store.id) : [];
    const locations = waiting ? pickupShelfLocations(reservations, inventory, store.id) : {};
    const soldElsewhere = waiting ? pickupLinesSoldElsewhere(reservations, inventory, store.id) : {};
    return jsonOk({ cards: pickupPullCards(reservations, locations, soldElsewhere) });
  } catch (err) {
    return handleRouteError(err);
  }
}
