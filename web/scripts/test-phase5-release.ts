import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_STORE_SETTINGS } from "../src/lib/constants";
import { cardLinkKeyV1 } from "../src/lib/inventory/card-link-key";
import {
  variantInventoryRefsEnabled,
  variantStaffSelectionEnabled,
} from "../src/lib/collectible-variant/flags";
import { decideNewInventoryMatch } from "../src/lib/collectible-variant/match-new-stock";
import { manualBuyOfferTotals } from "../src/lib/inventory/manual-add";
import { offerRatesFromSettings, offerStandingForOrder, planOfferAfterVariantChange, staleOfferCardPatch } from "../src/lib/collectible-variant/offer-correction";
import { classifyCatalogReplay } from "../src/lib/collectible-variant/replay";
import { resolveMagicPrinting, variantFingerprint } from "../src/lib/collectible-variant/resolve";
import { previewShopifyInventoryPayload } from "../src/lib/collectible-variant/shopify-preview";
import type { InventoryItem } from "../src/lib/types";

type FixtureCard = {
  name: string;
  set: string;
  collector_number: string;
  id: string;
  finishes: string[];
  promo_types?: string[];
  tcgplayer_id?: number | null;
  prices?: { usd?: string | null; usd_foil?: string | null };
};

const samples = (
  JSON.parse(readFileSync(path.join("scripts", "fixtures", "ff-commander-variants.json"), "utf8")) as { samples: FixtureCard[] }
).samples;

function card(name: string, number: string): FixtureCard {
  const found = samples.find((row) => row.name === name && row.collector_number === number);
  if (!found) throw new Error(`Missing fixture ${name} ${number}`);
  return found;
}

function printing(row: FixtureCard, physical?: { finish?: "nonfoil" | "foil"; treatment?: string }) {
  return resolveMagicPrinting({
    name: row.name,
    setCode: row.set,
    collectorNumber: row.collector_number,
    scryfallId: row.id,
    finishes: row.finishes,
    promoTypes: row.promo_types,
    prices: row.prices,
    tcgplayerId: row.tcgplayer_id,
  }, physical);
}

const started = Date.now();
const rates = offerRatesFromSettings(DEFAULT_STORE_SETTINGS);
assert.equal(rates.cashRate, 0.5);
assert.equal(rates.creditRate, 0.7);
assert.equal(DEFAULT_STORE_SETTINGS.defaultCashPercent, 0.5);
assert.equal(DEFAULT_STORE_SETTINGS.defaultTradePercent, 0.7);

const aerith = card("Aerith, Last Ancient", "76");
const unresolved = printing(aerith);
assert.equal(unresolved.selected, undefined);
assert.equal(unresolved.candidates.length >= 2, true);
const nonfoil = printing(aerith, { finish: "nonfoil" });
const surge = printing(aerith, { finish: "foil", treatment: "surge" });
assert.equal(nonfoil.selected?.market.kind, "exact");
assert.notEqual(surge.selected?.market.kind, "exact");
assert.equal(surge.selected?.market.amount, undefined);
assert.notEqual(nonfoil.selected?.fingerprint, surge.selected?.fingerprint);
const nonfoilKey = cardLinkKeyV1(String(aerith.tcgplayer_id), "Near Mint");
const surgeKey = cardLinkKeyV1(String(aerith.tcgplayer_id), "Near Mint Surge Foil");
assert.notEqual(nonfoilKey, surgeKey);

const chocobo = samples.find((row) => row.collector_number === "471");
assert.ok(chocobo);
const chocoboFoil = printing(chocobo, { finish: "foil" });
assert.equal(chocoboFoil.selected?.market.kind === "exact" || chocoboFoil.candidates.length === 1, true);

const fin = samples.find((row) => row.name === "Aerith Gainsborough" && row.collector_number === "519");
assert.ok(fin);
const dedicated = printing(fin, { finish: "foil" });
assert.equal(dedicated.candidates.length, 1);

assert.equal(
  variantFingerprint({ game: "mtg", setCode: "ltc", collectorNumber: "408", printingId: "a", baseFinish: "nonfoil", treatments: [] }) ===
    variantFingerprint({ game: "mtg", setCode: "ltc", collectorNumber: "408z", printingId: "a", baseFinish: "nonfoil", treatments: [] }),
  false,
);
assert.equal(
  variantFingerprint({ game: "mtg", setCode: "x", collectorNumber: "0188", printingId: "a", baseFinish: "nonfoil", treatments: [] }).includes("0188"),
  true,
);

