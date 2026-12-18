import { randomUUID } from "node:crypto";
import { dataStore } from "../storage/data-store";
import { resolveShopifyAccessTokenForStore } from "../shopify/resolve-access-token";
import {
  deleteDraftOrder,
  findOrCreateShopifyCustomer,
  getDraftOrderState,
  type PickupCustomerContact,
} from "../shopify/draft-orders";
import {
  cancelPickupShopifyOrder,
  createPayOnlinePickupOrder,
  createPendingPickupOrder,
  getPickupOrderState,
  removeOnePickupCopyOnShopify,
} from "../shopify/pickup-orders";
import {
  normalizeShopifyResourceId,
  processShopifyOrderPaid,
} from "../shopify/sold-detection";
import { pushShopifyLevelsAfterImport } from "../shopify/sync-inventory-levels";
import type { ValidatedCheckoutLine } from "../store-inventory/validate-cart";
import type { PickupReservation, PickupReservationLine, StoreSettings } from "../types";
import { counterExpired } from "./counter";
import { settleCounterPickup } from "./counter-local";
import { confirmPickup } from "./confirmation-email";

export const PICKUP_HOLD_DAYS = 7;
const SYNC_INTERVAL_MS = 10 * 60_000;
const lastSyncByStore = new Map<string, number>();

/** Units held by open pickup drafts/orders, per inventory row. */
export function reservedQuantities(
  reservations: Pick<PickupReservation, "storeId" | "status" | "lines">[],
): Map<string, number> {
  const held = new Map<string, number>();
  for (const r of reservations) {
    if (r.status !== "active") continue;
    for (const line of r.lines) {
      held.set(
        line.inventoryItemId,
        (held.get(line.inventoryItemId) ?? 0) + line.quantity,
      );
    }
  }
  return held;
}

/** One copy of this card off the hold. Null when the card is not on it. */
export function withoutOnePickupCopy(
  lines: PickupReservationLine[],
  inventoryItemId: string,
): PickupReservationLine[] | null {
  if (!lines.some((line) => line.inventoryItemId === inventoryItemId)) return null;
  return lines.flatMap((line) => {
    if (line.inventoryItemId !== inventoryItemId) return [line];
    if (line.quantity <= 1) return [];
    return [{ ...line, quantity: line.quantity - 1 }];
  });
}

export function pickupSubtotal(lines: PickupReservationLine[]): number {
  return Math.round(lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0) * 100) / 100;
}

function shopifyConn(settings: StoreSettings, accessToken: string) {
  return { shopDomain: settings.shopifyIntegration!.shopDomain!, accessToken };
}

/** An unpaid pay-online pickup only holds the cards while the customer is at checkout. */
const PAY_ONLINE_HOLD_HOURS = 24;

function pickupNote(contact: PickupCustomerContact, reserveUntil: string, payOnline: boolean): string {
  const name = `${contact.firstName} ${contact.lastName}`.trim();
  const reach = [contact.email, contact.phone].filter(Boolean).join(" · ");
  const who = name || reach ? ` ${name}${reach ? ` (${reach})` : ""}.` : "";
  if (payOnline) {
    return `In-store pickup — paid online (includes in-store-only cards, no shipping).${who}`;
  }
  const until = new Date(reserveUntil).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  return `In-store pickup — pay at the counter.${who} Held until ${until}.`;
}

function isOrderGid(id: string | undefined): boolean {
  return Boolean(id && id.includes("/Order/"));
}

async function maybeSendConfirmation(
  store: StoreSettings,
  reservation: PickupReservation,
  paid: boolean,
): Promise<PickupReservation> {
  try {
    return await confirmPickup(store, reservation, paid);
  } catch {
    console.error("[pickup] confirmation could not be prepared");
    return reservation;
  }
}

