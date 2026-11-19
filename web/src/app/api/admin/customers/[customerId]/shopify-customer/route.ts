import { NextRequest } from "next/server";
import { dataStore } from "@/lib/storage/data-store";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { getShopifyCustomer, searchShopifyCustomers } from "@/lib/shopify/store-credit";
import { storeCreditConn } from "@/lib/trade-credit/shopify-credit";

async function load(req: NextRequest, params: Promise<{ customerId: string }>) {
  const auth = requireAdminSession(req);
  if (auth instanceof Response) return auth;
  const scope = requireStoreScope(auth, req);
  if (scope instanceof Response) return scope;

  const { customerId } = await params;
  const customer = await dataStore.getCustomer(customerId);
  if (!customer) return jsonError("Customer not found", 404);
  if (customer.storeId && customer.storeId !== scope.storeId) {
    return jsonError("Customer belongs to another store", 403);
  }
  const conn = await storeCreditConn(scope.storeId);
  if (!conn) return jsonError("This store doesn't keep store credit in Shopify.", 409);
  return { auth, scope, customer, conn };
}

/** Shopify customers matching `q` (name, email, or phone), to pick the right one. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ customerId: string }> }) {
  try {
    const ctx = await load(req, params);
    if (ctx instanceof Response) return ctx;
    const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
    if (q.length < 2) return jsonOk({ customers: [] });
    return jsonOk({ customers: await searchShopifyCustomers(ctx.conn, q.replace(/["\\]/g, ""), 10) });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** Link this customer to the Shopify customer staff picked. It is never re-matched after. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ customerId: string }> }) {
  try {
    const ctx = await load(req, params);
    if (ctx instanceof Response) return ctx;
    const body = (await req.json().catch(() => ({}))) as { shopifyCustomerId?: unknown };
    const id = typeof body.shopifyCustomerId === "string" ? body.shopifyCustomerId.trim() : "";
    if (!id.startsWith("gid://shopify/Customer/")) return jsonError("Pick a Shopify customer", 400);

    const shopifyCustomer = await getShopifyCustomer(ctx.conn, id);
    if (!shopifyCustomer) return jsonError("That Shopify customer no longer exists", 404);

    await dataStore.upsertCustomer({
      ...ctx.customer,
      shopifyCustomerId: id,
      shopifyCustomerLinkedBy: "staff",
      updatedAt: new Date().toISOString(),
    });
    await dataStore.logAdminAction({
      action: "link_shopify_customer",
      adminId: ctx.auth.userId,
      storeId: ctx.scope.storeId,
      customerId: ctx.customer.id,
      shopifyCustomerId: id,
      previousShopifyCustomerId: ctx.customer.shopifyCustomerId ?? null,
    });
    return jsonOk({ shopifyCustomer });
  } catch (err) {
    return handleRouteError(err);
  }
}
