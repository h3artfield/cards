"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { Button } from "@/components/Button";
import { CardThumb, useCardPreview } from "@/components/admin/CardPreview";
import { PickupPullQr } from "@/components/admin/PickupPullQr";
import { PickupPullSheet } from "@/components/admin/PickupPullSheet";
import { useAdmin } from "@/context/AdminContext";
import { adminFetch } from "@/lib/api-client";
import { pickupLineKey, type SoldElsewhere } from "@/lib/pickup/shelf-locations";
import { pickupCardQr } from "@/lib/pickup/pickup-card-qr";
import { pickupPullCards, pickupPullDetailLine, type PickupPullDetail } from "@/lib/pickup/pull-list";
import type { PickupMissingNote, PickupReservation, PickupReservationStatus } from "@/lib/types";

const STATUS_LABEL: Record<PickupReservationStatus, string> = {
  active: "Waiting for pickup",
  completed: "Paid",
  expired: "Released — not picked up",
  cancelled: "Cancelled",
};

const STATUS_CLASS: Record<PickupReservationStatus, string> = {
  active: "border-amber-400/50 bg-amber-400/10 text-amber-200",
  completed: "border-emerald-400/50 bg-emerald-400/10 text-emerald-200",
  expired: "border-gray-300 bg-gray-200 text-gray-700",
  cancelled: "border-gray-300 bg-gray-200 text-gray-700",
};

/** Paid online and not handed over yet. */
function readyForPickup(r: PickupReservation): boolean {
  return r.payOnline === true && r.status === "completed" && !r.pickedUpAt;
}

function orderPulled(r: PickupReservation): boolean {
  return Boolean(r.orderPulledAt || r.readyEmailSentAt);
}

