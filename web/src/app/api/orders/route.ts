import { NextRequest } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { requireStoreScope } from "@/lib/admin-auth";
import { DEFAULT_STORE_ID } from "@/lib/firebase/collections";
import { readAdminSessionFromRequest } from "@/lib/auth/admin-session";
import {
  buildOrderCustomerSnapshot,
  customerCanSubmit,
  customerCanViewOrderHistory,
  getCustomerSession,
  loadCustomer,
  requireCustomerSession,
  resolveStoreForSlug,
} from "@/lib/auth/customer-auth";
import {
  bindCustomerToStore,
  boundStoreName,
  customerCanActAtStore,
  storeMismatchResponse,
} from "@/lib/auth/customer-store-binding";
import { resolveStoreCustomerSettings } from "@/lib/customer-auth-config";
import { dataStore } from "@/lib/storage/data-store";
import { createSaleRecordStore } from "@/lib/inventory/sale-records";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import type { BuybackOrder, PickupReservation } from "@/lib/types";
import { NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const session = requireCustomerSession(req);
    if (session instanceof NextResponse) return session;

    const body = await req.json();
    const storeSlug =
      body.storeSlug != null ? String(body.storeSlug).trim() : undefined;

    const customer = await loadCustomer(session.customerId);
    if (!customer) return jsonError("Customer not found", 404);

    if (customer.isGuest || customer.authProviders.includes("guest")) {
      return jsonError("Create an account to scan cards", 403);
    }

    let store = storeSlug ? await resolveStoreForSlug(storeSlug) : null;
    if (storeSlug && !store) return jsonError("Store not found", 404);
    if (store && !customerCanActAtStore(customer, store.id)) {
      return storeMismatchResponse(await boundStoreName(customer));
    }
    if (!store && customer.storeId) {
      store = await dataStore.getStore(customer.storeId);
    }
    if (!store) {
      return jsonError("Start from your store's page to scan cards", 400);
    }

    const bound = await bindCustomerToStore(customer, store.id);
    const storeId = store.id;

    const settings = resolveStoreCustomerSettings(store);
    if (!customerCanSubmit(bound, settings.emailVerificationMode)) {
      return jsonError("Verify your email before scanning cards", 403);
    }

    const now = new Date().toISOString();
    const orderNumber = await dataStore.nextOrderNumber(storeId);

    const order: BuybackOrder = {
      id: uuidv4(),
      orderNumber,
      customerId: bound.id,
      storeId,
      storeSlug: storeSlug ?? store.storeSlug,
      customer: buildOrderCustomerSnapshot(bound),
      status: "draft",
      createdAt: now,
      manualReviewCount: 0,
    };

    await dataStore.saveOrder(order);
    return jsonOk({ order });
  } catch (err) {
    return handleRouteError(err);
  }
}

type CustomerPurchase = {
  id: string;
  at: string;
  title: string;
  status: string;
  total: number;
  lines: { name: string; quantity: number }[];
};

function purchaseStatus(status: PickupReservation["status"]): string {
  if (status === "completed") return "Picked up";
  if (status === "active") return "Ready for pickup";
  if (status === "cancelled") return "Cancelled";
  return "Expired";
}

/** Cards this customer bought at the store: pickup orders, then register sales not already listed. */
async function customerPurchases(storeSlug: string, customerId: string): Promise<CustomerPurchase[]> {
  const store = await resolveStoreForSlug(storeSlug);
  if (!store) return [];
  const reservations = (await dataStore.getPickupReservations(store.id)).filter(
    (reservation) => reservation.customerId === customerId,
  );
  const coveredOrders = new Set(
    reservations.map((reservation) => reservation.shopifyOrderId).filter((id): id is string => Boolean(id)),
  );
  const fromReservations: CustomerPurchase[] = reservations.map((reservation) => ({
    id: reservation.id,
    at: reservation.createdAt,
    title: reservation.draftOrderName?.trim() || "Purchase",
    status: purchaseStatus(reservation.status),
    total: reservation.subtotal,
    lines: reservation.lines.map((line) => ({ name: line.displayName, quantity: line.quantity })),
  }));
  let fromSales: CustomerPurchase[] = [];
  try {
    const sales = await createSaleRecordStore().listForCustomer(store.id, customerId);
    const groups = new Map<string, typeof sales>();
    for (const sale of sales) {
      if (sale.shopifyOrderId && coveredOrders.has(sale.shopifyOrderId)) continue;
      const key = sale.shopifyOrderId || sale.id;
      const group = groups.get(key) ?? [];
      group.push(sale);
      groups.set(key, group);
    }
    fromSales = [...groups.values()].map((group) => {
      const first = group[0];
      const total = group.reduce((sum, sale) => sum + sale.unitPrice * sale.quantity, 0);
      return {
        id: first.shopifyOrderId || first.id,
        at: first.at,
        title: group.length === 1 ? first.productName || first.name : `${group.length} cards`,
        status: "Purchased",
        total: Math.round(total * 100) / 100,
        lines: group.map((sale) => ({ name: sale.productName || sale.name, quantity: sale.quantity })),
      };
    });
  } catch {
    fromSales = [];
  }
  return [...fromReservations, ...fromSales]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 50);
}

export async function GET(req: NextRequest) {
  try {
    const customerIdParam = req.nextUrl.searchParams.get("customerId");
    const adminSession = readAdminSessionFromRequest(req);
    const customerSession = getCustomerSession(req);

    if (adminSession) {
      if (customerIdParam) {
        const scope = requireStoreScope(adminSession, req);
        if (scope instanceof Response) return scope;
        const orders = (await dataStore.getOrdersByCustomer(customerIdParam)).filter(
          (order) => (order.storeId?.trim() || DEFAULT_STORE_ID) === scope.storeId,
        );
        return jsonOk({ orders });
      }
      return jsonError("customerId is required for admin order lookup", 400);
    }

    if (!customerSession) {
      return jsonError("Unauthorized", 401);
    }

    if (customerIdParam && customerIdParam !== customerSession.customerId) {
      return jsonError("Forbidden", 403);
    }

    const customer = await loadCustomer(customerSession.customerId);
    if (!customer) return jsonError("Unauthorized", 401);

    const storeSlug = req.nextUrl.searchParams.get("store")?.trim();
    const store = storeSlug
      ? await resolveStoreForSlug(storeSlug)
      : customer.storeId ? await dataStore.getStore(customer.storeId) : null;
    if ((storeSlug || customer.storeId) && !store) return jsonError("Store not found", 404);
    if (store) {
      if (!customerCanActAtStore(customer, store.id)) return storeMismatchResponse();
      const settings = resolveStoreCustomerSettings(store);
      if (!customerCanViewOrderHistory(customer, settings.emailVerificationMode)) {
        return jsonError("Verify your email to view order history", 403);
      }
    }

    const orders = (await dataStore.getOrdersByCustomer(customerSession.customerId)).filter(
      (order) => !store || (order.storeId?.trim() || DEFAULT_STORE_ID) === store.id,
    );
    const purchases = storeSlug
      ? await customerPurchases(storeSlug, customerSession.customerId)
      : [];
    return jsonOk({ orders, purchases });
  } catch (err) {
    return handleRouteError(err);
  }
}
