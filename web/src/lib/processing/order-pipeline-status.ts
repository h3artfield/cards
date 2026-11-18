import type { BuybackOrder } from "../types";

/**
 * Where an open buyback order is, in words a clerk can act on. The list used
 * to call everything before review "Building"; that hid the difference between
 * a customer still adding cards, cards being worked on, and work that stopped.
 */
export type OrderPipelineState =
  | "customer_adding"
  | "processing"
  | "stuck"
  | "failed"
  | "no_cards"
  | "ready"
  | "declined"
  | "closed";

export type OrderPipelineStatus = {
  state: OrderPipelineState;
  /** One line for the list: "Processing: 3 of 8 cards done". */
  headline: string;
  /** Lines for the detail panel. */
  details: string[];
  /** The last time anything happened to the order, if known. */
  lastActivityAt?: string;
  /** Start processing again (only when it stopped and has cards). */
  canRetry: boolean;
  /** Cancel the order with no purchase (anything not yet paid or cancelled). */
  canCancel: boolean;
};

/** A heartbeat is saved after every card; this long without one means it stopped. */
export const PROCESSING_STALL_MS = 5 * 60 * 1000;
const STALL_MINUTES = PROCESSING_STALL_MS / 60_000;

/** A draft this old is probably a customer who walked away. */
const ABANDONED_DRAFT_MS = 60 * 60 * 1000;

const STEP_WORDS: Record<string, string> = {
  submit_accepted: "Submitted, waiting to start",
  job_started: "Started",
  staff_retry: "Restarted by staff, waiting to start",
  order_finalized: "All cards done",
  job_failed: "It hit an error and stopped",
  v1_async_enrichment_started: "Adding extra price detail",
  v1_async_enrichment_complete: "Extra price detail done",
};

/** The order's last step in words. Anything unrecognised is just "Working". */
export function describeProcessingStep(step: string | undefined): string | null {
  if (!step) return null;
  if (STEP_WORDS[step]) return STEP_WORDS[step]!;
  if (step.startsWith("card_processing:")) return "Working on a card";
  if (step.startsWith("card_complete:")) return "Finished a card";
  if (step.startsWith("card_failed:")) return "A card failed to process";
  return "Working";
}

/** Milliseconds since the epoch, or null for a missing or unreadable time. */
function readTime(iso: string | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function agoWords(ms: number, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - ms) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

/** "7 minutes", "3 hours", "2 days": how long nothing has happened. */
function spanWords(ms: number, nowMs: number): string {
  return agoWords(ms, nowMs).replace(/ ago$/, "").replace("just now", "under a minute");
}

function cardsWord(n: number): string {
  return `${n} card${n === 1 ? "" : "s"}`;
}

const READY_WORDS: Partial<Record<BuybackOrder["status"], { headline: string; detail: string }>> = {
  under_review: { headline: "Needs your review", detail: "Open the order to check the cards and send the offer." },
  offer_ready: { headline: "Offer sent, waiting for the customer", detail: "The customer has the offer and hasn't answered yet." },
  accepted: { headline: "Customer accepted: finish the purchase", detail: "Open the order to pay them and complete it." },
};

export function describeOrderPipeline(input: {
  order: Pick<
    BuybackOrder,
    "status" | "submittedAt" | "createdAt" | "processingStartedAt" | "processingHeartbeatAt" | "lastCompletedStep"
  >;
  cardCount: number;
  cardsProcessedCount: number;
  nowMs?: number;
}): OrderPipelineStatus {
  const { order } = input;
  const nowMs = input.nowMs ?? Date.now();
  const cardCount = Math.max(0, input.cardCount);
  const done = Math.min(Math.max(0, input.cardsProcessedCount), cardCount);
  const progress = `${done} of ${cardsWord(cardCount)} done`;

  if (order.status === "paid" || order.status === "cancelled") {
    return { state: "closed", headline: order.status === "paid" ? "Paid" : "Cancelled", details: [], canRetry: false, canCancel: false };
  }

  const ready = READY_WORDS[order.status];
  if (ready) {
    return { state: "ready", headline: ready.headline, details: [`${cardsWord(cardCount)}.`, ready.detail], canRetry: false, canCancel: true };
  }

  if (order.status === "declined") {
    return {
      state: "declined",
      headline: "Customer declined the offer",
      details: ["Cancel it to close the order, or open it to look at the cards."],
      canRetry: false,
      canCancel: true,
    };
  }

  if (order.status === "draft" || order.status === "scanning") {
    const started = readTime(order.createdAt);
    const details = ["The customer hasn't submitted this order. Nothing is processed until they do."];
    if (started !== null) details.push(`Started ${agoWords(started, nowMs)}.`);
    if (started !== null && nowMs - started >= ABANDONED_DRAFT_MS) details.push("If they've left, cancel it.");
    return {
      state: "customer_adding",
      headline: cardCount ? `Customer adding cards (${cardCount} so far)` : "Customer hasn't added cards yet",
      details,
      lastActivityAt: order.createdAt,
      canRetry: false,
      canCancel: true,
    };
  }

  // submitted or processing: the cards are being worked on, or should be.
  const lastIso = [order.processingHeartbeatAt, order.processingStartedAt, order.submittedAt, order.createdAt].find(
    (t) => readTime(t) !== null,
  );
  const last = readTime(lastIso);
  const step = describeProcessingStep(order.lastCompletedStep);
  const details = [
    `${progress}.`,
    ...(step ? [`Last step: ${step}.`] : []),
    ...(last !== null ? [`Last activity ${agoWords(last, nowMs)}.`] : []),
  ];

  if (cardCount === 0) {
    return {
      state: "no_cards",
      headline: "No cards to process",
      details: ["This order was submitted with no cards. Cancel it."],
      lastActivityAt: lastIso,
      canRetry: false,
      canCancel: true,
    };
  }
  if (order.lastCompletedStep === "job_failed") {
    return {
      state: "failed",
      headline: `Stopped with an error after ${progress}`,
      details: [...details, "Retry to start it again, or cancel the order."],
      lastActivityAt: lastIso,
      canRetry: true,
      canCancel: true,
    };
  }
  // No readable time at all: nothing to say how long it has been quiet, so offer Retry.
  if (last === null || nowMs - last >= PROCESSING_STALL_MS) {
    return {
      state: "stuck",
      headline: last === null ? `Stuck: ${progress}` : `Stuck: ${progress}, nothing for ${spanWords(last, nowMs)}`,
      details: [...details, `Nothing has happened for ${STALL_MINUTES} minutes. Retry to start it again, or cancel the order.`],
      lastActivityAt: lastIso,
      canRetry: true,
      canCancel: true,
    };
  }
  return {
    state: "processing",
    headline: `Processing: ${progress}`,
    details,
    lastActivityAt: lastIso,
    canRetry: false,
    canCancel: true,
  };
}
