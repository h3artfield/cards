import type { BuybackOrder } from "../types";

/**
 * Where an open buyback order is, in words a clerk can act on. The list used
 * to call everything before review "Building"; that hid the difference between
 * a customer still adding cards, a worker busy on them, and a worker that
 * stopped.
 */
export type OrderPipelineState =
  | "customer_adding"
  | "processing"
  | "stuck"
  | "failed"
  | "ready"
  | "declined"
  | "closed";

export type OrderPipelineStatus = {
  state: OrderPipelineState;
  /** One line for the list: "Processing: 3 of 8 cards". */
  headline: string;
  /** Lines for the detail panel. */
  details: string[];
  /** The last time the worker or the customer touched the order, if known. */
  lastActivityAt?: string;
  /** Start processing again (only when it stopped). */
  canRetry: boolean;
  /** Cancel the order with no purchase (anything not yet paid or cancelled). */
  canCancel: boolean;
};

/** The worker saves a heartbeat after every card; this long without one means it stopped. */
export const PROCESSING_STALL_MS = 5 * 60 * 1000;

const FAILED_STEPS = new Set(["job_failed", "card_processing_failed"]);

const STEP_WORDS: Record<string, string> = {
  submit_accepted: "Submitted, waiting for the worker to start",
  job_started: "Worker started",
  staff_retry: "Restarted by staff, waiting for the worker",
  order_finalized: "All cards done",
  job_failed: "The worker hit an error and stopped",
  card_processing_failed: "A card failed to process",
  v1_async_enrichment_started: "Adding extra price detail",
  v1_async_enrichment_complete: "Extra price detail done",
};

/** "card_processing:abc" and the like, in words. Unknown steps are shown as they are. */
export function describeProcessingStep(step: string | undefined): string | null {
  if (!step) return null;
  if (STEP_WORDS[step]) return STEP_WORDS[step]!;
  if (step.startsWith("card_processing:")) return "Working on a card";
  if (step.startsWith("card_complete:")) return "Finished a card";
  if (step.startsWith("card_failed:")) return "A card failed to process";
  return step;
}

function minutesAgo(iso: string, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60_000));
}

function agoWords(iso: string, nowMs: number): string {
  const minutes = minutesAgo(iso, nowMs);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} days ago`;
}

const READY = new Set<BuybackOrder["status"]>(["under_review", "offer_ready", "accepted"]);

export function describeOrderPipeline(input: {
  order: Pick<
    BuybackOrder,
    "status" | "submittedAt" | "createdAt" | "processingStartedAt" | "processingHeartbeatAt" | "lastCompletedStep"
  >;
  cardCount: number;
  cardsProcessedCount: number;
  nowMs?: number;
}): OrderPipelineStatus {
  const { order, cardCount, cardsProcessedCount } = input;
  const nowMs = input.nowMs ?? Date.now();
  const cards = `${cardsProcessedCount} of ${cardCount} card${cardCount === 1 ? "" : "s"}`;
  const step = describeProcessingStep(order.lastCompletedStep);

  if (order.status === "paid" || order.status === "cancelled") {
    return { state: "closed", headline: order.status === "paid" ? "Paid" : "Cancelled", details: [], canRetry: false, canCancel: false };
  }

  if (READY.has(order.status)) {
    return { state: "ready", headline: "Ready for review", details: [`${cardCount} card${cardCount === 1 ? "" : "s"} processed.`], canRetry: false, canCancel: true };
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
    const since = order.createdAt ? agoWords(order.createdAt, nowMs) : null;
    return {
      state: "customer_adding",
      headline: cardCount ? `Customer adding cards (${cardCount} so far)` : "Customer hasn't added cards yet",
      details: [
        "The customer hasn't submitted this order. Nothing is being processed until they do.",
        ...(since ? [`Started ${since}.`] : []),
        "If they've left, cancel it.",
      ],
      lastActivityAt: order.createdAt,
      canRetry: false,
      canCancel: true,
    };
  }

  // submitted or processing: the worker's turn.
  const last = order.processingHeartbeatAt ?? order.processingStartedAt ?? order.submittedAt;
  const failed = FAILED_STEPS.has(order.lastCompletedStep ?? "");
  const stalled = !failed && Boolean(last) && nowMs - Date.parse(last!) >= PROCESSING_STALL_MS;
  const details = [
    `${cards} processed.`,
    ...(step ? [`Last step: ${step}.`] : []),
    ...(last ? [`Last activity ${agoWords(last, nowMs)}.`] : []),
  ];

  if (failed) {
    return {
      state: "failed",
      headline: `Stopped with an error: ${cards}`,
      details: [...details, "Retry to start processing again, or cancel the order."],
      lastActivityAt: last,
      canRetry: true,
      canCancel: true,
    };
  }
  if (stalled) {
    return {
      state: "stuck",
      headline: `Stuck: ${cards}, no progress for ${minutesAgo(last!, nowMs)} minutes`,
      details: [...details, "The worker hasn't reported in 5 minutes. Retry to start it again, or cancel the order."],
      lastActivityAt: last,
      canRetry: true,
      canCancel: true,
    };
  }
  return {
    state: "processing",
    headline: `Processing: ${cards}`,
    details,
    lastActivityAt: last,
    canRetry: false,
    canCancel: true,
  };
}