const future = resolveMagicPrinting({
  name: "Future",
  setCode: "tst",
  collectorNumber: "1",
  scryfallId: "future",
  finishes: ["nonfoil", "foil"],
  promoTypes: ["moonfoil"],
  prices: { usd: "1.00", usd_foil: "2.00" },
  tcgplayerId: "999001",
});
assert.equal(future.warnings.some((row) => row.includes("moonfoil")), true);
assert.equal(future.selected, undefined);

for (const key of ["92948-lp-it", "630955-nm-ja"]) {
  const findings = classifyCatalogReplay({
    cardLinkKey: key,
    cardNumber: "1",
    text: "Imported",
    duplicate: false,
    differentProductOnKey: false,
    catalog: {
      name: "Imported",
      setCode: "tst",
      collectorNumber: "1",
      scryfallId: "lang",
      finishes: ["nonfoil", "foil"],
      tcgplayerId: key.split("-")[0],
    },
  });
  assert.equal(findings.includes("ambiguous_physical_finish"), false, key);
}

const store = "the-game-lodge";
const legacy = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: nonfoilKey,
  canonicalVariantId: "new-nonfoil",
  condition: "NM",
  providerProductId: "631118",
  setCode: "fic",
  collectorNumber: "76",
  displayName: "Aerith, Last Ancient Near Mint",
  finish: "nonfoil",
  treatment: "none",
  rows: [{ id: "legacy-1", storeId: store, cardLinkKey: nonfoilKey, condition: "NM", status: "on_hand", providerProductId: "631118", setCode: "fic", collectorNumber: "76", displayName: "Aerith, Last Ancient", finish: "nonfoil", treatment: "none" }],
});
assert.equal(legacy.action, "increase");
const importedNearMint = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: "171438-nm",
  condition: "NM",
  providerProductId: "171438",
  setCode: "Secrets of Strixhaven",
  collectorNumber: "15",
  displayName: "Erode Near Mint",
  finish: "nonfoil",
  treatment: "none",
  rows: [{
    id: "imported-nm",
    storeId: store,
    cardLinkKey: "171438-nm",
    condition: "Near Mint",
    status: "on_hand",
    providerProductId: "171438",
    setCode: "Secrets of Strixhaven",
    collectorNumber: "15",
    displayName: "Erode Near Mint",
    finish: "nonfoil",
    treatment: "none",
  }],
});
assert.equal(importedNearMint.action, "increase", "a hand-added NM joins the imported Near Mint row");
const promoNumber = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: "645509-nm",
  condition: "NM",
  providerProductId: "645509",
  setCode: "Edge of Eternities Promos",
  collectorNumber: "210p",
  displayName: "Terrasymbiosis Near Mint",
  finish: "nonfoil",
  treatment: "none",
  rows: [{
    id: "promo-210",
    storeId: store,
    cardLinkKey: "645509-nm",
    condition: "Near Mint",
    status: "listed",
    providerProductId: "645509",
    setCode: "Promo Pack: Edge of Eternities",
    collectorNumber: "210",
    displayName: "Terrasymbiosis Near Mint",
    finish: "nonfoil",
    treatment: "none",
  }],
});
assert.equal(promoNumber.action, "increase", "Scryfall 210p joins the TCGplayer 210 row for the same product");
const stampedPromo = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: "645509-nm",
  providerProductId: "645509",
  collectorNumber: "210s",
  displayName: "Terrasymbiosis Near Mint",
  finish: "nonfoil",
  treatment: "none",
  rows: [{
    id: "promo-210",
    storeId: store,
    cardLinkKey: "645509-nm",
    providerProductId: "645509",
    collectorNumber: "210",
    displayName: "Terrasymbiosis Near Mint",
    finish: "nonfoil",
    treatment: "none",
  }],
});
assert.equal(stampedPromo.action, "staff", "a stamped 210s does not join the 210 row");
const soldCopy = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: "553174-nm",
  condition: "NM",
  providerProductId: "553174",
  setCode: "Modern Horizons 3 Commander",
  collectorNumber: "33",
  displayName: "Eldritch Immunity Near Mint",
  finish: "nonfoil",
  treatment: "none",
  rows: [{
    id: "sold-immunity",
    storeId: store,
    cardLinkKey: "553174-nm",
    condition: "NM",
    status: "sold",
    providerProductId: "553174",
    setCode: "Modern Horizons 3 Commander",
    collectorNumber: "33",
    displayName: "Eldritch Immunity Near Mint",
    finish: "nonfoil",
    treatment: "none",
  }],
});
assert.equal(soldCopy.action, "increase", "a sold row still owns the barcode, so another copy restocks it");
if (soldCopy.action === "increase") assert.equal(soldCopy.inventoryId, "sold-immunity");
const emptyCopy = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: "553174-nm",
  condition: "NM",
  providerProductId: "553174",
  setCode: "Modern Horizons 3 Commander",
  collectorNumber: "33",
  displayName: "Eldritch Immunity Near Mint",
  finish: "nonfoil",
  treatment: "none",
  rows: [{
    id: "empty-immunity",
    storeId: store,
    cardLinkKey: "553174-nm",
    condition: "NM",
    status: "on_hand",
    quantity: 0,
    providerProductId: "553174",
    setCode: "Modern Horizons 3 Commander",
    collectorNumber: "33",
    displayName: "Eldritch Immunity Near Mint",
    finish: "nonfoil",
    treatment: "none",
  }, {
    id: "empty-immunity-2",
    storeId: store,
    cardLinkKey: "553174-nm",
    condition: "NM",
    status: "on_hand",
    quantity: 0,
    providerProductId: "553174",
    setCode: "Modern Horizons 3 Commander",
    collectorNumber: "33",
    displayName: "Eldritch Immunity Near Mint",
    finish: "nonfoil",
    treatment: "none",
  }],
});
assert.equal(emptyCopy.action, "create", "empty unsold rows do not swallow a new copy");
const differentWear = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: "171438-nm",
  condition: "LP",
  providerProductId: "171438",
  collectorNumber: "15",
  displayName: "Erode Lightly Played",
  finish: "nonfoil",
  treatment: "none",
  rows: [{
    id: "imported-nm",
    storeId: store,
    cardLinkKey: "171438-nm",
    condition: "Near Mint",
    status: "on_hand",
    providerProductId: "171438",
    collectorNumber: "15",
    displayName: "Erode Near Mint",
    finish: "nonfoil",
    treatment: "none",
  }],
});
assert.equal(differentWear.action, "staff", "played wear does not join a Near Mint row");
const traditionalFoil = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: "631118-nm-f",
  providerProductId: "631118",
  collectorNumber: "76",
  displayName: "Aerith, Last Ancient Near Mint Foil",
  finish: "foil",
  treatment: "none",
  rows: [{ id: "foil-row", storeId: store, cardLinkKey: "631118-nm-f", providerProductId: "631118", collectorNumber: "76", displayName: "Aerith Near Mint Foil", finish: "foil", treatment: "none" }],
});
assert.equal(traditionalFoil.action, "increase");
const legacySurge = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: "286424-nm-f",
  providerProductId: "286424",
  displayName: "Cryptothrall Surge Foil",
  finish: "foil",
  treatment: "surge",
  rows: [{ id: "surge-f", storeId: store, cardLinkKey: "286424-nm-f", providerProductId: "286424", displayName: "Cryptothrall (Surge Foil)", finish: "foil", treatment: "surge" }],
});
assert.equal(legacySurge.action, "increase");
const thinEvidence = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: "631118-nm-f",
  providerProductId: "631118",
  displayName: "Aerith",
  finish: "foil",
  treatment: "surge",
  rows: [{ id: "bare-f", storeId: store, cardLinkKey: "631118-nm-f", providerProductId: "631118", displayName: "Aerith" }],
});
assert.equal(thinEvidence.action, "staff");
const unconfirmedLanguage = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: nonfoilKey,
  providerProductId: "631118",
  collectorNumber: "76",
  displayName: "Aerith Near Mint",
  finish: "nonfoil",
  treatment: "none",
  language: "ja",
  languageConfirmed: false,
  rows: [{ id: "legacy-1", storeId: store, cardLinkKey: nonfoilKey, providerProductId: "631118", collectorNumber: "76", displayName: "Aerith", finish: "nonfoil", treatment: "none" }],
});
assert.equal(unconfirmedLanguage.action, "increase");
const distinct = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: nonfoilKey,
  canonicalVariantId: "surge-id",
  rows: [{ id: "held", storeId: store, cardLinkKey: nonfoilKey, canonicalVariantId: "nonfoil-id" }],
});
assert.equal(distinct.action, "staff");
const sharedProvider = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: surgeKey,
  canonicalVariantId: "surge-id",
  rows: [{ id: "ordinary", storeId: store, cardLinkKey: nonfoilKey, canonicalVariantId: "nonfoil-id" }],
});
assert.equal(sharedProvider.action, "create");
const ambiguous = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: "552274-nm",
  canonicalVariantId: "incoming",
  rows: [
    { id: "a", storeId: store, cardLinkKey: "552274-nm" },
    { id: "b", storeId: store, cardLinkKey: "552274-nm" },
  ],
});
assert.equal(ambiguous.action, "staff");
if (ambiguous.action === "staff") assert.deepEqual(ambiguous.candidateIds, ["a", "b"]);
const otherStore = decideNewInventoryMatch({
  storeId: store,
  cardLinkKey: nonfoilKey,
  rows: [{ id: "elsewhere", storeId: "other", cardLinkKey: nonfoilKey }],
});
assert.equal(otherStore.action, "create");

