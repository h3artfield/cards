"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useCustomer } from "@/context/CustomerContext";
import { useCart } from "@/hooks/useCart";
import { cartCanBuildMagicDeck, cartNeedsPickup } from "@/lib/store-inventory/cart";
import type { GatheringCard } from "./clerk-gathering";
import {
  buildGatheringDeckPrefill,
  gatheringCommanderPrompt,
  saveProfessorSetupPrefill,
  type GatheringDeckBuildPrefill,
} from "@/lib/store-inventory/gathering-deck-build";
import {
  deckBuildSignInHref,
  professorPathFromPile,
} from "@/lib/store-inventory/deck-build-auth";
import type { RejectedCheckoutLine } from "@/lib/store-inventory/validate-cart";
import type { TradeCreditBalance } from "@/lib/types";

export function CartPanel({
  slug,
  game = "magic",
  /** Keep Check out pinned; scroll the line list inside the sticky shop column. */
  fillViewport = false,
}: {
  slug: string;
  /** Browse game currently on screen. Deck building is Magic only. */
  game?: string;
  fillViewport?: boolean;
}) {
  const { lines, count, subtotal, setQuantity, remove, prune, clear, add } =
    useCart(slug);
  const { customer, loading: customerLoading } = useCustomer();
  const router = useRouter();
  const hasTokens = lines.some((l) => l.inventoryItemId.startsWith("token:"));

  const [credit, setCredit] = useState<TradeCreditBalance | null>(null);
  const [undoLines, setUndoLines] = useState<typeof lines | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejected, setRejected] = useState<RejectedCheckoutLine[]>([]);
  const [reserving, setReserving] = useState(false);
  const [guestReserveOpen, setGuestReserveOpen] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [buildDeckExplainer, setBuildDeckExplainer] = useState(false);
  const [commanderChoices, setCommanderChoices] = useState<GatheringCard[] | null>(null);
  const [buildingDeck, setBuildingDeck] = useState(false);
  const [reserved, setReserved] = useState<{
    draftOrderName: string;
    reserveUntil: string;
    subtotal: number;
  } | null>(null);

  useEffect(() => {
    if (!customer) return;

    let active = true;
    fetch(`/api/store/${encodeURIComponent(slug)}/trade-credit`, {
      credentials: "include",
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json();
        if (active) setCredit(data.balance ?? null);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [customer, slug]);

  async function reserveForPickup(guest?: {
    name: string;
    email: string;
    phone: string;
  }) {
    setReserving(true);
    setError(null);
    setRejected([]);
    setReserved(null);
    try {
      const res = await fetch(
        `/api/store/${encodeURIComponent(slug)}/cart/reserve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            items: lines.map((l) => ({
              inventoryItemId: l.inventoryItemId,
              quantity: l.quantity,
            })),
            ...(guest ? { guest } : {}),
          }),
        },
      );
      const data = (await res.json()) as {
        error?: string;
        rejected?: RejectedCheckoutLine[];
        reservation?: {
          draftOrderName: string;
          reserveUntil: string;
          subtotal: number;
          lines: Array<{ inventoryItemId: string }>;
        } | null;
      };
      if (!res.ok) throw new Error(data.error ?? "Could not reserve");

      if (data.rejected?.length) {
        setRejected(data.rejected);
        prune(data.rejected.map((r) => r.inventoryItemId));
      }
      if (!data.reservation) {
        setError(data.error ?? "None of these cards can be reserved right now.");
        return;
      }
      for (const line of data.reservation.lines) remove(line.inventoryItemId);
      setReserved(data.reservation);
      setGuestReserveOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reserve");
    } finally {
      setReserving(false);
    }
  }

  function cartCards(): GatheringCard[] {
    return lines.map((line) => ({
      inventoryItemId: line.inventoryItemId,
      name: line.name,
      qty: line.quantity,
      listPrice: line.unitPrice,
      setName: line.setName,
      imageUrl: line.imageUrl,
      colorIdentity: line.colorIdentity ?? [],
      isCommander: line.isCommander,
      typeLine: line.typeLine,
    }));
  }

  function handleBuildDeck() {
    if (!cartCanBuildMagicDeck(game, lines) || buildingDeck) return;
    const cards = cartCards();
    const choices = gatheringCommanderPrompt(cards);
    if (choices) {
      setCommanderChoices(choices);
      setBuildDeckExplainer(false);
      return;
    }
    const only = buildGatheringDeckPrefill(cards).commanderName;
    if (!only) return;
    void startCartDeck(cards, only);
  }

  async function startCartDeck(cards: GatheringCard[], commanderName: string) {
    const prefill = buildGatheringDeckPrefill(cards, commanderName);
    if (!prefill.commanderName) return;
    setCommanderChoices(null);
    if (!customer) {
      saveProfessorSetupPrefill(slug, prefill);
      setBuildDeckExplainer(true);
      return;
    }
    await createCartDeck(prefill);
  }

  async function createCartDeck(prefill: GatheringDeckBuildPrefill) {
    setBuildingDeck(true);
    setError(null);
    try {
      const res = await fetch(`/api/store/${encodeURIComponent(slug)}/professor/deck-editor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          commanderName: prefill.commanderName,
          deckName: `${prefill.commanderName} — cart`,
          decklist: prefill.decklist,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        deck?: { deckId?: string };
      } | null;
      const deckId = data?.deck?.deckId;
      if (!res.ok || !deckId) {
        setError(data?.error ?? "Could not build that deck.");
        return;
      }
      router.push(`/s/${slug}/decks/${deckId}`);
    } catch {
      setError("Could not build that deck.");
    } finally {
      setBuildingDeck(false);
    }
  }

  async function checkout() {
    setCheckingOut(true);
    setError(null);
    setRejected([]);
    setReserved(null);
    try {
      const res = await fetch(
        `/api/store/${encodeURIComponent(slug)}/cart/checkout`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            items: lines.map((l) => ({
              inventoryItemId: l.inventoryItemId,
              quantity: l.quantity,
            })),
          }),
        },
      );
      const data = (await res.json()) as {
        error?: string;
        checkoutUrl?: string | null;
        rejected?: RejectedCheckoutLine[];
      };
      if (!res.ok) throw new Error(data.error ?? "Checkout failed");

      if (data.rejected?.length) {
        setRejected(data.rejected);
        prune(data.rejected.map((r) => r.inventoryItemId));
      }

      if (!data.checkoutUrl) {
        setError(
          data.error ?? "None of these cards can be bought online right now.",
        );
        return;
      }

      // The shop page keeps this app in a tall frame. Shopify will not draw
      // inside that frame, so the phone stays on a blank stretch of the shop.
      const destination = window.top && window.top !== window ? window.top : window;
      destination.location.assign(data.checkoutUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed");
    } finally {
      setCheckingOut(false);
    }
  }

  return (
    <div
      className={
        fillViewport ? "flex min-h-0 flex-1 flex-col overflow-hidden" : ""
      }
    >
      <div className="flex shrink-0 items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-white">Cart</p>
          <p className="mt-0.5 text-[11px] text-neutral-400">
            {count === 0
              ? game === "magic"
                ? "Tap a card to add it. Then build a deck or check out."
                : "Tap a card to add it. Then check out."
              : `${count} card${count === 1 ? "" : "s"} · $${subtotal.toFixed(2)}`}
          </p>
        </div>
        {lines.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setUndoLines(lines);
              clear();
              window.setTimeout(() => setUndoLines(null), 10_000);
            }}
            className="min-h-8 shrink-0 px-1 text-[12px] text-neutral-500 underline hover:text-neutral-300"
          >
            Empty
          </button>
        ) : null}
      </div>

      {undoLines && lines.length === 0 ? (
        <p className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-[12px] text-neutral-200">
          <span>Cart emptied.</span>
          <button
            type="button"
            className="font-semibold text-indigo-300 underline"
            onClick={() => {
              for (const line of undoLines) {
                add({ ...line, quantity: line.quantity });
              }
              setUndoLines(null);
            }}
          >
            Undo
          </button>
        </p>
      ) : null}

      {rejected.length > 0 ? (
        <ul className="mt-3 shrink-0 space-y-1 rounded-lg border border-amber-900/60 bg-amber-950/30 p-2 text-[11px] text-amber-200">
          {rejected.map((r) => (
            <li key={r.inventoryItemId}>
              {r.displayName ? `${r.displayName}: ` : ""}
              {r.message}
            </li>
          ))}
        </ul>
      ) : null}

      {error ? (
        <p className="mt-3 shrink-0 rounded-lg border border-red-900/60 bg-red-950/30 p-2 text-[11px] text-red-300">
          {error}
        </p>
      ) : null}

      {reserved ? (
        <div className="mt-3 shrink-0 rounded-lg border border-emerald-800/60 bg-emerald-950/30 p-3 text-[12px] text-emerald-100">
          <p className="font-semibold">
            Reserved for pickup — order {reserved.draftOrderName}. Check your email for confirmation.
          </p>
          <p className="mt-1 text-emerald-200/90">
            ${reserved.subtotal.toFixed(2)}, held until{" "}
            {new Date(reserved.reserveUntil).toLocaleDateString("en-US", {
              weekday: "short",
              month: "short",
              day: "numeric",
            })}
            . Give staff your name or order number at the counter and pay there —
            you can add anything else from the shop to the same order.
          </p>
        </div>
      ) : null}

      {lines.length > 0 ? (
        <>
          <ul
            className={`mt-3 space-y-2 ${
              fillViewport
                ? "min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5"
                : "max-h-[min(50vh,28rem)] overflow-y-auto overscroll-contain"
            }`}
          >
            {lines.map((line) => (
              <li
                key={line.inventoryItemId}
                className="rounded-lg border border-neutral-800 bg-neutral-950/60 p-2"
              >
                <div className="flex gap-2">
                  {line.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={line.imageUrl}
                      alt={line.name}
                      className="h-12 w-9 shrink-0 rounded object-cover"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium leading-snug text-white">
                      {line.name}
                    </p>
                    {line.setName ? (
                      <p className="mt-0.5 text-[13px] text-neutral-500">{line.setName}</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${line.name}`}
                    className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded text-[13px] text-neutral-500 hover:text-neutral-300"
                    onClick={() => remove(line.inventoryItemId)}
                  >
                    ×
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-[13px] text-neutral-300">
                    ${line.unitPrice.toFixed(2)}
                  </p>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`One fewer ${line.name}`}
                      className="flex h-8 min-w-8 items-center justify-center rounded border border-neutral-700 text-[13px] text-neutral-300"
                      onClick={() =>
                        setQuantity(line.inventoryItemId, line.quantity - 1)
                      }
                    >
                      −
                    </button>
                    <span className="w-6 text-center text-[13px] text-white">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      aria-label={`One more ${line.name}`}
                      disabled={line.quantity >= line.maxQuantity}
                      className="flex h-8 min-w-8 items-center justify-center rounded border border-neutral-700 text-[13px] text-neutral-300 disabled:opacity-30"
                      onClick={() =>
                        setQuantity(line.inventoryItemId, line.quantity + 1)
                      }
                    >
                      +
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-3 shrink-0 space-y-2 border-t border-neutral-800 pt-3">
            <p className="text-[12px] text-neutral-300">
              {count} card{count === 1 ? "" : "s"} · Subtotal ${subtotal.toFixed(2)}
              {cartNeedsPickup(lines) ? " · Free pickup" : ""}
            </p>
            <p className="text-[11px] text-neutral-500">
              Price locked while items stay in this cart on this device. Pickup holds are kept for 7 days.
              Trade credit and event pickup can be applied at the counter.
            </p>
            {cartCanBuildMagicDeck(game, lines) && commanderChoices ? (
              <div className="space-y-2 rounded-lg border border-indigo-800/50 bg-indigo-950/30 p-3">
                <p className="text-[12px] text-indigo-100">
                  Which card is the commander? The rest of this cart goes into the deck.
                </p>
                <ul className="space-y-1">
                  {commanderChoices.map((card) => (
                    <li key={card.inventoryItemId}>
                      <button
                        type="button"
                        disabled={buildingDeck}
                        onClick={() => void startCartDeck(cartCards(), card.name)}
                        className="w-full rounded-md border border-indigo-800/60 px-2 py-1.5 text-left text-[13px] text-white hover:border-indigo-300 disabled:opacity-50"
                      >
                        {card.name}
                      </button>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="text-[12px] text-neutral-400 underline"
                  onClick={() => setCommanderChoices(null)}
                >
                  Back to cart
                </button>
              </div>
            ) : cartCanBuildMagicDeck(game, lines) ? (
              <button
                type="button"
                disabled={customerLoading || buildingDeck}
                onClick={handleBuildDeck}
                className="text-[12px] text-indigo-300 underline decoration-neutral-600 underline-offset-2 hover:text-white disabled:opacity-50"
              >
                {buildingDeck ? "Building the deck…" : "Build a deck from this cart"}
              </button>
            ) : null}
            {cartNeedsPickup(lines) && !customer ? (
                <a
                href={`/sign-in?store=${encodeURIComponent(slug)}&return=1&redirect=${encodeURIComponent(`/s/${slug}/inventory`)}`}
                target="_top"
                className="block w-full rounded-lg bg-[var(--accent)] px-3 py-2.5 text-center text-[13px] font-semibold text-[var(--ink-900)] transition hover:bg-[var(--accent-hi)]"
              >
                Sign in to pay now
              </a>
            ) : (
              <button
                type="button"
                disabled={checkingOut || reserving}
                onClick={() => void checkout()}
                className="w-full rounded-lg bg-[var(--accent)] px-3 py-2.5 text-[13px] font-semibold text-[var(--ink-900)] transition hover:bg-[var(--accent-hi)] disabled:opacity-50"
              >
                {checkingOut ? "Opening checkout…" : "Pay now"}
              </button>
            )}

            {hasTokens ? (
              <p className="text-[11px] leading-relaxed text-neutral-400">
                Custom tokens are printed once your payment goes through, so they
                are paid online{customer ? "" : " and need you to sign in"}.
              </p>
            ) : customer ? (
              <button
                type="button"
                disabled={checkingOut || reserving}
                onClick={() => void reserveForPickup()}
                className="w-full rounded-lg border border-neutral-500 px-3 py-2.5 text-[13px] font-semibold text-white transition hover:border-[var(--accent)] hover:text-[var(--accent-hi)] disabled:opacity-50"
              >
                {reserving ? "Reserving…" : "Reserve — pay in store"}
              </button>
            ) : (
              <button
                type="button"
                disabled={checkingOut || reserving}
                onClick={() => setGuestReserveOpen((open) => !open)}
                className="w-full rounded-lg border border-neutral-500 px-3 py-2.5 text-[13px] font-semibold text-white transition hover:border-[var(--accent)] hover:text-[var(--accent-hi)] disabled:opacity-50"
              >
                Reserve — pay in store
              </button>
            )}

            {guestReserveOpen && !customer && !hasTokens ? (
              <div className="space-y-2 rounded-lg border border-neutral-700 bg-neutral-950/80 p-3">
                <p className="text-[12px] text-neutral-300">
                  Hold for 7 days at The Game Lodge. Name, email, and phone so staff know who it&apos;s for.
                </p>
                <label className="block text-[11px] text-neutral-400">
                  Name
                  <input
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-[13px] text-white"
                    autoComplete="name"
                  />
                </label>
                <label className="block text-[11px] text-neutral-400">
                  Email
                  <input
                    type="email"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-[13px] text-white"
                    autoComplete="email"
                  />
                </label>
                <label className="block text-[11px] text-neutral-400">
                  Phone
                  <input
                    type="tel"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-[13px] text-white"
                    autoComplete="tel"
                  />
                </label>
                <button
                  type="button"
                  disabled={reserving || !guestName.trim() || !guestEmail.trim() || !guestPhone.trim()}
                  onClick={() =>
                    void reserveForPickup({
                      name: guestName.trim(),
                      email: guestEmail.trim(),
                      phone: guestPhone.trim(),
                    })
                  }
                  className="w-full rounded-lg bg-[var(--accent)] px-3 py-2 text-[13px] font-semibold text-[var(--ink-900)] disabled:opacity-50"
                >
                  {reserving ? "Reserving…" : "Confirm reserve"}
                </button>
                <p className="text-[11px] text-neutral-500">
                  Prefer an account?{" "}
                  <a
                    href={`/sign-in?store=${encodeURIComponent(slug)}&return=1&redirect=${encodeURIComponent(`/s/${slug}/inventory`)}`}
                    target="_top"
                    className="underline hover:text-neutral-300"
                  >
                    Sign in — The Game Lodge
                  </a>
                </p>
              </div>
            ) : null}

            {buildDeckExplainer ? (
              <div className="space-y-2 rounded-lg border border-indigo-800/50 bg-indigo-950/30 p-3">
                <p className="text-[12px] text-indigo-100">
                  Sign in and this cart becomes a deck: the commander you picked, plus every other card in the cart.
                </p>
                <a
                  href={deckBuildSignInHref(slug, professorPathFromPile(slug))}
                  target="_top"
                  className="block w-full rounded-lg bg-indigo-500 px-3 py-2 text-center text-[13px] font-semibold text-[var(--ink-900)]"
                >
                  Sign in — The Game Lodge
                </a>
                <button
                  type="button"
                  className="text-[12px] text-neutral-400 underline"
                  onClick={() => setBuildDeckExplainer(false)}
                >
                  Back to cart
                </button>
              </div>
            ) : null}

            {credit && credit.balance > 0 ? (
              <p className="text-[10px] leading-relaxed text-neutral-400">
                You have ${credit.balance.toFixed(2)} in trade credit here. Online
                checkout takes card only — reserve for pickup and staff can apply
                your credit at the counter.
              </p>
            ) : !customer && !hasTokens ? (
              <p className="text-[10px] leading-relaxed text-neutral-500">
                No account needed to buy online or reserve with name/email/phone.
              </p>
            ) : null}
          </div>
        </>
      ) : (
        <p className="mt-3 text-xs leading-relaxed text-neutral-500" aria-live="polite">
          Your cart is empty. Open a card and tap Add.
        </p>
      )}
    </div>
  );
}
