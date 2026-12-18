import { NextRequest, NextResponse } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { getCustomerSession, loadCustomer, resolveStoreForSlug } from "@/lib/auth/customer-auth";
import { formatShopifyApiErrorMessage } from "@/lib/shopify/client";
import {
  splitTokenCartLinesV1,
  startTokenCheckoutV1,
  TOKEN_CART_PREFIX,
} from "@/lib/token-creator/orders-v1";
import { inventoryOnlineQuantity } from "@/lib/inventory/status";
import { customerCanActAtStore, storeMismatchResponse } from "@/lib/auth/customer-store-binding";
import { supportsCounterPickup } from "@/lib/pickup/counter";
import { pickupContactProblem } from "@/lib/pickup/contact";
import {
  createPickupReservation,
  reservedQuantities,
  syncPickupReservationsIfStale,
} from "@/lib/pickup/reservations";
import { createPickupDraftOrder } from "@/lib/shopify/draft-orders";
import { resolveShopifyAccessTokenForStore } from "@/lib/shopify/resolve-access-token";
import { dataStore } from "@/lib/storage/data-store";
import {
  validateCartForCheckout,
  cartChange,
  checkoutRequest,
  invalidCartMessage,
} from "@/lib/store-inventory/validate-cart";

import { beginCartHandoff } from "@/lib/store-inventory/cart-handoff";

function handoffUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    const allowed =
      parsed.protocol === "https:" &&
      (host.endsWith(".myshopify.com") ||
        host.endsWith(".shopify.com") ||
        host.endsWith(".shop.app") ||
        host === "thegamelodge.store");
    return allowed ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** A form posted at the top of the shop page. Sending JSON would replace the shop with raw text. */
