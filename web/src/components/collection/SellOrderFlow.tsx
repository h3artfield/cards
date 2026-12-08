"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CollectionBinderImport } from "@/components/collection/CollectionBinderImport";
import { CollectionCardSearch } from "@/components/collection/CollectionCardSearch";
import { CollectionChangePrinting } from "@/components/collection/CollectionChangePrinting";
import { CollectionPrintingPicker } from "@/components/collection/CollectionPrintingPicker";
import { apiFetch } from "@/lib/api-client";
import {
  authButton,
  authButtonSecondary,
  authError,
  authInput,
  authLabel,
  authSubtext,
} from "@/lib/customer-auth-ui";
import type { CollectionGame } from "@/lib/collection/collection-game";
import type { CollectionImportCandidate } from "@/lib/collection/collection-import-parse";
import type { CollectionFinish } from "@/lib/collection/collection-finish";
import { collectionPrintingImage } from "@/lib/collection/collection-printing-image";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import {
  addSellDraft,
  clearSellDraft,
  readSellDraft,
  removeSellDraft,
  writeSellDraft,
} from "@/lib/collection/sell-order-draft";
import {
  chicagoTodayIso,
  dropOffHorizonIso,
} from "@/lib/collection/sell-dropoff-date";
import type { CollectionCard, ConditionEstimate } from "@/lib/types";

const CONDITIONS: Array<{ id: ConditionEstimate; label: string }> = [
  { id: "NM", label: "Near Mint" },
  { id: "LP", label: "Lightly Played" },
  { id: "MP", label: "Moderately Played" },
  { id: "HP", label: "Heavily Played" },
  { id: "DMG", label: "Damaged" },
];

type Step = "choose" | "list" | "manual" | "review" | "date";

type SellQuote = {
  cash: number;
  credit: number;
  pricedCount: number;
  unpricedCount: number;
  notice: string;
  steadiedCount?: number;
};

