import type { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonError } from "@/lib/api-utils";
import { requireStoreSettings } from "@/lib/staff/owner-access";
import { dataStore } from "@/lib/storage/data-store";
import { reservedQuantities } from "@/lib/pickup/reservations";
import { posSnapshot } from "@/lib/inventory/pos-export";

export async function GET(request: NextRequest) {
  try {
    const auth = requireAdminSession(request);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, request);
    if (scope instanceof Response) return scope;
    const { storeId } = scope;
    // This query parameter can only veto a stale download, never select the tenant.
    if (
      request.nextUrl.searchParams.has("storeId") ||
      request.nextUrl.searchParams.get("expectedStoreId") !== storeId
    ) {
      return jsonError("The selected shop changed. Refresh Settings before exporting.", 409);
    }
    const denied = await requireStoreSettings(request, auth, storeId);
    if (denied) return denied;
    const [items, pickups] = await Promise.all([
      dataStore.getInventory(storeId),
      dataStore.getPickupReservations(storeId),
    ]);
    const held = reservedQuantities(pickups.filter((row) => row.storeId === storeId));
    const snapshot = posSnapshot(storeId, items, held);
    const stamp = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
    return new Response(snapshot.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="inventory-${stamp}Z.csv"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Inventory-Rows": String(snapshot.count),
        "X-Inventory-Available": String(snapshot.available),
      },
    });
  } catch {
    return jsonError("Could not prepare the inventory file. Check the shop's counts and try again.", 500);
  }
}