const corrected = planOfferAfterVariantChange({
  previousFingerprint: nonfoil.selected?.fingerprint,
  nextFingerprint: surge.selected?.fingerprint,
  resolution: surge,
  standing: "proposed",
  cashRate: rates.cashRate,
  creditRate: rates.creditRate,
});
assert.equal(corrected.action, "manual_required");
assert.equal(corrected.proposedCash, undefined);
assert.equal(corrected.automaticOfferEligible, false);
const priced = planOfferAfterVariantChange({
  previousFingerprint: surge.selected?.fingerprint,
  nextFingerprint: nonfoil.selected?.fingerprint,
  resolution: nonfoil,
  standing: "proposed",
  cashRate: rates.cashRate,
  creditRate: rates.creditRate,
});
assert.equal(priced.action, "recalculate");
assert.equal(priced.requiresConfirmation, true);
assert.equal(priced.proposedCash, Math.round((nonfoil.selected?.market.amount ?? 0) * rates.cashRate * 100) / 100);
const completed = planOfferAfterVariantChange({
  previousFingerprint: nonfoil.selected?.fingerprint,
  nextFingerprint: surge.selected?.fingerprint,
  resolution: surge,
  standing: "completed",
  cashRate: rates.cashRate,
  creditRate: rates.creditRate,
});
assert.equal(completed.appliedToCompletedTransaction, false);
const wiped = staleOfferCardPatch({ plan: corrected });
assert.equal(wiped?.marketPrice, 0);
assert.equal(wiped?.cashOffer, 0);
assert.equal(wiped?.status, "manual_review");
assert.equal(wiped?.offerValuation, "unavailable");
assert.equal(wiped?.staffDecision, "no");
assert.equal(wiped?.offerHold, "manual_price");
const keptMoney = staleOfferCardPatch({ plan: completed });
assert.equal(keptMoney, null);
const manual = staleOfferCardPatch({ plan: corrected, manualMarket: 4.5 });
assert.equal(manual, null);
assert.equal(offerStandingForOrder("paid"), "accepted");
assert.equal(offerStandingForOrder("submitted"), "proposed");
const repriced = staleOfferCardPatch({ plan: priced, marketAmount: nonfoil.selected?.market.amount });
assert.equal(repriced?.offerHold, "confirm_price");
assert.equal(repriced?.staffDecision, "no");
assert.equal(repriced?.cashOffer, priced.proposedCash);
assert.equal(repriced?.tradeOffer, Math.round((nonfoil.selected?.market.amount ?? 0) * rates.creditRate * 100) / 100);