function money(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

function needsPrinting(card: CollectionCard): boolean {
  if (card.scryfallId?.trim()) return false;
  return Boolean(card.needsReview) || card.displayName === "Unidentified card" || !card.setName?.trim();
}

export function SellOrderFlow({
  slug,
  game,
  cards,
  startAtReview,
  reviewToken,
  onCards,
  onNotice,
  onError,
}: {
  slug: string;
  game: CollectionGame;
  cards: CollectionCard[];
  startAtReview: boolean;
  reviewToken: number;
  onCards: (incoming: CollectionCard[]) => void;
  onNotice: (message: string | null) => void;
  onError: (message: string | null) => void;
}) {
  const [step, setStep] = useState<Step>(startAtReview ? "review" : "choose");
  const [ids, setIds] = useState<string[]>([]);
  const [dropOffDate, setDropOffDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<SellQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteAttempt, setQuoteAttempt] = useState(0);

  useEffect(() => {
    const stored = readSellDraft(slug);
    setIds(stored);
    if (reviewToken > 0 || (startAtReview && stored.length > 0)) setStep("review");
  }, [slug, startAtReview, reviewToken]);

  const draft = useMemo(() => {
    const byId = new Map(cards.map((card) => [card.id, card]));
    return ids
      .map((id) => byId.get(id))
      .filter((card): card is CollectionCard => Boolean(card && card.status === "owned"));
  }, [cards, ids]);

  const openLines = draft.filter(needsPrinting);
  const offerKey = openLines.length
    ? ""
    : draft
        .map((card) =>
          [
            card.id,
            card.quantity ?? 1,
            card.conditionEstimate ?? "",
            card.finish ?? "",
            card.scryfallId ?? "",
          ].join(":"),
        )
        .join("|");

  useEffect(() => {
    if (!offerKey) {
      setQuote(null);
      setQuoteLoading(false);
      setQuoteError(null);
      return;
    }
    const cardIds = offerKey.split("|").map((row) => row.split(":")[0]).filter(Boolean);
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoteLoading(true);
      setQuoteError(null);
      void apiFetch<{ quote: SellQuote }>(
        `/api/store/${encodeURIComponent(slug)}/collection/sell-quote`,
        { method: "POST", body: JSON.stringify({ cardIds }), signal: controller.signal },
      )
        .then((data) => {
          if (!active) return;
          setQuote(data.quote);
          setQuoteError(null);
        })
        .catch(() => {
          if (!active || controller.signal.aborted) return;
          setQuote(null);
          setQuoteError("Couldn't check prices.");
        })
        .finally(() => {
          if (active) setQuoteLoading(false);
        });
    }, 350);
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [offerKey, quoteAttempt, slug]);

  function remember(next: string[]) {
    setIds(writeSellDraft(slug, next));
  }

  function added(card: CollectionCard) {
    onCards([card]);
    setIds(addSellDraft(slug, [card.id]));
    onError(null);
  }

  async function saveFields(
    card: CollectionCard,
    patch: { quantity?: number; condition?: ConditionEstimate },
  ) {
    onError(null);
    try {
      const data = await apiFetch<{ card?: CollectionCard; removed?: string }>(
        `/api/store/${encodeURIComponent(slug)}/collection/${encodeURIComponent(card.id)}`,
        { method: "PATCH", body: JSON.stringify(patch) },
      );
      if (data.removed) {
        setIds(removeSellDraft(slug, card.id));
        onCards([]);
        return;
      }
      if (data.card) onCards([data.card]);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update that card");
    }
  }

  async function remove(card: CollectionCard) {
    onError(null);
    try {
      await apiFetch(
        `/api/store/${encodeURIComponent(slug)}/collection/${encodeURIComponent(card.id)}`,
        { method: "DELETE" },
      );
      setIds(removeSellDraft(slug, card.id));
      onCards([]);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not remove that card");
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!draft.length || !dropOffDate || openLines.length) return;
    setBusy(true);
    onError(null);
    try {
      const result = await apiFetch<{
        order: { id: string };
        label: string;
        customerSent: boolean;
      }>(`/api/store/${encodeURIComponent(slug)}/collection/sell-dropoff`, {
        method: "POST",
        body: JSON.stringify({ cardIds: draft.map((card) => card.id), date: dropOffDate }),
      });
      clearSellDraft(slug);
      window.location.assign(`/order/${result.order.id}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send that order");
      setBusy(false);
    }
  }

  if (step === "choose") {
    return (
      <div className="mt-8 space-y-3">
        <p className={authSubtext}>
          How do you want to add the cards you're selling?
        </p>
        <Link
          href={`/s/${slug}/collection/scan?sell=1`}
          className={`block ${authButton} no-underline`}
        >
          Scan cards
        </Link>
        <button type="button" className={authButtonSecondary} onClick={() => setStep("list")}>
          Import a list
        </button>
        <button type="button" className={authButtonSecondary} onClick={() => setStep("manual")}>
          Type a card
        </button>
        {ids.length > 0 ? (
          <button type="button" className={authButtonSecondary} onClick={() => setStep("review")}>
            Review {ids.length} card{ids.length === 1 ? "" : "s"}
          </button>
        ) : null}
      </div>
    );
  }

  if (step === "list") {
    return (
      <div className="mt-8 space-y-4">
        <button type="button" className="text-xs text-neutral-400 underline" onClick={() => setStep("choose")}>
          Back
        </button>
        <CollectionBinderImport
          slug={slug}
          game={game}
          cards={cards}
          onCards={(incoming) => {
            onCards(incoming);
            if (incoming.length) {
              setIds(addSellDraft(slug, incoming.map((card) => card.id)));
              setStep("review");
            }
          }}
          onNotice={(message) => onNotice(message)}
          onError={onError}
        />
        <p className={authSubtext}>
          A line we can't match stays on the review. Pick the printing, or remove it.
        </p>
      </div>
    );
  }

  if (step === "manual") {
    return (
      <div className="mt-8 space-y-4">
        <button type="button" className="text-xs text-neutral-400 underline" onClick={() => setStep("choose")}>
          Back
        </button>
        {game === "magic" ? (
          <CollectionCardSearch slug={slug} onAdded={added} />
        ) : (
          <p className={authSubtext}>
            Typing a name is Magic-only. Scan the card or import a list for this game.
          </p>
        )}
        <button
          type="button"
          className={authButton}
          disabled={ids.length === 0}
          onClick={() => setStep("review")}
        >
          Review {ids.length} card{ids.length === 1 ? "" : "s"}
        </button>
      </div>
    );
  }

  if (step === "date") {
    return (
      <form className="mt-8 space-y-3" onSubmit={(event) => void confirm(event)}>
        <button type="button" className="text-xs text-neutral-400 underline" onClick={() => setStep("review")}>
          Back to the cards
        </button>
        <label className={authLabel} htmlFor="sell-dropoff-date">
          When will you bring {draft.length} card{draft.length === 1 ? "" : "s"} in?
        </label>
        <input
          id="sell-dropoff-date"
          type="date"
          required
          value={dropOffDate}
          min={chicagoTodayIso()}
          max={dropOffHorizonIso()}
          onChange={(event) => setDropOffDate(event.target.value)}
          className={authInput}
        />
        <p className={authSubtext}>
          Same day is fine, and the latest day is 7 days from today. The order is
          sent after you pick the day, and that day goes on the order and in the
          email to you and the shop.
        </p>
        <SellOfferSummary
          quote={quote}
          loading={quoteLoading}
          error={quoteError}
          onRetry={() => setQuoteAttempt((attempt) => attempt + 1)}
        />
        <button
          type="submit"
          className={authButton}
          disabled={busy || !dropOffDate || draft.length === 0 || quoteLoading || !quote}
        >
          {busy ? "Sending…" : "Submit order"}
        </button>
      </form>
    );
  }

  return (
    <div className="mt-8 space-y-4">
      <button type="button" className="text-xs text-neutral-400 underline" onClick={() => setStep("choose")}>
        Add more cards
      </button>
      {draft.length === 0 ? (
        <p className={authSubtext}>No cards on this order yet.</p>
      ) : (
        <ul className="space-y-3">
          {draft.map((card) => (
            <SellReviewRow
              key={card.id}
              slug={slug}
              card={card}
              onChanged={(next) => onCards([next])}
              onError={onError}
              onQuantity={(quantity) => void saveFields(card, { quantity })}
              onCondition={(condition) => void saveFields(card, { condition })}
              onRemove={() => void remove(card)}
            />
          ))}
        </ul>
      )}
      {openLines.length > 0 ? (
        <p className={authError}>
          {openLines.length} line{openLines.length === 1 ? "" : "s"} still need a printing.
          Pick the card, or remove the line.
        </p>
      ) : (
        <SellOfferSummary
          quote={quote}
          loading={quoteLoading}
          error={quoteError}
          onRetry={() => setQuoteAttempt((attempt) => attempt + 1)}
        />
      )}
      <button
        type="button"
        className={authButton}
        disabled={draft.length === 0 || openLines.length > 0 || quoteLoading || !quote}
        onClick={() => {
          remember(draft.map((card) => card.id));
          setStep("date");
        }}
      >
        Choose the drop-off day
      </button>
    </div>
  );
}

function SellOfferSummary({
  quote,
  loading,
  error,
  onRetry,
}: {
  quote: SellQuote | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <div className="border border-neutral-700 p-4">
      {loading && !quote ? <p className={authSubtext}>Checking prices…</p> : null}
      {error && !loading ? (
        <p className={authError}>
          {error}{" "}
          <button type="button" className="underline" onClick={onRetry}>
            Check again
          </button>
        </p>
      ) : null}
      {quote && quote.pricedCount > 0 ? (
        <div className="flex flex-wrap gap-6">
          <p className="text-sm text-[var(--text-hi)]">
            Cash <span className="text-lg font-semibold">{money(quote.cash)}</span>
          </p>
          <p className="text-sm text-[var(--text-hi)]">
            Store credit <span className="text-lg font-semibold">{money(quote.credit)}</span>
          </p>
        </div>
      ) : quote ? (
        <p className={authSubtext}>No market price for these cards yet.</p>
      ) : null}
      {quote && quote.unpricedCount > 0 && quote.pricedCount > 0 ? (
        <p className={`mt-2 ${authSubtext}`}>
          {quote.unpricedCount} card{quote.unpricedCount === 1 ? "" : "s"} had no market price
          and {quote.unpricedCount === 1 ? "isn't" : "aren't"} in this total.
        </p>
      ) : null}
      {quote && quote.steadiedCount ? (
        <p className={`mt-2 ${authSubtext}`}>
          A price that jumped far above recent sales was held to the typical price from the last 30 days.
        </p>
      ) : null}
      <p className={`mt-2 ${authSubtext}`}>
        {quote?.notice ??
          "Prices are based on these cards and conditions and are subject to change based on the store's grading."}
      </p>
    </div>
  );
}

function SellReviewRow({
  slug,
  card,
  onChanged,
  onError,
  onQuantity,
  onCondition,
  onRemove,
}: {
  slug: string;
  card: CollectionCard;
  onChanged: (card: CollectionCard) => void;
  onError: (message: string | null) => void;
  onQuantity: (quantity: number) => void;
  onCondition: (condition: ConditionEstimate) => void;
  onRemove: () => void;
}) {
  const [qty, setQty] = useState(String(card.quantity ?? 1));
  const [photo, setPhoto] = useState(false);
  const open = needsPrinting(card);
  const named = card.displayName === "Unidentified card" ? "" : scryfallNamedImageUrl(card.displayName);
  const image = photo ? named || card.frontImageUrl : collectionPrintingImage(card);

  return (
    <li className="border border-neutral-800 p-3">
      <div className="flex gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image}
          alt=""
          className="h-20 w-14 rounded object-cover"
          onError={() => setPhoto(true)}
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white">{card.displayName}</p>
          <p className={authSubtext}>
            {[card.setName, card.cardNumber ? `#${card.cardNumber}` : null]
              .filter(Boolean)
              .join(" · ") || (open ? "Printing not chosen yet" : "Printing")}
            {card.detailsChosen && card.finish === "foil" ? " · Foil" : card.detailsChosen && card.finish === "etched" ? " · Etched" : ""}
          </p>
          {open ? (
            <p className={`mt-1 ${authSubtext}`}>
              {card.displayName === "Unidentified card"
                ? "We couldn't tell which card this is. Pick the printing, or remove it."
                : `Pick the printing of ${card.displayName} you're selling.`}
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className="text-xs text-neutral-400">
          Quantity
          <input
            type="number"
            min={1}
            inputMode="numeric"
            value={qty}
            onChange={(event) => setQty(event.target.value)}
            onBlur={() => {
              const quantity = Math.floor(Number(qty));
              if (!Number.isFinite(quantity) || quantity < 1) {
                setQty(String(card.quantity ?? 1));
                return;
              }
              onQuantity(quantity);
            }}
            className={`${authInput} mt-1 w-24`}
          />
        </label>
        <label className="text-xs text-neutral-400">
          Condition
          <select
            value={card.conditionEstimate ?? ""}
            onChange={(event) => {
              const condition = event.target.value as ConditionEstimate;
              if (condition) onCondition(condition);
            }}
            className={`${authInput} mt-1`}
          >
            <option value="">We'll review</option>
            {CONDITIONS.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {open ? (
        <SellPrintingSearch slug={slug} card={card} onChanged={onChanged} onError={onError} />
      ) : (
        <CollectionChangePrinting slug={slug} card={card} onChanged={onChanged} />
      )}
      <button type="button" className="mt-2 text-xs text-neutral-400 underline" onClick={onRemove}>
        Remove
      </button>
    </li>
  );
}

function SellPrintingSearch({
  slug,
  card,
  onChanged,
  onError,
}: {
  slug: string;
  card: CollectionCard;
  onChanged: (card: CollectionCard) => void;
  onError: (message: string | null) => void;
}) {
  const [query, setQuery] = useState(card.displayName === "Unidentified card" ? "" : card.displayName);
  const [hits, setHits] = useState<CollectionImportCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const debounceRef = useRef<number | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setTotal(0);
      setSearching(false);
      return;
    }
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    const request = ++requestRef.current;
    debounceRef.current = window.setTimeout(() => {
      setSearching(true);
      void apiFetch<{ results?: CollectionImportCandidate[]; total?: number; failed?: boolean }>(
        `/api/store/${encodeURIComponent(slug)}/collection/card-search?q=${encodeURIComponent(q)}`,
      )
        .then((data) => {
          if (request !== requestRef.current) return;
          setHits(data.results ?? []);
          setTotal(data.total ?? data.results?.length ?? 0);
          setError(data.failed ? "The card database didn't answer. Try the name again." : null);
        })
        .catch(() => {
          if (request !== requestRef.current) return;
          setHits([]);
          setTotal(0);
          setError("The card database didn't answer. Try the name again.");
        })
        .finally(() => {
          if (request === requestRef.current) setSearching(false);
        });
    }, 280);
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [query, slug]);

  async function pick(scryfallId: string, finish: CollectionFinish) {
    const hit = hits.find((row) => row.scryfallId === scryfallId);
    const previous = card;
    onChanged({
      ...card,
      scryfallId,
      finish,
      displayName: hit?.name || card.displayName,
      setName: hit?.setName ?? (hit?.setCode ? hit.setCode.toUpperCase() : card.setName),
      cardNumber: hit?.collectorNumber ?? card.cardNumber,
      frontImageUrl: hit?.imageNormal ?? card.frontImageUrl,
      needsReview: false,
      identityLocked: true,
    });
    setSaving(`${scryfallId}:${finish}`);
    setError(null);
    onError(null);
    try {
      const data = await apiFetch<{ card: CollectionCard }>(
        `/api/store/${encodeURIComponent(slug)}/collection/${encodeURIComponent(card.id)}`,
        { method: "PATCH", body: JSON.stringify({ scryfallId, finish }) },
      );
      onChanged(data.card);
    } catch (err) {
      onChanged(previous);
      const message = err instanceof Error ? err.message : "Could not save that printing";
      setError(message);
      onError(message);
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="mt-2">
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Card name"
        className={authInput}
        aria-label="Search for the printing"
      />
      {searching ? <p className={`mt-2 ${authSubtext}`}>Searching printings…</p> : null}
      {error ? <p className={`mt-2 ${authError}`}>{error}</p> : null}
      {searching || error ? null : (
        <CollectionPrintingPicker
          candidates={hits}
          total={total}
          busyId={saving}
          onPick={(id, finish) => void pick(id, finish)}
        />
      )}
    </div>
  );
}
