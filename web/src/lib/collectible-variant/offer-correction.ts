import type { MagicResolution } from "./types";

export function offerRatesFromSettings(settings: { defaultCashPercent: number; defaultTradePercent: number }): {
  cashRate: number;
  creditRate: number;
} {
  return { cashRate: settings.defaultCashPercent, creditRate: settings.defaultTradePercent };
}

export type OfferStanding = "proposed" | "accepted" | "completed";

export type OfferCorrectionPlan = {
  action: "unchanged" | "recalculate" | "manual_required" | "preserved_completed";
  stale: boolean;
  automaticOfferEligible: boolean;
  proposedCash?: number;
  proposedCredit?: number;
  requiresConfirmation: boolean;
  appliedToCompletedTransaction: false;
  audit: { reason: string; change: string };
};

/**
 * Future staff-correction behavior. This plans an offer. It does not write orders,
 * inventory, or completed transactions.
 */
export function planOfferAfterVariantChange(input: {
  previousFingerprint?: string;
  nextFingerprint?: string;
  resolution: MagicResolution;
  standing: OfferStanding;
  cashRate: number;
  creditRate: number;
}): OfferCorrectionPlan {
  const selected = input.resolution.selected;
  const changed = Boolean(input.previousFingerprint && input.nextFingerprint && input.previousFingerprint !== input.nextFingerprint);
  if (input.standing === "accepted" || input.standing === "completed") {
    return {
      action: "preserved_completed",
      stale: changed,
      automaticOfferEligible: false,
      requiresConfirmation: false,
      appliedToCompletedTransaction: false,
      audit: { reason: "Completed or accepted money was left unchanged", change: "preserve_transaction" },
    };
  }
  if (!changed && input.previousFingerprint) {
    return {
      action: "unchanged",
      stale: false,
      automaticOfferEligible: input.resolution.automaticOfferEligible,
      requiresConfirmation: false,
      appliedToCompletedTransaction: false,
      audit: { reason: "The confirmed variant matches the valued variant", change: "none" },
    };
  }
  if (!selected || selected.market.kind !== "exact" || !(selected.market.amount && selected.market.amount > 0)) {
    return {
      action: "manual_required",
      stale: true,
      automaticOfferEligible: false,
      requiresConfirmation: true,
      appliedToCompletedTransaction: false,
      audit: { reason: "The new variant has no exact provider price", change: "manual_valuation_required" },
    };
  }
  const amount = selected.market.amount;
  return {
    action: "recalculate",
    stale: true,
    automaticOfferEligible: false,
    proposedCash: Math.round(amount * input.cashRate * 100) / 100,
    proposedCredit: Math.round(amount * input.creditRate * 100) / 100,
    requiresConfirmation: true,
    appliedToCompletedTransaction: false,
    audit: { reason: "Proposed offer was marked stale until staff confirm the new exact price", change: "propose_recalculate" },
  };
}

export function offerStandingForOrder(status: string): OfferStanding {
  if (status === "accepted" || status === "paid") return "accepted";
  return "proposed";
}

/**
 * Fields to write onto a proposed card. Completed transactions return null.
 * staffDecision "no" is the signal revision 00862 already refuses to purchase.
 * offerHold tells this app the card is waiting for a price, not a customer pass.
 */
export function staleOfferCardPatch(input: {
  plan: OfferCorrectionPlan;
  marketAmount?: number;
  manualMarket?: number;
}): {
  marketPrice: number;
  cashOffer: number;
  tradeOffer: number;
  status: "manual_review";
  staffDecision: "no";
  offerValuation: "unavailable" | "exact";
  offerHold: "manual_price" | "confirm_price";
} | null {
  if (input.plan.action === "preserved_completed" || input.plan.action === "unchanged") return null;
  if (input.plan.action === "manual_required") {
    if (input.manualMarket != null && input.manualMarket >= 0) return null;
    return {
      marketPrice: 0,
      cashOffer: 0,
      tradeOffer: 0,
      status: "manual_review",
      staffDecision: "no",
      offerValuation: "unavailable",
      offerHold: "manual_price",
    };
  }
  return {
    marketPrice: input.marketAmount ?? 0,
    cashOffer: input.plan.proposedCash ?? 0,
    tradeOffer: input.plan.proposedCredit ?? 0,
    status: "manual_review",
    staffDecision: "no",
    offerValuation: "exact",
    offerHold: "confirm_price",
  };
}

/** A staff value for this card only. Zero is a real value. It does not become a provider price. */
export function manualOfferFields(input: {
  amount: number;
  cashRate: number;
  creditRate: number;
  operator: string;
  reason: string;
  fingerprint?: string;
  accept: boolean;
}): {
  marketPrice: number;
  cashOffer: number;
  tradeOffer: number;
  status: "manual_review" | "approved";
  staffDecision: "yes" | "no";
  offerValuation: "manual";
  offerHold: undefined;
  variantManualMarket: true;
  manualValuation: {
    amount: number;
    source: string;
    reason: string;
    operator: string;
    at: string;
    variantFingerprint?: string;
  };
} {
  const amount = Math.round(input.amount * 100) / 100;
  return {
    marketPrice: amount,
    cashOffer: Math.round(amount * input.cashRate * 100) / 100,
    tradeOffer: Math.round(amount * input.creditRate * 100) / 100,
    status: input.accept ? "approved" : "manual_review",
    staffDecision: input.accept ? "yes" : "no",
    offerValuation: "manual",
    offerHold: undefined,
    variantManualMarket: true,
    manualValuation: {
      amount,
      source: "staff",
      reason: input.reason,
      operator: input.operator,
      at: new Date().toISOString(),
      ...(input.fingerprint ? { variantFingerprint: input.fingerprint } : {}),
    },
  };
}