function item(partial: Partial<InventoryItem> & Pick<InventoryItem, "id" | "displayName" | "cardLinkKey">): InventoryItem {
  return {
    storeId: store,
    category: "magic",
    quantity: 1,
    quantityOnHand: 1,
    listPrice: 1,
    status: "on_hand",
    source: "manual",
    acquiredAt: "2026-12-07T00:00:00.000Z",
    ...partial,
  } as InventoryItem;
}

const ordinaryPayload = previewShopifyInventoryPayload({
  item: item({ id: "new-ordinary", displayName: "Counterspell", cardLinkKey: "111-nm", cardNumber: "81", setName: "Commander Masters", listPrice: 1.25, quantityOnHand: 2 }),
  settings: { storeSlug: store },
  integration: { priceStrategy: "manual" },
});
assert.equal(ordinaryPayload.createsProduct, true);
assert.equal(ordinaryPayload.quantity, 2);
assert.equal(ordinaryPayload.price, 1.25);
assert.match(ordinaryPayload.title, /Counterspell/);
assert.match(ordinaryPayload.barcode ?? "", /111-nm/);

const surgePayload = previewShopifyInventoryPayload({
  item: item({
    id: "new-surge",
    displayName: "Aerith, Last Ancient (Surge Foil)",
    cardLinkKey: surgeKey,
    cardNumber: "76",
    setName: "Final Fantasy Commander",
    listPrice: 4.5,
  }),
  settings: { storeSlug: store },
  integration: { priceStrategy: "manual" },
});
assert.match(surgePayload.title, /Surge Foil/);
assert.match(surgePayload.barcode ?? "", new RegExp(surgeKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
assert.equal(surgePayload.price, 4.5);

const existingPayload = previewShopifyInventoryPayload({
  item: item({
    id: "legacy",
    displayName: "Flare of Malice",
    cardLinkKey: "552274-nm",
    listPrice: 5.55,
    shopifyListing: { sku: "552274-nm", productId: "gid://shopify/Product/1", variantId: "gid://shopify/ProductVariant/2", inventoryItemId: "gid://shopify/InventoryItem/3", exportPrice: 5.55, exportedAt: "2026-01-01T00:00:00.000Z" },
  }),
  settings: { storeSlug: store },
  integration: { priceStrategy: "manual" },
});
assert.equal(existingPayload.createsProduct, false);
assert.equal(existingPayload.existingProductId, "gid://shopify/Product/1");
assert.equal(existingPayload.existingVariantId, "gid://shopify/ProductVariant/2");
const retry = previewShopifyInventoryPayload({
  item: item({
    id: "legacy",
    displayName: "Flare of Malice",
    cardLinkKey: "552274-nm",
    listPrice: 5.55,
    shopifyListing: existingPayload.existingProductId
      ? { sku: "552274-nm", productId: existingPayload.existingProductId, variantId: existingPayload.existingVariantId ?? "", inventoryItemId: "gid://shopify/InventoryItem/3", exportPrice: 5.55, exportedAt: "2026-01-01T00:00:00.000Z" }
      : undefined,
  }),
  settings: { storeSlug: store },
  integration: { priceStrategy: "manual" },
});
assert.equal(retry.createsProduct, false);

const preview = readFileSync(path.join("scripts", "fixtures", "variant-selector-preview.html"), "utf8");
assert.match(preview, /Aerith, Last Ancient/);
assert.match(preview, /Surge Foil/);
assert.match(preview, /exact price unavailable/i);
assert.match(preview, /Counterspell/);
assert.match(preview, /78\.33/);
assert.match(preview, /631118-nm-surge/);
assert.match(preview, /552274-nm/);

assert.equal(variantInventoryRefsEnabled(), false);
const staffSelection = process.env.COLLECTIBLE_VARIANT_STAFF_SELECTION;
delete process.env.COLLECTIBLE_VARIANT_STAFF_SELECTION;
assert.equal(variantStaffSelectionEnabled(), true);
process.env.COLLECTIBLE_VARIANT_STAFF_SELECTION = "false";
assert.equal(variantStaffSelectionEnabled(), false);
if (staffSelection === undefined) delete process.env.COLLECTIBLE_VARIANT_STAFF_SELECTION;
else process.env.COLLECTIBLE_VARIANT_STAFF_SELECTION = staffSelection;
const counter = manualBuyOfferTotals([{ market: 10, quantity: 1 }], rates);
assert.equal(counter.cash, 5);
assert.equal(counter.credit, 7);

const elapsedMs = Date.now() - started;
console.log(JSON.stringify({
  ok: true,
  elapsedMs,
  nonfoilKey,
  surgeKey,
  cashRate: rates.cashRate,
  creditRate: rates.creditRate,
  shopifyNetworkCalls: 0,
  firestoreWrites: 0,
}, null, 2));
