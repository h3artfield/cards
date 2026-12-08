import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { cardLinkKeyV1, isCardLinkKeyV1 } from "../src/lib/inventory/card-link-key";
import { applyAdditiveMigration, planVariantMigration, rollbackAdditiveMigration, rollbackVariantMigration } from "../src/lib/collectible-variant/migration";
import { planOfferAfterVariantChange } from "../src/lib/collectible-variant/offer-correction";
import { classifyCatalogReplay } from "../src/lib/collectible-variant/replay";
import { assertRegistryCollection, VARIANT_REGISTRY_COLLECTIONS, variantRegistryWritesEnabled } from "../src/lib/collectible-variant/persistence";
import { COLLECTIONS } from "../src/lib/firebase/collections";
import { registerChoice } from "../src/lib/collectible-variant/replay";
import {
  auditBarcodeKey,
  compareWithCurrent,
  createVariantRegistry,
  inventoryMatchKey,
  canPersistResolvedVariant,
  resolveMagicPrinting,
  sha256Hex,
  staffCandidateView,
  type MagicPrintingInput,
} from "../src/lib/collectible-variant";

type FixtureCard = {
  name: string;
  set: string;
  collector_number: string;
  id: string;
  finishes: string[];
  promo_types?: string[];
  tcgplayer_id?: number | null;
  prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
};

const fixture = JSON.parse(readFileSync(path.join("scripts", "fixtures", "ff-commander-variants.json"), "utf8")) as {
  samples: FixtureCard[];
};
const just = JSON.parse(readFileSync(path.join("scripts", "fixtures", "ff-justtcg-printings.json"), "utf8")) as {
  summary: Array<{ tcgplayerId: string; printings: string[]; sample: Array<{ printing: string; price: number | null }> }>;
};

function marketRows(productId: number | null | undefined) {
  const row = just.summary.find((item) => item.tcgplayerId === String(productId ?? ""));
  return (row?.sample ?? []).map((sample) => ({ printing: sample.printing, price: sample.price, language: "English" }));
}

function input(card: FixtureCard): MagicPrintingInput {
  return {
    name: card.name,
    setCode: card.set,
    collectorNumber: card.collector_number,
    scryfallId: card.id,
    finishes: card.finishes,
    promoTypes: card.promo_types,
    tcgplayerId: card.tcgplayer_id,
    prices: card.prices,
    marketplacePrintings: marketRows(card.tcgplayer_id),
  };
}

const aerith = fixture.samples.find((card) => card.collector_number === "76")!;
const track = fixture.samples.find((card) => card.collector_number === "471")!;
const surge = fixture.samples.find((card) => card.collector_number === "519")!;

assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