export async function createPickupReservation(input: {
  handoffId?: string;
  store: StoreSettings;
  contact: PickupCustomerContact;
  customerId?: string;
  lines: ValidatedCheckoutLine[];
  /** Customer pays now through Shopify; shipping is fixed to in-store pickup. */
  payOnline?: boolean;
}): Promise<PickupReservation> {
  const { store, contact } = input;
  const { accessToken, settings } = await resolveShopifyAccessTokenForStore(
    store.id,
    store,
  );
  const conn = shopifyConn(settings, accessToken);

  const payOnline = input.payOnline === true;
  // Pay-online stays a guest invoice. Attaching a Shopify customer makes the
  // new customer-accounts login intercept the link, so the shopper lands on
  // shopify.com instead of the payment page. Pay-in-store still attaches one
  // so the counter order is under that person. Staff can always read the note.
  let shopifyCustomerId: string | undefined;
  if (!payOnline && (contact.email || contact.phone)) {
    try {
      shopifyCustomerId = await findOrCreateShopifyCustomer(conn, contact);
    } catch (err) {
      console.warn("[pickup] could not attach Shopify customer:", err);
    }
  }
  const now = new Date();
  const holdMs = payOnline
    ? PAY_ONLINE_HOLD_HOURS * 60 * 60_000
    : PICKUP_HOLD_DAYS * 24 * 60 * 60_000;
  const reserveUntil = new Date(now.getTime() + holdMs).toISOString();
  const note = pickupNote(contact, reserveUntil, payOnline);
  const tags = payOnline
    ? ["pickup", "paid-online", "cardscanner9000"]
    : ["pickup", "cardscanner9000"];
  const lineInputs = input.lines.map((l) => ({
    variantId: l.variantId,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
  }));

  const created = payOnline
    ? await createPayOnlinePickupOrder(conn, {
        email: contact.email,
        lines: lineInputs,
        reserveUntil,
        note,
        tags,
      })
    : await createPendingPickupOrder(conn, {
        customerId: shopifyCustomerId,
        email: contact.email,
        phone: contact.phone,
        lines: lineInputs,
        reserveUntil,
        note,
        tags,
      });

  const subtotal = input.lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  let reservation: PickupReservation = {
    id: input.handoffId ?? randomUUID(),
    storeId: store.id,
    status: "active",
    customerId: input.customerId,
    customerName: `${contact.firstName} ${contact.lastName}`.trim(),
    customerEmail: contact.email,
    customerPhone: contact.phone,
    shopifyCustomerId,
    draftOrderId: created.draftOrderId ?? (created.kind === "draft" ? created.id : ""),
    draftOrderName: created.name,
    ...(payOnline
      ? {
          payOnline: true,
          invoiceUrl: created.invoiceUrl,
        }
      : {}),
    ...(created.kind === "order" ? { shopifyOrderId: created.id } : {}),
    lines: input.lines.map((l) => ({
      inventoryItemId: l.inventoryItemId,
      displayName: l.displayName,
      variantId: l.variantId,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
    })),
    subtotal: Math.round(subtotal * 100) / 100,
    reserveUntil,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  // Confirm as soon as we have a real order number. Pay-online that is still on
  // a draft invoice waits until paid (sync) so the email matches a placed order.
  if (!payOnline || created.kind === "order") {
    reservation = await maybeSendConfirmation(settings, reservation, false);
  }

  return dataStore.savePickupReservation(reservation);
}

async function recordReservationSale(
  reservation: PickupReservation,
  order: NonNullable<Awaited<ReturnType<typeof getDraftOrderState>>["order"]>,
): Promise<void> {
  await processShopifyOrderPaid({
    storeId: reservation.storeId,
    order: {
      id: normalizeShopifyResourceId(order.id),
      line_items: order.lineItems.map((li) => ({
        id: normalizeShopifyResourceId(li.id),
        sku: li.sku,
        variant_id: li.variantId ? normalizeShopifyResourceId(li.variantId) : null,
        price: li.price,
        quantity: li.quantity,
      })),
    },
  });
}

/** Runs after the reservation is closed, so the held-row guard no longer applies. */
async function withdrawSoldListings(storeId: string, soldIds: string[]) {
  if (!soldIds.length) return;
  try {
    const wanted = new Set(soldIds);
    const inventory = await dataStore.getInventory(storeId);
    await pushShopifyLevelsAfterImport(
      storeId,
      inventory.filter((i) => wanted.has(i.id)),
    );
  } catch (err) {
    console.error("[pickup] could not withdraw sold listings:", err);
  }
}

/**
 * Settles open reservations against Shopify: paid orders/drafts mark their
 * singles sold, deleted/cancelled docs are dropped, and holds past their date
 * are released so the cards go back on sale.
 */
export async function syncPickupReservations(
  storeId: string,
): Promise<{ checked: number; completed: number; expired: number; cancelled: number }> {
  lastSyncByStore.set(storeId, Date.now());
  const counts = { checked: 0, completed: 0, expired: 0, cancelled: 0 };

  const waiting = (await dataStore.getPickupReservations(storeId)).filter(r => r.status === "active");
  for (const row of waiting) {
    if (counterExpired(row)) {
      const closed = await settleCounterPickup(row, "expire");
      if (closed.status === "expired") counts.expired++;
    }
  }
  const active = waiting.filter(row => row.fulfillment !== "counter");
  if (!active.length) return counts;

  const store = await dataStore.getSettings(storeId);
  if (!store.shopifyIntegration?.enabled || !store.shopifyIntegration.shopDomain) {
    return counts;
  }
  const { accessToken, settings } = await resolveShopifyAccessTokenForStore(
    storeId,
    store,
  );
  const conn = shopifyConn(settings, accessToken);

  for (const reservation of active) {
    counts.checked += 1;
    const now = new Date().toISOString();
    try {
      const orderId =
        reservation.shopifyOrderId && isOrderGid(reservation.shopifyOrderId)
          ? reservation.shopifyOrderId
          : isOrderGid(reservation.draftOrderId)
            ? reservation.draftOrderId
            : null;

      if (orderId) {
        const state = await getPickupOrderState(conn, orderId);

        if (state.status === "PAID" && state.order) {
          await recordReservationSale(reservation, state.order);
          let next: PickupReservation = {
            ...reservation,
            status: "completed",
            shopifyOrderId: state.order.id,
            draftOrderName: state.order.name || reservation.draftOrderName,
            completedAt: now,
            updatedAt: now,
            lastError: undefined,
          };
          if (reservation.payOnline) {
            next = await maybeSendConfirmation(settings, next, true);
          }
          await dataStore.savePickupReservation(next);
          await withdrawSoldListings(
            reservation.storeId,
            reservation.lines.map((l) => l.inventoryItemId),
          );
          counts.completed += 1;
          continue;
        }

        if (state.status === "CANCELLED" || state.status === "MISSING") {
          await dataStore.savePickupReservation({
            ...reservation,
            status: "cancelled",
            releasedAt: now,
            updatedAt: now,
            lastError: undefined,
          });
          counts.cancelled += 1;
          continue;
        }

        if (new Date(reservation.reserveUntil).getTime() <= Date.now()) {
          // A failed cancellation leaves an open Shopify order. Keep those
          // copies held and let the sync retry through its normal error path.
          await cancelPickupShopifyOrder(conn, orderId);
          await dataStore.savePickupReservation({
            ...reservation,
            status: "expired",
            releasedAt: now,
            updatedAt: now,
            lastError: undefined,
          });
          counts.expired += 1;
        }
        continue;
      }

      // Legacy draft-only holds.
      if (!reservation.draftOrderId) continue;
      const state = await getDraftOrderState(conn, reservation.draftOrderId);

      if (state.status === "COMPLETED" && state.order) {
        await recordReservationSale(reservation, state.order);
        let next: PickupReservation = {
          ...reservation,
          status: "completed",
          shopifyOrderId: state.order.id,
          completedAt: now,
          updatedAt: now,
          lastError: undefined,
        };
        if (reservation.payOnline) {
          next = await maybeSendConfirmation(settings, next, true);
        }
        await dataStore.savePickupReservation(next);
        await withdrawSoldListings(
          reservation.storeId,
          reservation.lines.map((l) => l.inventoryItemId),
        );
        counts.completed += 1;
        continue;
      }

      if (state.status === "MISSING") {
        await dataStore.savePickupReservation({
          ...reservation,
          status: "cancelled",
          releasedAt: now,
          updatedAt: now,
          lastError: undefined,
        });
        counts.cancelled += 1;
        continue;
      }

      if (new Date(reservation.reserveUntil).getTime() <= Date.now()) {
        await deleteDraftOrder(conn, reservation.draftOrderId);
        await dataStore.savePickupReservation({
          ...reservation,
          status: "expired",
          releasedAt: now,
          updatedAt: now,
          lastError: undefined,
        });
        counts.expired += 1;
      }
    } catch (err) {
      await dataStore.savePickupReservation({
        ...reservation,
        lastError: err instanceof Error ? err.message : String(err),
        updatedAt: now,
      });
    }
  }
  return counts;
}

/** Cheap enough to call on page loads; runs at most every 10 minutes per store. */
export async function syncPickupReservationsIfStale(storeId: string): Promise<void> {
  const last = lastSyncByStore.get(storeId) ?? 0;
  if (Date.now() - last < SYNC_INTERVAL_MS) return;
  try {
    await syncPickupReservations(storeId);
  } catch (err) {
    console.error("[pickup] sync failed:", err);
  }
}

export async function cancelPickupReservation(
  reservation: PickupReservation,
): Promise<PickupReservation> {
  if (reservation.status !== "active") return reservation;
  if (reservation.fulfillment === "counter") return settleCounterPickup(reservation, "cancel");
  const store = await dataStore.getSettings(reservation.storeId);
  const { accessToken, settings } = await resolveShopifyAccessTokenForStore(
    reservation.storeId,
    store,
  );
  const conn = shopifyConn(settings, accessToken);

  const orderId =
    reservation.shopifyOrderId && isOrderGid(reservation.shopifyOrderId)
      ? reservation.shopifyOrderId
      : isOrderGid(reservation.draftOrderId)
        ? reservation.draftOrderId
        : null;

  if (orderId) {
    const state = await getPickupOrderState(conn, orderId);
    if (state.status === "PAID") {
      throw new Error("This pickup order was already paid in Shopify.");
    }
    if (state.status === "OPEN") {
      await cancelPickupShopifyOrder(conn, orderId);
    }
  } else if (reservation.draftOrderId) {
    const state = await getDraftOrderState(conn, reservation.draftOrderId);
    if (state.status === "COMPLETED") {
      throw new Error("This pickup order was already paid in Shopify.");
    }
    if (state.status !== "MISSING") {
      await deleteDraftOrder(conn, reservation.draftOrderId);
    }
  }

  const now = new Date().toISOString();
  return dataStore.savePickupReservation({
    ...reservation,
    status: "cancelled",
    releasedAt: now,
    updatedAt: now,
  });
}

/**
 * Takes one missing card off a pickup and leaves the rest of the order.
 * The last card cancels the order. A paid order refunds that copy.
 */
export async function removePickupLine(
  reservation: PickupReservation,
  inventoryItemId: string,
): Promise<PickupReservation> {
  if (reservation.fulfillment === "counter") throw new Error("Cancel the counter hold and reserve the corrected cart.");
  if (reservation.pickedUpAt) throw new Error("This order was already picked up.");
  const editable =
    reservation.status === "active" ||
    (reservation.payOnline === true && reservation.status === "completed");
  if (!editable) throw new Error("This order can no longer be changed.");

  const lines = withoutOnePickupCopy(reservation.lines, inventoryItemId);
  if (!lines) throw new Error("That card is not on this order.");
  if (lines.length === 0 && reservation.status === "active") {
    return cancelPickupReservation(reservation);
  }

  const store = await dataStore.getSettings(reservation.storeId);
  const { accessToken, settings } = await resolveShopifyAccessTokenForStore(
    reservation.storeId,
    store,
  );
  const variantId = reservation.lines.find(line => line.inventoryItemId === inventoryItemId)?.variantId;
  if (!variantId || !reservation.draftOrderId && !reservation.shopifyOrderId) throw new Error("Missing Shopify reference.");
  await removeOnePickupCopyOnShopify(shopifyConn(settings, accessToken), {
    shopifyOrderId: reservation.shopifyOrderId,
    draftOrderId: reservation.draftOrderId ?? "",
    variantId,
    remaining: lines.map(line => {
      if (!line.variantId) throw new Error("Missing Shopify variant.");
      return { ...line, variantId: line.variantId };
    }),
  });

  const now = new Date().toISOString();
  if (lines.length === 0) {
    return dataStore.savePickupReservation({
      ...reservation,
      lines,
      subtotal: 0,
      status: "cancelled",
      releasedAt: now,
      updatedAt: now,
    });
  }
  return dataStore.savePickupReservation({
    ...reservation,
    lines,
    subtotal: pickupSubtotal(lines),
    updatedAt: now,
  });
}
