import type { ScannedCard } from "../types";

function namedSpecialty(treatment?: string): boolean {
  const value = treatment?.trim();
  return Boolean(value && value !== "None");
}

/**
 * Background processing replaces the whole card. A clerk can confirm a finish
 * while that work is still running. Keep the later confirmation, and do not
 * leave a specialty finish priced as the finish processing guessed.
 */
export function preserveStaffVariantConfirmation(
  processed: ScannedCard,
  stored: ScannedCard | null,
): ScannedCard {
  if (!stored?.variantFingerprint) return processed;

  const storedAt = stored.variantConfirmedAt ?? "";
  const processedAt = processed.variantConfirmedAt ?? "";
  if (
    processed.variantFingerprint &&
    processedAt &&
    storedAt &&
    processedAt > storedAt
  ) {
    return processed;
  }
  if (
    processed.variantFingerprint === stored.variantFingerprint &&
    processedAt >= storedAt
  ) {
    return processed;
  }

  const merged: ScannedCard = {
    ...processed,
    variantTreatment: stored.variantTreatment,
    variantFingerprint: stored.variantFingerprint,
    variantConfirmedAt: stored.variantConfirmedAt,
  };

  if (stored.offerValuation === "manual" || stored.manualValuation) {
    return {
      ...merged,
      marketPrice: stored.marketPrice,
      cashOffer: stored.cashOffer,
      tradeOffer: stored.tradeOffer,
      status: stored.status,
      staffDecision: stored.staffDecision,
      offerValuation: stored.offerValuation,
      offerHold: stored.offerHold,
      variantManualMarket: stored.variantManualMarket,
      manualValuation: stored.manualValuation,
      conditionLadder: stored.conditionLadder,
    };
  }

  if (stored.offerHold || stored.offerValuation === "unavailable") {
    return {
      ...merged,
      marketPrice: stored.marketPrice,
      cashOffer: stored.cashOffer,
      tradeOffer: stored.tradeOffer,
      status: stored.status,
      staffDecision: stored.staffDecision,
      offerValuation: stored.offerValuation,
      offerHold: stored.offerHold,
      conditionLadder: stored.conditionLadder,
    };
  }

  if (
    namedSpecialty(stored.variantTreatment) &&
    processed.variantFingerprint !== stored.variantFingerprint
  ) {
    return {
      ...merged,
      marketPrice: 0,
      cashOffer: 0,
      tradeOffer: 0,
      status: "manual_review",
      staffDecision: "no",
      offerValuation: "unavailable",
      offerHold: "manual_price",
      conditionLadder: undefined,
    };
  }

  return merged;
}
