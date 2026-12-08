/**
 * Staff finish confirmation must survive background processing.
 * Immediate confirmation, a late processing save, a second confirmation,
 * and concurrent writes. Also checks the 00862 purchase rule still
 * refuses an unavailable hold.
 *
 * Uses the Firestore emulator. Refuses any other database.
 */
import assert from "node:assert/strict";
import type { ScannedCard } from "../src/lib/types";

const emulator = "127.0.0.1:8086";
if (process.env.FIRESTORE_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST !== emulator) {
  throw new Error("Refusing to run against a non-local Firestore host.");
}
process.env.FIRESTORE_EMULATOR_HOST = emulator;

async function main(): Promise<void> {
const { preserveStaffVariantConfirmation } = await import("../src/lib/processing/preserve-staff-variant");
const { isCardIncludedInClerkOffer } = await import("../src/lib/processing/card-buy-decision");

const surge = "fp-surge";
const etched = "fp-etched";
const plain = "fp-nonfoil";

function card(patch: Partial<ScannedCard> = {}): ScannedCard {
  return {
    id: "race-card",
    orderId: "race-order",
    customerId: "race-customer",
    storeId: "phase5-gate",
    frontImageUrl: "https://example.test/front.jpg",
    backImageUrl: "",
    status: "processing",
    createdAt: "2026-12-07T00:00:00.000Z",
    marketPrice: 0.3,
    cashOffer: 0.15,
    tradeOffer: 0.21,
    ...patch,
  };
}

function processedGuess(patch: Partial<ScannedCard> = {}): ScannedCard {
  return card({
    status: "approved",
    staffDecision: "yes",
    marketPrice: 0.3,
    cashOffer: 0.15,
    tradeOffer: 0.21,
    offerValuation: "exact",
    pricingJson: { source: "processing" },
    ...patch,
  });
}

const immediate = preserveStaffVariantConfirmation(processedGuess(), card({
  variantFingerprint: surge,
  variantTreatment: "Surge Foil",
  variantConfirmedAt: "2026-12-07T00:00:01.000Z",
}));
assert.equal(immediate.variantFingerprint, surge);
assert.equal(immediate.variantTreatment, "Surge Foil");
assert.equal(immediate.offerHold, "manual_price");
assert.equal(immediate.staffDecision, "no");
assert.equal(immediate.cashOffer, 0);
assert.equal(isCardIncludedInClerkOffer(immediate), false);

const delayed = preserveStaffVariantConfirmation(processedGuess(), card({
  variantFingerprint: surge,
  variantTreatment: "Surge Foil",
  variantConfirmedAt: "2026-12-07T00:00:05.000Z",
  pricingJson: { source: "staff" },
}));
assert.equal(delayed.variantFingerprint, surge);
assert.equal(delayed.pricingJson && (delayed.pricingJson as { source?: string }).source, "processing");
assert.equal(delayed.offerHold, "manual_price");

const repeated = preserveStaffVariantConfirmation(processedGuess(), card({
  variantFingerprint: etched,
  variantTreatment: "Etched Foil",
  variantConfirmedAt: "2026-12-07T00:00:09.000Z",
}));
assert.equal(repeated.variantFingerprint, etched);
assert.equal(repeated.variantTreatment, "Etched Foil");
assert.notEqual(repeated.variantFingerprint, surge);

const plainKept = preserveStaffVariantConfirmation(processedGuess(), card({
  variantFingerprint: plain,
  variantConfirmedAt: "2026-12-07T00:00:02.000Z",
}));
assert.equal(plainKept.variantFingerprint, plain);
assert.equal(plainKept.cashOffer, 0.15);
assert.equal(plainKept.offerHold, undefined);

const manualZero = card({
  variantFingerprint: surge,
  variantTreatment: "Surge Foil",
  variantConfirmedAt: "2026-12-07T00:00:03.000Z",
  offerValuation: "manual",
  staffDecision: "yes",
  status: "approved",
  marketPrice: 0,
  cashOffer: 0,
  tradeOffer: 0,
  manualValuation: { amount: 0, source: "staff", reason: "bulk", operator: "clerk", at: "2026-12-07T00:00:03.000Z" },
});
const keptZero = preserveStaffVariantConfirmation(processedGuess(), manualZero);
assert.equal(keptZero.cashOffer, 0);
assert.equal(keptZero.offerValuation, "manual");
assert.equal(keptZero.staffDecision, "yes");
assert.equal(isCardIncludedInClerkOffer(keptZero), true);

const paid = card({
  status: "approved",
  staffDecision: "yes",
  offerValuation: "exact",
  marketPrice: 10,
  cashOffer: 5,
  tradeOffer: 7,
});
assert.equal(isCardIncludedInClerkOffer(paid), true);

const { dataStore } = await import("../src/lib/storage/data-store");

async function seed(id: string): Promise<void> {
  await dataStore.saveCard(card({ id, orderId: `order-${id}` }));
}

await seed("immediate");
await dataStore.confirmCardVariant("immediate", { fingerprint: surge, treatment: "Surge Foil" });
const immediateSaved = await dataStore.saveProcessedCard(processedGuess({ id: "immediate", orderId: "order-immediate" }));
assert.equal(immediateSaved.variantFingerprint, surge);
assert.equal(immediateSaved.offerHold, "manual_price");
assert.equal(immediateSaved.staffDecision, "no");

await seed("delayed");
await dataStore.saveProcessedCard(processedGuess({ id: "delayed", orderId: "order-delayed" }));
await new Promise((resolve) => setTimeout(resolve, 30));
await dataStore.confirmCardVariant("delayed", { fingerprint: surge, treatment: "Surge Foil" });
const delayedSaved = await dataStore.saveProcessedCard(processedGuess({ id: "delayed", orderId: "order-delayed" }));
assert.equal(delayedSaved.variantFingerprint, surge);
assert.equal(delayedSaved.variantTreatment, "Surge Foil");

await seed("repeated");
await dataStore.confirmCardVariant("repeated", { fingerprint: surge, treatment: "Surge Foil" });
await new Promise((resolve) => setTimeout(resolve, 20));
await dataStore.confirmCardVariant("repeated", { fingerprint: etched, treatment: "Etched Foil" });
const repeatedSaved = await dataStore.saveProcessedCard(processedGuess({ id: "repeated", orderId: "order-repeated" }));
assert.equal(repeatedSaved.variantFingerprint, etched);
assert.equal(repeatedSaved.variantTreatment, "Etched Foil");

await seed("concurrent");
await Promise.all([
  dataStore.confirmCardVariant("concurrent", { fingerprint: surge, treatment: "Surge Foil" }),
  dataStore.confirmCardVariant("concurrent", { fingerprint: etched, treatment: "Etched Foil" }),
  dataStore.saveProcessedCard(processedGuess({ id: "concurrent", orderId: "order-concurrent" })),
  dataStore.confirmCardVariant("concurrent", { fingerprint: surge, treatment: "Surge Foil" }),
  dataStore.saveProcessedCard(processedGuess({ id: "concurrent", orderId: "order-concurrent" })),
]);
const concurrentSaved = await dataStore.getCard("concurrent");
assert.ok(concurrentSaved);
assert.ok(concurrentSaved.variantFingerprint === surge || concurrentSaved.variantFingerprint === etched);
assert.equal(concurrentSaved.variantConfirmedAt != null, true);

const orderBefore = await dataStore.getOrder("order-concurrent");
assert.equal(orderBefore, null);

console.log(JSON.stringify({
  ok: true,
  immediate: immediateSaved.variantFingerprint,
  delayed: delayedSaved.variantFingerprint,
  repeated: repeatedSaved.variantFingerprint,
  concurrent: concurrentSaved.variantFingerprint,
  unavailableIncluded: isCardIncludedInClerkOffer(immediateSaved),
  manualZeroIncluded: isCardIncludedInClerkOffer(keptZero),
  paidIncluded: isCardIncludedInClerkOffer(paid),
}, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
