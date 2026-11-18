import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { createSaleRecordStore } from "@/lib/inventory/sale-records";
import { groupSalesIntoOrders, type TicketLabel } from "@/lib/admin/sales-orders";
import { storeDay } from "@/lib/reports/daily-reports";
import { dataStore } from "@/lib/storage/data-store";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;

/** Sold cards grouped into orders, for the Orders page. Read only. */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const params = req.nextUrl.searchParams;
    const toDay = params.get("to") || storeDay(new Date().toISOString());
    const fromDay =
      params.get("from") || storeDay(new Date(Date.now() - (DEFAULT_DAYS - 1) * 86_400_000).toISOString());
    if (!DAY.test(fromDay) || !DAY.test(toDay)) return jsonError("Dates must look like 2026-11-17.");
    if (fromDay > toDay) return jsonError("The start date is after the end date.");
    const spanDays = (Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000;
    if (spanDays >= MAX_DAYS) return jsonError("Pick a range of a year or less.");

    const records = await createSaleRecordStore().listBetween(scope.storeId, fromDay, toDay);
    const tickets = new Map<string, TicketLabel>();
    if (records.some((r) => r.ticketId)) {
      for (const t of await dataStore.getShopTickets(scope.storeId)) {
        tickets.set(t.id, { ticketNumber: t.ticketNumber, customerName: t.customerName });
      }
    }
    return jsonOk({ fromDay, toDay, orders: groupSalesIntoOrders(records, tickets) });
  } catch (err) {
    return handleRouteError(err);
  }
}