function statusLabel(r: PickupReservation): string {
  if (r.payOnline) {
    if (r.status === "active") return "Checking out online";
    if (r.status === "completed") {
      if (r.pickedUpAt) return "Paid online · picked up";
      return orderPulled(r) ? "Order pulled" : "Needing to be pulled";
    }
    if (r.status === "expired") return "Checkout abandoned";
  }
  if (r.status === "active") return orderPulled(r) ? "Order pulled" : "Needing to be pulled";
  return STATUS_LABEL[r.status];
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function missingWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function shopifyAdminUrl(
  shopDomain: string | undefined,
  reservation: { shopifyOrderId?: string; draftOrderId?: string },
) {
  const orderNumeric = reservation.shopifyOrderId?.match(/Order\/(\d+)/)?.[1]
    ?? reservation.shopifyOrderId?.match(/(\d+)$/)?.[1];
  if (shopDomain && reservation.shopifyOrderId && orderNumeric) {
    return `https://${shopDomain}/admin/orders/${orderNumeric}`;
  }
  const draftNumeric = reservation.draftOrderId?.match(/(\d+)$/)?.[1];
  if (!shopDomain || !draftNumeric) return null;
  return `https://${shopDomain}/admin/draft_orders/${draftNumeric}`;
}

function reservationMatchesQuery(r: PickupReservation, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [
    r.draftOrderName,
    r.customerName,
    r.customerEmail,
    r.customerPhone,
    r.shopifyOrderId,
    ...r.lines.map((l) => l.displayName),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return needle.split(/\s+/).every((word) => hay.includes(word));
}

export default function AdminPickupsPage() {
  const { activeStore } = useAdmin();
  return <StorePickups key={activeStore?.id} storeSlug={activeStore?.storeSlug} />;
}

function StorePickups({ storeSlug }: { storeSlug?: string }) {
  const [reservations, setReservations] = useState<PickupReservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [query, setQuery] = useState("");
  const [openListId, setOpenListId] = useState<string | null>(null);
  const [pullUrls, setPullUrls] = useState<Record<string, string>>({});
  const [counterPickup, setCounterPickup] = useState(false);
  const [shopDomain, setShopDomain] = useState<string | undefined>();
  /** Where each reserved card is on the shelf, by inventory row. */
  const [locations, setLocations] = useState<Record<string, string>>({});
  const [details, setDetails] = useState<Record<string, PickupPullDetail>>({});
  /** Reserved cards that sold on another order since the hold, by reservation and row. */
  const [soldElsewhere, setSoldElsewhere] = useState<Record<string, SoldElsewhere>>({});
  const [missingNotes, setMissingNotes] = useState<PickupMissingNote[]>([]);
  const [removeAsk, setRemoveAsk] = useState<{
    reservation: PickupReservation;
    inventoryItemId: string;
    name: string;
  } | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [mailNote, setMailNote] = useState<string | null>(null);
  /** The large card shown in the left margin for the row under the pointer (or the one tapped). */
  const listRef = useRef<HTMLDivElement>(null);
  const cards = useCardPreview(storeSlug);

  const load = useCallback(async (sync: boolean) => {
    const res = await adminFetch(`/api/admin/pickups${sync ? "?sync=1" : ""}`);
    const data = (await res.json()) as {
      reservations?: PickupReservation[];
      shopDomain?: string | null;
      counterPickup?: boolean;
      locations?: Record<string, string>;
      details?: Record<string, PickupPullDetail>;
      soldElsewhere?: Record<string, SoldElsewhere>;
      missingNotes?: PickupMissingNote[];
      error?: string;
    };
    if (!res.ok) throw new Error(data.error ?? "Could not load pickups");
    const link = await adminFetch("/api/admin/pickups/pull-link").catch(() => null);
    const body = link?.ok ? (await link.json()) as { urls?: Record<string, string> } : {};
    return { data, urls: body.urls ?? {} };
  }, []);

  const displayPickups = useCallback(({ data, urls }: Awaited<ReturnType<typeof load>>) => {
    setError(null);
    setReservations(data.reservations ?? []);
    setShopDomain(data.shopDomain ?? undefined);
    setCounterPickup(data.counterPickup === true);
    setLocations(data.locations ?? {});
    setDetails(data.details ?? {});
    setSoldElsewhere(data.soldElsewhere ?? {});
    setMissingNotes(data.missingNotes ?? []);
    setPullUrls(urls);
  }, []);

  useEffect(() => {
    if (!storeSlug) return;
    load(false)
      .then(displayPickups)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Could not load pickups"),
      )
      .finally(() => setLoading(false));
  }, [storeSlug, load, displayPickups]);

  async function refresh() {
    setSyncing(true);
    try {
      displayPickups(await load(true));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh");
    } finally {
      setSyncing(false);
    }
  }

  async function cancel(reservation: PickupReservation) {
    if (
      !window.confirm(
        `Cancel ${reservation.draftOrderName} for ${reservation.customerName}? The cards go back on sale.`,
      )
    ) {
      return;
    }
    setBusyId(reservation.id);
    setError(null);
    try {
      const res = await adminFetch(
        `/api/admin/pickups/${encodeURIComponent(reservation.id)}/cancel`,
        { method: "POST" },
      );
      const data = (await res.json()) as {
        reservation?: PickupReservation;
        error?: string;
      };
      if (!res.ok || !data.reservation) {
        throw new Error(data.error ?? "Could not cancel");
      }
      setReservations((prev) =>
        prev.map((r) => (r.id === reservation.id ? data.reservation! : r)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel");
    } finally {
      setBusyId(null);
    }
  }

  async function removeLine(removeFromInventory: boolean) {
    if (!removeAsk) return;
    const { reservation, inventoryItemId } = removeAsk;
    setRemoveAsk(null);
    setBusyId(`${reservation.id}:${inventoryItemId}`);
    setError(null);
    try {
      const res = await adminFetch(
        `/api/admin/pickups/${encodeURIComponent(reservation.id)}/lines`,
        {
          method: "POST",
          body: JSON.stringify({ inventoryItemId, removeFromInventory }),
        },
      );
      const data = (await res.json()) as {
        reservation?: PickupReservation;
        missing?: PickupMissingNote;
        error?: string;
        warning?: string;
      };
      if (!res.ok || !data.reservation) throw new Error(data.error ?? "Could not remove the card");
      setReservations((prev) => prev.map((r) => (r.id === reservation.id ? data.reservation! : r)));
      if (data.missing) {
        setMissingNotes((prev) => [data.missing!, ...prev.filter((note) => note.id !== data.missing!.id)]);
      }
      if (data.warning) setError(data.warning);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the card");
    } finally {
      setBusyId(null);
    }
  }

  async function emailCustomer(reservation: PickupReservation, kind: "ready" | "note") {
    const message = noteText.trim();
    if (kind === "note" && !message) {
      setError("Write the note before sending it.");
      return;
    }
    setBusyId(reservation.id);
    setError(null);
    setMailNote(null);
    try {
      const res = await adminFetch(`/api/admin/pickups/${encodeURIComponent(reservation.id)}/email`, {
        method: "POST",
        body: JSON.stringify(kind === "note" ? { kind, message } : { kind }),
      });
      const data = (await res.json()) as { reservation?: PickupReservation; error?: string; warning?: string };
      if (!res.ok || !data.reservation) throw new Error(data.error ?? "Could not send the email");
      setReservations((prev) => prev.map((r) => (r.id === reservation.id ? data.reservation! : r)));
      setMailNote(
        kind === "ready"
          ? data.warning ?? `Order pulled. Email sent to ${reservation.customerEmail}.`
          : `Note sent to ${reservation.customerEmail}.`,
      );
      if (kind === "note") {
        setNoteFor(null);
        setNoteText("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the email");
    } finally {
      setBusyId(null);
    }
  }

  async function markPickedUp(reservation: PickupReservation) {
    const counter = reservation.fulfillment === "counter";
    if (counter && !window.confirm(
      `Have you collected payment for ${reservation.draftOrderName} and handed over the cards? This reduces local stock. It does not charge or update your register.`,
    )) return;
    setBusyId(reservation.id);
    setError(null);
    try {
      const res = await adminFetch(
        `/api/admin/pickups/${encodeURIComponent(reservation.id)}/picked-up`,
        { method: "POST", ...(counter ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ paymentCollected: true }) } : {}) },
      );
      const data = (await res.json()) as { reservation?: PickupReservation; error?: string };
      if (!res.ok || !data.reservation) throw new Error(data.error ?? "Could not update");
      setReservations((prev) =>
        prev.map((r) => (r.id === reservation.id ? data.reservation! : r)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update");
    } finally {
      setBusyId(null);
    }
  }

  // An unpaid pay-online draft is a customer still at checkout, not a pickup.
  const isWaiting = (r: PickupReservation) =>
    (r.status === "active" && !r.payOnline) || readyForPickup(r);
  const waiting = reservations.filter(isWaiting);
  const closed = reservations.filter((r) => !isWaiting(r));
  const pool = showClosed ? [...waiting, ...closed] : waiting;
  const shown = pool.filter((r) => reservationMatchesQuery(r, query));

  return (
    <AdminLayout>
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-gray-900">Pickups</h1>
            <p className="mt-1 text-sm text-gray-700">
              {loading ? "Loading pickup options…" : counterPickup
                ? "Find the pickup by name, phone, email or number. Pull the cards, then press Needing to be pulled. Collect payment on your register, then confirm handoff here. This updates local stock only. Holds expire after 7 days."
                : "Look up a hold by name, phone, email or number. Scan the left QR with a phone to pull the cards, then press Needing to be pulled to email the customer. After Order pulled, tap Orders on the Shopify kiosk, tap search, and scan the left QR. If the order is missing, set Channel to Online or clear the filters. For paid online orders, hand over the cards and mark picked up."}
            </p>
          </div>
          <Button variant="secondary" onClick={() => void refresh()} disabled={syncing}>
            {syncing ? "Refreshing…" : loading || counterPickup ? "Refresh pickups" : "Check Shopify now"}
          </Button>
        </div>

        <label className="mt-5 block">
          <span className="sr-only">Search pickups</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, phone, email, or order #…"
            autoComplete="off"
            className="w-full rounded-xl border border-gray-300 bg-white px-4 py-3 text-base text-gray-900 shadow-sm placeholder:text-gray-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </label>

        {error ? (
          <p className="mt-4 rounded-lg border border-red-400/40 bg-red-400/10 p-3 text-sm text-red-200">
            {error}
          </p>
        ) : null}
        {mailNote ? (
          <p className="mt-4 rounded-lg border border-emerald-400/40 bg-emerald-400/10 p-3 text-sm text-emerald-900">
            {mailNote}
          </p>
        ) : null}

        {loading ? (
          <p className="mt-6 text-sm text-gray-600">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="mt-6 rounded-lg border border-dashed border-gray-300 p-6 text-center text-sm text-gray-600">
            {query.trim()
              ? `No pickups match “${query.trim()}”.`
              : "No pickup orders waiting."}
          </p>
        ) : (
          <div ref={listRef}>
          <ul className="mt-6 space-y-3">
            {shown.map((r) => {
              const url = shopifyAdminUrl(shopDomain, r);
              const waitingOrder = isWaiting(r);
              const pullUrl = waitingOrder ? pullUrls[r.id] : undefined;
              const cardQr = pickupCardQr({
                pulled: orderPulled(r),
                pullUrl,
                shopifyUrl: url,
                reservation: r,
              });
              const orderCards = waitingOrder ? pickupPullCards([r], locations, soldElsewhere, details) : [];
              const gone = r.lines.filter((l) => soldElsewhere[pickupLineKey(r.id, l.inventoryItemId)]);
              const goneTotal = gone.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
              const stillDue = Math.round((r.subtotal - goneTotal) * 100) / 100;
              const pullCount = r.lines.length - gone.length;
              return (
                <li
                  key={r.id}
                  className="overflow-hidden rounded-2xl border border-gray-200 bg-white"
                >
                  <div className="flex items-start gap-6 px-4 pt-4">
                    {cardQr ? (
                      <PickupPullQr
                        url={cardQr.url}
                        payload={cardQr.payload}
                        caption={cardQr.caption}
                        title={cardQr.title}
                      />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                        {r.draftOrderName}
                      </p>
                      <p className="mt-0.5 text-xl font-bold text-gray-900">
                        {r.customerName || "Online customer"}
                      </p>
                      <p className="mt-1 text-sm text-gray-700">
                        {[r.customerEmail, r.customerPhone].filter(Boolean).join(" · ") ||
                          "No contact on file"}
                      </p>
                      <p className="mt-1 text-sm text-gray-600">
                        Reserved {shortDate(r.createdAt)}
                        {r.status === "active"
                          ? ` · held until ${shortDate(r.reserveUntil)}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2 pt-0.5">
                      <span
                        className={`rounded-md border px-2 py-1 text-xs font-semibold ${
                          orderPulled(r) && waitingOrder
                            ? "border-emerald-400/50 bg-emerald-400/10 text-emerald-200"
                            : STATUS_CLASS[r.status]
                        }`}
                      >
                        {statusLabel(r)}
                      </span>
                      <span className="text-xl font-semibold tabular-nums text-gray-900">
                        {gone.length ? (
                          <>
                            <s className="mr-2 font-normal text-gray-600">${r.subtotal.toFixed(2)}</s>${stillDue.toFixed(2)}
                          </>
                        ) : (
                          `$${r.subtotal.toFixed(2)}`
                        )}
                      </span>
                    </div>
                  </div>

                  {gone.length ? (
                    <p className="mx-4 mt-3 rounded-lg border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
                      {gone.length === 1
                        ? `${gone[0]!.displayName} sold on another order after this hold was placed, so it is not in this pickup.`
                        : `${gone.length} cards sold on other orders after this hold was placed, so they are not in this pickup.`}{" "}
                      Let the customer know; the total is now ${stillDue.toFixed(2)}.
                    </p>
                  ) : null}

                  <div className="mt-4 px-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                        {waitingOrder
                          ? `${pullCount} card${pullCount === 1 ? "" : "s"} to pull`
                          : `${r.lines.length} card${r.lines.length === 1 ? "" : "s"}`}
                      </p>
                      {waitingOrder ? (
                        <button
                          type="button"
                          onClick={() => setOpenListId((id) => (id === r.id ? null : r.id))}
                          className="rounded-md border border-gray-300 px-2 py-0.5 text-xs font-semibold text-gray-800 hover:border-indigo-400"
                        >
                          {openListId === r.id ? "Hide pull list" : "Pull list by shelf"}
                        </button>
                      ) : null}
                    </div>
                    {openListId === r.id ? (
                      <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                        <PickupPullSheet cards={orderCards} />
                      </div>
                    ) : null}
                    <ul className="divide-y divide-gray-200 overflow-hidden rounded-xl border border-gray-200 text-sm">
                    {r.lines.map((line) => {
                      const showing = cards.isShowing(line.inventoryItemId);
                      const sold = soldElsewhere[pickupLineKey(r.id, line.inventoryItemId)];
                      const detail = details[line.inventoryItemId];
                      return (
                      <li
                        key={line.inventoryItemId}
                        className={`flex items-start justify-between gap-3 px-3 py-3 ${showing ? "bg-gray-100" : ""}`}
                        onMouseEnter={(e) => cards.hover(line.inventoryItemId, e.currentTarget, listRef.current)}
                        onMouseLeave={cards.leave}
                      >
                        <CardThumb
                          preview={cards}
                          inventoryItemId={line.inventoryItemId}
                          name={line.displayName}
                          rowOf={(el) => el.closest("li")}
                          besideOf={() => listRef.current}
                        />
                        <span className="min-w-0 flex-1">
                          <span className={`block font-semibold ${sold ? "text-gray-600 line-through" : "text-gray-900"}`}>
                            {line.quantity > 1 ? `${line.quantity}× ` : ""}
                            {line.displayName}
                          </span>
                          {detail ? (
                            <span className="mt-0.5 block text-xs text-gray-600">
                              {pickupPullDetailLine(detail)}
                            </span>
                          ) : null}
                          {sold ? (
                            <span className="mt-1 block text-xs text-amber-200">
                              Sold on another order {shortDate(sold.soldAt)}
                              {sold.orderId && sold.channel === "shopify" && shopDomain ? (
                                <>
                                  {" · "}
                                  <a
                                    href={`https://${shopDomain}/admin/orders/${sold.orderId}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="underline hover:text-amber-100"
                                  >
                                    open that order
                                  </a>
                                </>
                              ) : null}
                              {" · not in this pickup"}
                            </span>
                          ) : r.status === "active" || readyForPickup(r) ? (
                            <span className="mt-1.5 inline-block rounded-md bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-800">
                              {locations[line.inventoryItemId] ? `Shelf ${locations[line.inventoryItemId]}` : "No shelf location"}
                            </span>
                          ) : null}
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-2">
                          <span className={`tabular-nums ${sold ? "text-gray-600 line-through" : "text-gray-700"}`}>
                            ${(line.unitPrice * line.quantity).toFixed(2)}
                          </span>
                          {r.fulfillment !== "counter" && (r.status === "active" || readyForPickup(r)) ? (
                            <button
                              type="button"
                              disabled={busyId != null}
                              onClick={() =>
                                setRemoveAsk({
                                  reservation: r,
                                  inventoryItemId: line.inventoryItemId,
                                  name: line.displayName,
                                })
                              }
                              className="rounded-md border border-gray-300 px-2 py-1 text-xs font-semibold text-gray-800 hover:border-red-400 hover:text-red-700 disabled:opacity-50"
                            >
                              {busyId === `${r.id}:${line.inventoryItemId}` ? "Removing…" : "Missing"}
                            </button>
                          ) : null}
                        </span>
                      </li>
                      );
                    })}
                    </ul>
                  </div>

                  {r.lastError ? (
                    <p className="mx-4 mt-2 text-xs text-amber-200">
                      Last Shopify check failed: {r.lastError}
                    </p>
                  ) : null}

                  <div className="mt-4 border-t border-gray-200 bg-gray-50 px-4 py-3">
                    {waitingOrder ? (
                      <>
                        <button
                          type="button"
                          disabled={busyId === r.id || orderPulled(r)}
                          onClick={() => void emailCustomer(r, "ready")}
                          className={`min-h-12 w-full rounded-xl px-4 text-sm font-semibold disabled:cursor-default ${
                            orderPulled(r)
                              ? "bg-emerald-600 text-white"
                              : "bg-amber-400 text-gray-950 hover:bg-amber-300 disabled:opacity-60"
                          }`}
                        >
                          {busyId === r.id && !orderPulled(r)
                            ? "Saving…"
                            : orderPulled(r)
                              ? "Order pulled"
                              : "Needing to be pulled"}
                        </button>
                        <p className="mt-1.5 text-xs text-gray-600">
                          {orderPulled(r)
                            ? r.readyEmailSentAt
                              ? "The customer was emailed that this order is ready."
                              : "Cards are pulled. This order has no customer email."
                            : "Press this after the cards are pulled. The customer gets an email that the order is ready."}
                        </p>
                      </>
                    ) : null}
                    <div className={`flex flex-wrap items-center gap-2 ${waitingOrder ? "mt-3" : ""}`}>
                    {r.customerEmail && r.status !== "cancelled" && r.status !== "expired" ? (
                      <Button
                        variant="secondary"
                        disabled={busyId === r.id}
                        onClick={() => {
                          setNoteFor((id) => (id === r.id ? null : r.id));
                          setNoteText("");
                        }}
                      >
                        Email a note
                      </Button>
                    ) : null}
                    {url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-10 items-center rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 hover:border-indigo-400"
                      >
                        Open in Shopify
                      </a>
                    ) : null}
                    {readyForPickup(r) || (r.fulfillment === "counter" && r.status === "active") ? (
                      <Button disabled={busyId === r.id} onClick={() => void markPickedUp(r)}>
                        {busyId === r.id ? "Saving…" : r.fulfillment === "counter" ? "Confirm paid and picked up" : "Mark picked up"}
                      </Button>
                    ) : null}
                    {r.status === "active" ? (
                      <Button
                        variant="ghost"
                        disabled={busyId === r.id}
                        onClick={() => void cancel(r)}
                      >
                        {busyId === r.id ? "Cancelling…" : "Cancel & release cards"}
                      </Button>
                    ) : null}
                    </div>
                  </div>
                  {noteFor === r.id ? (
                    <div className="px-4 pb-4">
                      <label className="block text-sm font-semibold text-gray-900" htmlFor={`pickup-note-${r.id}`}>
                        Note to {r.customerName || "the customer"}
                      </label>
                      <textarea
                        id={`pickup-note-${r.id}`}
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        rows={3}
                        maxLength={2000}
                        className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900"
                      />
                      <div className="mt-2">
                        <Button disabled={busyId === r.id} onClick={() => void emailCustomer(r, "note")}>
                          Send note
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          </div>
        )}

        {cards.image}

        {removeAsk ? (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-pickup-card-title"
          >
            <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
              <h2 id="remove-pickup-card-title" className="text-lg font-semibold text-gray-900">
                Take {removeAsk.name} off {removeAsk.reservation.draftOrderName}?
              </h2>
              <p className="mt-2 text-sm text-gray-700">The rest of the order stays. Choose what happens to this copy.</p>
              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  className="rounded-lg border border-gray-300 bg-white px-3 py-3 text-left text-sm font-semibold text-gray-900 hover:border-indigo-400"
                  onClick={() => void removeLine(false)}
                >
                  Put it back on the shelf
                  <span className="mt-0.5 block text-xs font-normal text-gray-600">
                    The copy is still in the shop, so it can be sold again.
                  </span>
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-red-300 bg-red-50 px-3 py-3 text-left text-sm font-semibold text-red-900 hover:border-red-500"
                  onClick={() => void removeLine(true)}
                >
                  Remove it from inventory
                  <span className="mt-0.5 block text-xs font-normal text-red-800">
                    The copy is not here, so this one goes to zero. A new copy can be added on this same card later. This is saved with your name.
                  </span>
                </button>
                <button
                  type="button"
                  className="rounded-lg px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100"
                  onClick={() => setRemoveAsk(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {missingNotes.length > 0 ? (
          <section className="mt-8">
            <h2 className="text-sm font-semibold text-gray-900">Missing cards</h2>
            <p className="mt-1 text-sm text-gray-700">
              Each time someone takes a card off a pickup, the name and the time stay here.
            </p>
            <ul className="mt-3 divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
              {missingNotes.map((note) => (
                <li key={note.id} className="px-4 py-3 text-sm text-gray-800">
                  <span className="font-semibold text-gray-900">{note.authorName}</span>
                  {" · "}
                  {missingWhen(note.createdAt)}
                  {" · "}
                  {note.orderNumber}
                  {" · "}
                  {note.cardName}
                  {" · "}
                  {note.disposition === "inventory" ? "Removed from inventory" : "Put back on the shelf"}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {closed.length > 0 ? (
          <button
            type="button"
            onClick={() => setShowClosed((v) => !v)}
            className="mt-4 text-sm text-gray-700 underline hover:text-gray-900"
          >
            {showClosed ? "Hide" : "Show"} {closed.length} past pickup
            {closed.length === 1 ? "" : "s"}
          </button>
        ) : null}
      </div>
    </AdminLayout>
  );
}
