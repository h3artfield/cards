import { NextRequest } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import {
  getCustomerSession,
  loadCustomer,
  resolveStoreForSlug,
} from "@/lib/auth/customer-auth";
import { customerCanActAtStore, storeMismatchResponse } from "@/lib/auth/customer-store-binding";
import { supportsCounterPickup } from "@/lib/pickup/counter";
import { CounterPickupError, createCounterPickup } from "@/lib/pickup/counter-local";
import { pickupContactProblem } from "@/lib/pickup/contact";
import { singleMailbox } from "@/lib/pickup/confirmation-email";
import {
  PICKUP_HOLD_DAYS,
  createPickupReservation,
  reservedQuantities,
  syncPickupReservationsIfStale,
} from "@/lib/pickup/reservations";
import { formatShopifyApiErrorMessage } from "@/lib/shopify/client";
import { dataStore } from "@/lib/storage/data-store";
import {
  validateCartForCheckout,
  cartChange,
  checkoutRequest,
  invalidCartMessage,
} from "@/lib/store-inventory/validate-cart";

import { beginCartHandoff } from "@/lib/store-inventory/cart-handoff";
const MAX_ACTIVE_PER_CUSTOMER = 3;

/** Holds a validated cart locally or through the connected Shopify register. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const store = await resolveStoreForSlug(slug);
    if (!store) return jsonError("Store not found", 404);

    const session = getCustomerSession(req);
    const customer = session ? await loadCustomer(session.customerId) : null;

    if (customer && !customerCanActAtStore(customer, store.id)) return storeMismatchResponse();
    const integration = store.shopifyIntegration;
    const counter = supportsCounterPickup(store);
    if (!counter && (!integration?.enabled || !integration.shopDomain)) {
      return jsonError(
        "This store has not connected Shopify yet — ask staff to hold these cards.",
        400,
      );
    }

    const body = (await req.json().catch(() => null)) as {
      items?: unknown;
      guest?: {
        name?: string;
        email?: string;
        phone?: string;
      };
    };
    const requested = checkoutRequest(body?.items);
    if (!requested) return jsonError(invalidCartMessage, 400);
    if (!requested.length) return jsonError("Your cart is empty");
    if (requested.some((item) => item.inventoryItemId.startsWith("token:"))) {
      return jsonError(
        "Custom printed tokens are paid online so the store can print them. Use Pay now, or remove the tokens to reserve the rest.",
        400,
      );
    }

    let contact: {
      firstName: string;
      lastName: string;
      email: string;
      phone?: string;
    };
    let customerId: string | undefined;
    if (customer) {
      const contactProblem = pickupContactProblem(customer);
      if (contactProblem) return jsonError(contactProblem, 400);
      contact = {
        firstName: customer.firstName.trim(),
        lastName: customer.lastName.trim(),
        email: customer.email.trim(),
        phone: customer.phone?.trim() || undefined,
      };
      customerId = customer.id;
    } else {
      const guestName = typeof body.guest?.name === "string" ? body.guest.name.trim() : "";
      const guestEmail = typeof body.guest?.email === "string" ? body.guest.email.trim() : "";
      const guestPhone = typeof body.guest?.phone === "string" ? body.guest.phone.trim() : "";
      const nameParts = guestName.split(/\s+/).filter(Boolean);
      const firstName = nameParts[0] ?? "";
      const lastName = nameParts.slice(1).join(" ");
      const contactProblem = pickupContactProblem({
        firstName,
        lastName: lastName || firstName,
        email: guestEmail,
        phone: guestPhone,
      });
      if (contactProblem) {
        return jsonError(
          "Name, email, and a 10-digit phone are required to reserve for pickup.",
          400,
        );
      }
      contact = {
        firstName,
        lastName: lastName || firstName,
        email: guestEmail,
        phone: guestPhone || undefined,
      };
    }

    if (!singleMailbox(contact.email)) return jsonError("Enter a valid pickup email.", 400);
    if (counter) {
      try {
        const hold = await createCounterPickup({
          store, customerId, contact, requested, days: PICKUP_HOLD_DAYS, maximum: MAX_ACTIVE_PER_CUSTOMER,
        });
        return jsonOk({ reservation: {
          id: hold.id,
          draftOrderName: hold.draftOrderName,
          reserveUntil: hold.reserveUntil,
          subtotal: hold.subtotal,
          lines: hold.lines,
          fulfillment: hold.fulfillment,
        }, rejected: [] });
      } catch (error) {
        return error instanceof CounterPickupError
          ? jsonError(error.message, 409)
          : jsonError("Could not hold these cards. Refresh the cart and try again.", 503);
      }
    }

    await syncPickupReservationsIfStale(store.id);
    const reservations = await dataStore.getPickupReservations(store.id);
    {
      const mine = reservations.filter(
        (r) => r.status === "active" && ((customerId && r.customerId === customerId) ||
          r.customerEmail?.toLowerCase() === contact.email.toLowerCase()),
      );
      if (mine.length >= MAX_ACTIVE_PER_CUSTOMER) {
        return jsonError(
          `You already have ${mine.length} pickup orders waiting — pick those up or ask staff to combine them.`,
          409,
        );
      }
    }

    const inventory = await dataStore.getInventory(store.id);
    const validation = validateCartForCheckout(
      requested,
      inventory,
      reservedQuantities(reservations),
    );
    const changed = cartChange(requested, validation);
    if (changed) return jsonError(changed, 409, { rejected: validation.rejected });
    const handoff = await beginCartHandoff(store.id, contact.email.toLowerCase(), requested, inventory, reservations);
    if (handoff.error) return jsonError(handoff.error, 409);

    let reservation;
    try {
      reservation = await createPickupReservation({
        handoffId: handoff.id,
        store,
        customerId,
        contact,
        lines: validation.lines,
      });
    } catch (err) {
      return jsonError(formatShopifyApiErrorMessage(err), 502);
    }

    return jsonOk({
      reservation: {
        id: reservation.id,
        draftOrderName: reservation.draftOrderName,
        reserveUntil: reservation.reserveUntil,
        subtotal: reservation.subtotal,
        lines: reservation.lines.map((l) => ({
          inventoryItemId: l.inventoryItemId,
          displayName: l.displayName,
          quantity: l.quantity,
        })),
      },
      rejected: validation.rejected,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
