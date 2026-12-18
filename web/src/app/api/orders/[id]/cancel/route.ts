import { NextRequest, NextResponse } from "next/server";
import {
  customerOwnsOrder,
  loadCustomer,
  requireCustomerSession,
} from "@/lib/auth/customer-auth";
import { sanitizeOrderForCustomer } from "@/lib/customer-order-view";
import { sendOrderCancelledEmails } from "@/lib/collection/sell-dropoff-email";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { cancelCustomerOrder } from "@/lib/orders/cancel-customer-order";
import { customerCanCancelOrder } from "@/lib/orders/customer-can-cancel";
import { dataStore } from "@/lib/storage/data-store";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = requireCustomerSession(req);
  if (session instanceof NextResponse) return session;

  const { id } = await params;
  const order = await dataStore.getOrder(id);
  if (!order) return jsonError("Order not found", 404);
  if (!customerOwnsOrder(session, order)) return jsonError("Forbidden", 403);
  if (!customerCanCancelOrder(order.status)) {
    return jsonError("This order can no longer be cancelled. Ask the shop.", 400);
  }

  let updated;
  try {
    updated = await cancelCustomerOrder(order);
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : "Could not cancel this order", 400);
  }

  try {
    const [customer, settings] = await Promise.all([
      loadCustomer(order.customerId),
      dataStore.getSettings(order.storeId),
    ]);
    if (customer && settings.id === order.storeId) {
      await sendOrderCancelledEmails({
        storeId: settings.id,
        storeName: settings.storeName,
        ownerEmail: settings.ownerEmail,
        customer,
        orderNumber: order.orderNumber,
      });
    }
  } catch (err) {
    console.error("[order-cancel] order cancelled but email failed:", err);
  }

  return jsonOk({ order: sanitizeOrderForCustomer(updated) });
}