const nonfoil = resolveMagicPrinting(input(aerith), { finish: "nonfoil" });
const surgeFoil = resolveMagicPrinting(input(aerith), { finish: "foil" });
const unresolved = resolveMagicPrinting(input(aerith));
assert.equal(nonfoil.selected?.baseFinish.value, "nonfoil");
assert.deepEqual(nonfoil.selected?.treatment.values, []);
assert.equal(nonfoil.selected?.market.kind, "exact");
assert.equal(nonfoil.selected?.automaticOfferEligible, true);
assert.equal(surgeFoil.selected?.treatment.values[0], "surge");
assert.notEqual(surgeFoil.selected?.market.kind, "exact");
assert.equal(surgeFoil.automaticOfferEligible, false);
assert.equal(surgeFoil.selected?.collectorNumber, "76");
assert.equal(nonfoil.selected?.providers.tcgplayerId, surgeFoil.selected?.providers.tcgplayerId);
assert.notEqual(nonfoil.selected?.id, surgeFoil.selected?.id);
assert.equal(unresolved.selected, undefined);
assert.equal(unresolved.candidates.length, 2);
assert.equal(unresolved.automaticOfferEligible, false);
assert.equal(canPersistResolvedVariant(unresolved), false);
assert.equal(canPersistResolvedVariant(nonfoil), true);
assert.equal(registerChoice([{ quantity: 0 }, { quantity: 2 }])?.quantity, 2);
const snapshot = [{ id: "row", cardLinkKey: "1-nm-f", quantity: 3, shopifyProductId: "shop", purchasePrice: 1 }];
const manifest = planVariantMigration(snapshot, "2026-12-07T00:00:00.000Z");
const restored = rollbackVariantMigration(manifest);
assert.equal(restored[0]?.quantity, 3);
assert.equal(restored[0]?.cardLinkKey, "1-nm-f");
assert.equal(manifest.applied, false);
assert.equal(unresolved.manualInventoryEligible, true);
assert.equal(unresolved.candidates.some((row) => row.treatment.values.includes("surge") && row.baseFinish.value === "nonfoil"), false);
assert.equal(unresolved.candidates.some((row) => row.baseFinish.value === "foil" && row.treatment.values.length === 0), false);
const shopAerith = resolveMagicPrinting(input(aerith), { finish: "nonfoil", staffConfirmed: true });
const customerAerith = resolveMagicPrinting(input(aerith), { finish: "nonfoil", staffConfirmed: true });
assert.equal(shopAerith.selected?.fingerprint, customerAerith.selected?.fingerprint);
assert.equal(shopAerith.selected?.market.amount, customerAerith.selected?.market.amount);
const staleSurge = planOfferAfterVariantChange({
  previousFingerprint: nonfoil.selected?.fingerprint,
  nextFingerprint: surgeFoil.selected?.fingerprint,
  resolution: surgeFoil,
  standing: "proposed",
  cashRate: 0.5,
  creditRate: 0.7,
});
assert.equal(staleSurge.action, "manual_required");
assert.equal(staleSurge.proposedCash, undefined);
assert.equal(staleSurge.automaticOfferEligible, false);
const kept = planOfferAfterVariantChange({
  previousFingerprint: nonfoil.selected?.fingerprint,
  nextFingerprint: surgeFoil.selected?.fingerprint,
  resolution: surgeFoil,
  standing: "completed",
  cashRate: 0.5,
  creditRate: 0.7,
});
assert.equal(kept.appliedToCompletedTransaction, false);
const specialtyClass = classifyCatalogReplay({
  cardLinkKey: "286424-nm-f",
  cardNumber: "1",
  text: "Cryptothrall (Surge Foil)",
  duplicate: false,
  differentProductOnKey: false,
  catalog: {
    name: "Cryptothrall",
    setCode: "40k",
    collectorNumber: "1",
    scryfallId: "example",
    lang: "en",
    finishes: ["foil"],
    promoTypes: ["surgefoil"],
    tcgplayerId: "286424",
  },
});
assert.equal(specialtyClass.includes("recoverable_specialty"), true);
assert.equal(specialtyClass.includes("false_split_if_relabeled"), true);
assert.equal(specialtyClass.includes("correctly_represented"), true);
for (const key of ["92948-lp-it", "15167-lp-it", "630955-nm-ja"]) {
  const languageClass = classifyCatalogReplay({
    cardLinkKey: key,
    cardNumber: "1",
    text: "Language suffix",
    duplicate: false,
    differentProductOnKey: false,
    catalog: {
      name: "Language suffix",
      setCode: "test",
      collectorNumber: "1",
      scryfallId: "example",
      finishes: ["nonfoil", "foil"],
      tcgplayerId: key.split("-")[0],
    },
  });
  assert.equal(languageClass.includes("ambiguous_physical_finish"), false, key);
}
const migrated = applyAdditiveMigration(
  [{ id: "row", cardLinkKey: "1-nm-f", quantity: 3, shopifyProductId: "shop", purchasePrice: 1, listPrice: 4 }],
  { row: "variant" },
  "2026-12-07T00:00:00.000Z",
);
assert.equal(migrated.copies[0]?.variantRef, "variant");
assert.equal(migrated.copies[0]?.quantity, 3);
assert.equal(rollbackAdditiveMigration(migrated)[0]?.variantRef, undefined);

