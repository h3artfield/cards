import type { NextRequest } from "next/server";
import { jsonError, handleRouteError } from "@/lib/api-utils";
import { loadCustomer, requireCustomerSession } from "@/lib/auth/customer-auth";
import {
  customerCanActAtStore,
  storeMismatchResponse,
  boundStoreName,
} from "@/lib/auth/customer-store-binding";
import { resolveStoreBySlug } from "@/lib/deck-builder/deck-builder-service";
import { createStockNotifyRequest, stockWatchlist } from "@/lib/inventory/stock-notify-store";
import { stockNotifyPoolKey } from "@/lib/inventory/stock-notify-match";

const valid = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 256 && !!stockNotifyPoolKey(v) && !/[\u0000-\u001f]/.test(v);
const reply = (value: unknown) =>
  Response.json(value, { headers: { "Cache-Control": "private, no-store" } });
async function handle(req: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const session = requireCustomerSession(req);
    if (session instanceof Response) return session;
    const store = await resolveStoreBySlug(slug);
    if (!store) return jsonError("Store not found", 404);
    const player = await loadCustomer(session.customerId);
    if (!player?.email) return jsonError("Customer email required", 400);
    if (!customerCanActAtStore(player, store.id)) {
      return storeMismatchResponse(await boundStoreName(player));
    }
    const owner = {
      customerId: session.customerId,
      storeId: store.id,
      storeSlug: slug,
      customerEmail: player.email,
    };
    if (req.method === "GET") return reply(await stockWatchlist(owner));
    if (!req.headers.get("content-type")?.includes("application/json"))
      return jsonError("Expected JSON", 415);
    const body = await req.json().catch(() => null);
    if (req.method === "POST") {
      const names: unknown = body?.cardNames;
      if (!Array.isArray(names) || !names.length || names.length > 1000 || !names.every(valid))
        return jsonError("Provide up to 1,000 card names.", 400);
      return reply({ ok: true, ...(await createStockNotifyRequest({ ...owner, cardNames: names })) });
    }
    const action = body?.action;
    if (action === "pause" || action === "resume") return reply(await stockWatchlist(owner, { action }));
    if ((action === "stop" || action === "watch") && valid(body.name))
      return reply(await stockWatchlist(owner, { action, name: body.name }));
    return jsonError("Unknown watchlist action", 400);
  } catch (error) {
    return handleRouteError(error);
  }
}
export const GET = handle;
export const POST = handle;
export const PATCH = handle;
