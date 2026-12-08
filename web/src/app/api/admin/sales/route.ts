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

/** YYYY-MM-DD and a day that exists: 2026-02-30 is not one. */
function isRealDay(day: string): boolean {
  if (!DAY.test(day)) return false;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}

function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Sold cards grouped into orders, for the Orders page. Read only. */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const params = req.nextUrl.searchParams;
    const toDay = params.get("to") || storeDay(new Date().toISOString());
    if (!isRealDay(toDay)) return jsonError("Dates must be real days, like 2026-11-17.");
    const fromDay = params.get("from") || shiftDay(toDay, -(DEFAULT_DAYS - 1));
    if (!isRealDay(fromDay)) return jsonError("Dates must be real days, like 2026-11-17.");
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
    const sold = records.filter((record) => !(record.inferred && record.origin === "shopify_quantity" && !record.shopifyOrderId));
    return jsonOk({ fromDay, toDay, orders: groupSalesIntoOrders(sold, tickets) });
  } catch (err) {
    return handleRouteError(err);
  }
}
