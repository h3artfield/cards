import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { recordPickupInventoryRemoval } from "@/lib/inventory/remove-copy";
import { removePickupLine } from "@/lib/pickup/reservations";
import { formatShopifyApiErrorMessage } from "@/lib/shopify/client";
import { getStaffContext } from "@/lib/staff/owner-access";
import { dataStore } from "@/lib/storage/data-store";

/** Takes one missing card off a pickup. The rest of the order stays. */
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
    const body = (await req.json().catch(() => ({}))) as {
      inventoryItemId?: string;
      removeFromInventory?: boolean;
    };
    const inventoryItemId = body.inventoryItemId?.trim();
    if (!inventoryItemId) return jsonError("Choose the card that is missing", 400);

    const reservation = await dataStore.getPickupReservation(id);
    if (!reservation || reservation.storeId !== scope.storeId) {
      return jsonError("Pickup order not found", 404);
    }
    const line = reservation.lines.find((row) => row.inventoryItemId === inventoryItemId);
    if (!line) return jsonError("That card is not on this order.", 404);

    let author: { name: string; staffId?: string } | null = null;
    if (body.removeFromInventory) {
      const staff = await getStaffContext(req, scope.storeId);
      if (staff.staff?.name.trim()) {
        author = { name: staff.staff.name.trim(), staffId: staff.staff.staffId };
      } else if (staff.setupNeeded) {
        author = { name: "Store owner" };
      } else {
        return jsonError("Sign in with your PIN before removing a card from inventory.", 400);
      }
    }

    let updated;
    try {
      updated = await removePickupLine(reservation, inventoryItemId);
    } catch (err) {
      return jsonError(formatShopifyApiErrorMessage(err), 409);
    }

    if (!author) return jsonOk({ reservation: updated });

    try {
      await recordPickupInventoryRemoval({
        storeId: scope.storeId,
        inventoryItemId,
        cardName: line.displayName,
        authorName: author.name,
        authorStaffId: author.staffId,
        orderId: reservation.id,
        orderNumber: reservation.draftOrderName,
      });
      return jsonOk({ reservation: updated });
    } catch (err) {
      console.error("[pickups] card left the order but inventory removal was not saved:", err);
      return jsonOk({
        reservation: updated,
        warning:
          "That card is off the order, but it could not be taken out of inventory. Tell the owner before selling it again.",
      });
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
