import assert from "node:assert/strict";
import { buildScryfallQueries, scryfallMarketForRequestedFinish } from "../src/lib/processing/catalog-pricing";
import { exactScryfallCollectorNumber, normalizeScryfallCollectorNumber } from "../src/lib/processing/scryfall-client";
import { nearestJustTcgVariantV1, type JustTcgCardV1 } from "../src/lib/pricing/justtcg-client";
import { cardLinkKeyV1 } from "../src/lib/inventory/card-link-key";
import { collectorNumbersAgree } from "../src/lib/inventory/resolve-display-image";
import { catalogCardFromScryfall } from "../src/lib/deck-builder/scryfall-catalog";

assert.equal(exactScryfallCollectorNumber(" 408z "), "408z");
assert.equal(normalizeScryfallCollectorNumber("408z"), "408");
assert.equal(collectorNumbersAgree("408", "408z"), false);
assert.equal(collectorNumbersAgree("0188", "188"), true);

const queries = buildScryfallQueries({ cardName: "Sol Ring", setCode: "ltc", cardNumber: "408z" });
assert.ok(queries.some((query) => query.includes("cn:408z")));
assert.ok(!queries.some((query) => query.includes("cn:408") && !query.includes("cn:408z")));

const bolt = { usd: "1.31", usd_foil: "2.26" };
assert.equal(scryfallMarketForRequestedFinish(bolt, { variant: "foil" }).marketPrice, 2.26);
assert.equal(scryfallMarketForRequestedFinish(bolt, { variant: "foil" }).estimated, false);
assert.equal(scryfallMarketForRequestedFinish(bolt, { variant: "nonfoil" }).marketPrice, 1.31);
assert.equal(scryfallMarketForRequestedFinish(bolt, {}).source, "scryfall_finish_unresolved");
assert.equal(scryfallMarketForRequestedFinish({ usd: "1.31" }, { variant: "foil" }).source, "scryfall_exact_finish_unavailable");
assert.equal(scryfallMarketForRequestedFinish({ usd_etched: "4.07" }, { variant: "etched" }).marketPrice, 4.07);

const priced = (id: string, printing: string, price: number) => ({
  id,
  condition: "Near Mint",
  printing,
  language: "English",
  price,
});
const shared: JustTcgCardV1 = {
  id: "card",
  name: "Sol Ring",
  game: "magic",
  variants: [priced("foil", "Foil", 4.53), priced("surge", "Surge Foil", 12.24)],
};
assert.equal(nearestJustTcgVariantV1(shared, "Near Mint Foil")?.printing, "Foil");
assert.equal(nearestJustTcgVariantV1(shared, "Near Mint Surge Foil")?.printing, "Surge Foil");
assert.equal(
  nearestJustTcgVariantV1({ ...shared, variants: [priced("surge", "Surge Foil", 12.24)] }, "Near Mint Foil"),
  null,
);

assert.equal(cardLinkKeyV1("161480", "Near Mint Foil"), "161480-nm-f");
assert.equal(cardLinkKeyV1("519155", "Near Mint Surge Foil"), "519155-nm-surge");
assert.equal(cardLinkKeyV1("227001", "Near Mint Etched Foil"), "227001-nm-etched");

const catalog = catalogCardFromScryfall({
  id: "surge",
  name: "Sol Ring",
  set: "who",
  collector_number: "836",
  cmc: 1,
  type_line: "Artifact",
  color_identity: [],
  finishes: ["foil"],
  promo_types: ["surgefoil", "universesbeyond"],
  frame_effects: ["inverted"],
  tcgplayer_id: 519155,
});
assert.deepEqual(catalog?.finishes, ["foil"]);
assert.deepEqual(catalog?.promoTypes, ["surgefoil", "universesbeyond"]);
assert.deepEqual(catalog?.frameEffects, ["inverted"]);
assert.equal(catalog?.tcgplayerId, "519155");

console.log("variant identity ok");