function pageFor(store: { id: string; storeSlug: string }, message: string, status = 400) {
  const back = store.id === "the-game-lodge"
    ? "https://thegamelodge.store/pages/singles"
    : "/s/" + encodeURIComponent(store.storeSlug) + "/inventory";
  const safe = message
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return new NextResponse(
    `<!doctype html><html><body style="font-family:sans-serif;background:#111;color:#eee;padding:24px"><p>${safe}</p><p><a style="color:#e4d3a1" href="${back}">Back to the shop</a></p></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

async function readCartBody(req: NextRequest): Promise<{ items: unknown; redirect: boolean; attempt?: unknown }> {
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const body = (await req.json().catch(() => null)) as { items?: unknown; attempt?: unknown } | null;
    return { items: body?.items, redirect: false, attempt: body?.attempt };
  }
  const form = await req.formData();
  const raw = form.get("items");
  let items: unknown = [];
  if (typeof raw === "string" && raw.trim()) {
    try {
      items = JSON.parse(raw);
    } catch {
      items = [];
    }
  }
  return { items, redirect: true, attempt: form.get("attempt") };
}

/**
 * Hands a cart off to Shopify checkout. Open to guests: buying inventory
 * needs no account, only scanning and trade credit do.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const store = await resolveStoreForSlug(slug);
    if (!store) return jsonError("Store not found", 404);

    const body = await readCartBody(req);
    const fail = (message: string, status = 400) =>
      body.redirect ? pageFor(store, message, status) : jsonError(message, status);
    const done = (checkoutUrl: string | null, payload: Record<string, unknown>) => {
      const next = handoffUrl(checkoutUrl);
      if (!next) return fail("Checkout did not return a usable invoice. Check with staff before resubmitting.", 502);
      if (body.redirect && next) return NextResponse.redirect(next, 303);
      return jsonOk({ ...payload, checkoutUrl: next });
    };
    const requested = checkoutRequest(body.items);
    if (!requested) return fail(invalidCartMessage, 400);
    if (!requested.length) {
      return fail("Your cart is empty");
    }

    const session = getCustomerSession(req);
    const customer = session ? await loadCustomer(session.customerId) : null;
    if (customer && !customerCanActAtStore(customer, store.id)) {
      return body.redirect ? fail("Use the account registered at this store.", 403) : storeMismatchResponse();
    }
    if (supportsCounterPickup(store)) return fail("Reserve these cards for pickup and pay at the counter.");
    const integration = store.shopifyIntegration;
    if (!integration?.enabled || !integration.shopDomain) {
      return fail(
        "This store has not connected online checkout yet — ask staff to ring these up in store.",
      );
    }

    const split = splitTokenCartLinesV1(requested);

    await syncPickupReservationsIfStale(store.id);
    const [inventory, reservations] = await Promise.all([
      dataStore.getInventory(store.id),
      dataStore.getPickupReservations(store.id),
    ]);
    const validation = validateCartForCheckout(
      split.inventory,
      inventory,
      reservedQuantities(reservations),
    );
    const changed = cartChange(split.inventory, validation);
    if (changed) return fail(changed, 409);
    const attempt = typeof body.attempt === "string" && /^[\da-f-]{36}$/i.test(body.attempt) ? body.attempt : null;
    // Older anonymous clients have no stable identity. Never merge different guest buyers.
    const buyer = customer?.email?.trim().toLowerCase() || (attempt ? "guest:" + attempt : null);
    const claim = () => beginCartHandoff(store.id, buyer, requested, inventory, reservations);

    // Custom tokens carry a design reference on their line, which a cart link
    // cannot hold, so a cart with tokens checks out through a draft order.
    if (split.tokens.length) {
      if (!customer) return fail("Sign in to buy custom tokens.", 401);
      const handoff = await claim();
      if (handoff.error) return fail(handoff.error, 409);
      let result;
      try {
        result = await startTokenCheckoutV1({
          store,
          customer,
          tokens: split.tokens,
          inventoryLines: validation.lines,
        });
      } catch (err) {
        return fail(formatShopifyApiErrorMessage(err), 502);
      }
      if (!result.ok) {
        if (body.redirect) return fail(result.message, result.status);
        return jsonOk({
          checkoutUrl: null,
          lines: validation.lines,
          rejected: [
            ...validation.rejected,
            ...(result.rejectedSnapshotIds ?? []).map((id) => ({
              inventoryItemId: `${TOKEN_CART_PREFIX}${id}`,
              reason: "not_found" as const,
              message: "This custom token could not be found.",
            })),
          ],
          subtotal: validation.subtotal,
          error: result.message,
        });
      }
      return done(result.checkoutUrl, {
        lines: validation.lines,
        rejected: validation.rejected,
        subtotal: validation.subtotal + result.order.subtotalCents / 100,
      });
    }

    const byId = new Map(inventory.map((i) => [i.id, i]));
    const pickupOnly = validation.lines.some((l) => {
      const item = byId.get(l.inventoryItemId);
      return item != null && l.quantity > inventoryOnlineQuantity(item);
    });
    if (pickupOnly && validation.lines.length) {
      // Pickup checkout needs a real contact so staff know who to hand cards to.
      if (!customer) {
        return fail("Sign in to pay for in-store pickup.", 401);
      }
      const contactProblem = pickupContactProblem(customer, { requirePhone: false });
      if (contactProblem) return fail(contactProblem);
      const handoff = await claim();
      if (handoff.error) return fail(handoff.error, 409);
      let reservation;
      try {
        reservation = await createPickupReservation({
          handoffId: handoff.id,
          store,
          customerId: customer.id,
          contact: {
            firstName: customer.firstName.trim(),
            lastName: customer.lastName.trim(),
            email: customer.email.trim(),
            phone: customer.phone?.trim() || undefined,
          },
          lines: validation.lines,
          payOnline: true,
        });
      } catch (err) {
        return fail(formatShopifyApiErrorMessage(err), 502);
      }
      return done(reservation.invoiceUrl ?? null, {
        pickupOnly: true,
        lines: validation.lines,
        rejected: validation.rejected,
        subtotal: validation.subtotal,
      });
    }

    // Cart permalinks 410 ("Link no longer exists") because singles are published
    // to the register, not the Online Store. A guest invoice is the checkout
    // Shopify will actually open. The hold releases on its own if they never pay.
    const { accessToken } = await resolveShopifyAccessTokenForStore(store.id, store);
    const handoff = await claim();
    if (handoff.error) return fail(handoff.error, 409);
    let invoiceUrl: string | undefined;
    try {
      const draft = await createPickupDraftOrder(
        { shopDomain: integration.shopDomain, accessToken },
        {
          lines: validation.lines.map((l) => ({
            variantId: l.variantId,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
          })),
          reserveUntil: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
          note: "Singles shop Pay now. The hold ends on its own if the customer does not pay.",
          tags: ["singles-checkout"],
        },
      );
      invoiceUrl = draft.invoiceUrl;
    } catch (err) {
      return fail(formatShopifyApiErrorMessage(err), 502);
    }

    return done(invoiceUrl ?? null, {
      lines: validation.lines,
      rejected: validation.rejected,
      subtotal: validation.subtotal,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