const trackResolved = resolveMagicPrinting(input(track));
assert.equal(trackResolved.selected?.treatment.values[0], "chocobo_track");
assert.equal(trackResolved.selected?.market.kind, "exact");
assert.ok((trackResolved.selected?.market.amount ?? 0) > 100);

const dedicated = resolveMagicPrinting(input(surge));
assert.equal(dedicated.selected?.treatment.values[0], "surge");
assert.equal(dedicated.selected?.providers.marketplacePrinting, "Foil");
assert.equal(dedicated.selected?.market.kind, "exact");
assert.equal(dedicated.selected?.providers.confidence, "high");

const shop = resolveMagicPrinting(input(aerith), { finish: "nonfoil" });
const customer = resolveMagicPrinting(input(aerith), { finish: "nonfoil" });
assert.equal(shop.selected?.id, customer.selected?.id);

const serialized = resolveMagicPrinting({
  name: "Sol Ring",
  setCode: "ltc",
  collectorNumber: "408z",
  scryfallId: "ltc-408z",
  finishes: ["foil"],
  promoTypes: ["boosterfun", "serialized", "doublerainbow"],
  tcgplayerId: "488302",
  prices: { usd_foil: null },
});
const plain = resolveMagicPrinting({
  name: "Sol Ring",
  setCode: "ltc",
  collectorNumber: "408",
  scryfallId: "ltc-408",
  finishes: ["nonfoil"],
  tcgplayerId: "488290",
  prices: { usd: "2273.91" },
});
assert.equal(serialized.selected?.collectorNumber, "408z");
assert.equal(serialized.selected?.serialized, true);
assert.notEqual(serialized.selected?.id, plain.selected?.id);

const padded = resolveMagicPrinting({
  name: "Example",
  setCode: "abc",
  collectorNumber: "0188",
  scryfallId: "abc-0188",
  finishes: ["nonfoil"],
  prices: { usd: "1.00" },
});
assert.equal(padded.selected?.collectorNumber, "0188");
assert.ok(padded.selected?.fingerprint.includes("0188"));
assert.equal(padded.selected?.fingerprint.includes("|188|"), false);

const etched = resolveMagicPrinting({
  name: "Abomination of Llanowar",
  setCode: "cmr",
  collectorNumber: "585",
  scryfallId: "cmr-585",
  finishes: ["etched"],
  tcgplayerEtchedId: "227001",
  prices: { usd_etched: "4.07" },
});
const traditional = resolveMagicPrinting({
  name: "Abomination of Llanowar",
  setCode: "cmr",
  collectorNumber: "100",
  scryfallId: "cmr-100",
  finishes: ["nonfoil", "foil"],
  prices: { usd: "1.00", usd_foil: "2.00" },
}, { finish: "foil" });
assert.equal(etched.selected?.baseFinish.value, "etched");
assert.equal(traditional.selected?.treatment.values.length, 0);
assert.notEqual(etched.selected?.id, traditional.selected?.id);

const shared = auditBarcodeKey("631118-nm-f", unresolved.candidates);
assert.equal(shared.ambiguous, true);
assert.equal(cardLinkKeyV1("161480", "Near Mint Foil"), "161480-nm-f");
assert.equal(isCardLinkKeyV1("161480-nm-f"), true);
assert.notEqual(
  inventoryMatchKey({ storeId: "thegamelodge", variantId: nonfoil.selected!.id, condition: "NM" }),
  "161480-nm-f",
);
assert.notEqual(
  inventoryMatchKey({ storeId: "thegamelodge", variantId: nonfoil.selected!.id, condition: "NM" }),
  inventoryMatchKey({ storeId: "other", variantId: nonfoil.selected!.id, condition: "NM" }),
);

const future = resolveMagicPrinting({
  name: "Future",
  setCode: "fut",
  collectorNumber: "1",
  scryfallId: "fut-1",
  finishes: ["foil"],
  promoTypes: ["sparklefoil"],
  prices: { usd_foil: "3.00" },
});
assert.deepEqual(future.selected?.treatment.values, []);
assert.deepEqual(future.selected?.unknownTerms, ["sparklefoil"]);

async function main() {
const registry = createVariantRegistry();
const [first, second] = await Promise.all([
  registry.claim(nonfoil.selected!),
  registry.claim(nonfoil.selected!),
]);
assert.equal(first.id, second.id);
assert.equal(registry.size(), 1);
const corrected = registry.correct(first.id, `${first.fingerprint}|note`, {
  operator: "heartfield",
  reason: "provider metadata correction",
  at: "2026-12-07T00:00:00.000Z",
});
assert.equal(corrected.id, first.id);
assert.equal(registry.findByFingerprint(first.fingerprint)?.id, first.id);
const valued = registry.valuate(first.id, {
  amount: 1.25,
  source: "staff case",
  reason: "No surge price was listed",
  operator: "heartfield",
  at: "2026-12-07T00:00:00.000Z",
});
assert.equal(valued.id, first.id);
assert.equal(valued.market.kind, "manual");
assert.equal(valued.automaticOfferEligible, false);
assert.equal(valued.market.manual?.operator, "heartfield");

await registry.claim(surgeFoil.selected!);
const moved = registry.reassign({
  fromId: surgeFoil.selected!.id,
  toId: nonfoil.selected!.id,
  operator: "heartfield",
  reason: "Physical card is the nonfoil copy",
  at: "2026-12-07T00:00:00.000Z",
});
assert.equal(moved.fromId, surgeFoil.selected!.id);
assert.equal(registry.get(surgeFoil.selected!.id)?.id, surgeFoil.selected!.id);

const view = staffCandidateView(surgeFoil.selected!);
assert.equal(view.treatment, "Surge Foil");
assert.equal(view.price, undefined);
assert.match(view.warning ?? "", /unavailable/i);

const shadow = compareWithCurrent(
  { collectorNumber: "76", finish: "foil", price: 0.3, cardLinkKey: "631118-nm-f", tcgplayerId: "631118" },
  surgeFoil,
);
assert.equal(shadow.priceAgrees, false);
assert.equal(shadow.automaticOfferEligible, false);
assert.equal(shadow.falseMergeRisk, true);

assert.deepEqual(
  [...VARIANT_REGISTRY_COLLECTIONS],
  [COLLECTIONS.collectibleVariantRegistry, COLLECTIONS.collectibleVariantAliases, COLLECTIONS.collectibleVariantAssignments],
);
for (const live of ["inventory", "orders", "cards", "shopifyExportJobs", "transactions"]) {
  assert.throws(() => assertRegistryCollection(live), /refused/);
}
assert.equal(assertRegistryCollection("collectibleVariantRegistry"), "collectibleVariantRegistry");
const persistenceSource = readFileSync(path.join("src", "lib", "collectible-variant", "persistence.ts"), "utf8");
for (const forbidden of ["COLLECTIONS.inventory", "COLLECTIONS.orders", "COLLECTIONS.cards", "dataStore", "shopify"]) {
  assert.equal(persistenceSource.includes(forbidden), false, forbidden);
}
const routeSource = readFileSync(path.join("src", "app", "api", "admin", "variants", "route.ts"), "utf8");
assert.match(routeSource, /variantTreatment/);
assert.equal(routeSource.includes("saveInventoryItem"), false);
assert.equal(routeSource.includes("shopify"), false);
const previousWrites = process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES;
delete process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES;
assert.equal(variantRegistryWritesEnabled(), false);
process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES = "false";
assert.equal(variantRegistryWritesEnabled(), false);
process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES = "true";
assert.equal(variantRegistryWritesEnabled(), true);
if (previousWrites === undefined) delete process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES;
else process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES = previousWrites;

console.log("collectible variant ok");
}

void main();
