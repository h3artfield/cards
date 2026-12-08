import assert from "node:assert/strict";
import type { JustTcgCardV1, JustTcgVariantV1 } from "../pricing/justtcg-client";
import {
  cappedSellMarket,
  sellConditionText,
  sellOfferSummary,
  steadiedMarket,
  totalSellOffer,
} from "./sell-offer";

assert.equal(sellConditionText({ finish: "foil", conditionEstimate: "LP" }), "Lightly Played Foil");
assert.equal(sellConditionText({}), "Near Mint");

const quote = totalSellOffer([
  { market: 10, quantity: 2 },
  { market: 1.25, quantity: 1 },
  { market: null, quantity: 4 },
]);
assert.equal(quote.cash, 10.63);
assert.equal(quote.credit, 14.88);
assert.equal(quote.pricedCount, 2);
assert.equal(quote.unpricedCount, 1);
assert.match(quote.notice, /store's grading/);

const summary = sellOfferSummary(quote);
assert.match(summary, /\$10\.63 cash/);
assert.match(summary, /\$14\.88 store credit/);
assert.match(summary, /1 card had no market price/);
assert.match(summary, /store's grading/);

function variant(condition: string, printing: string, price: number): JustTcgVariantV1 {
  return { id: `${condition}-${printing}`, condition, printing, language: "English", price };
}

const bolt: JustTcgCardV1 = {
  id: "bolt",
  name: "Lightning Bolt",
  game: "Magic: The Gathering",
  variants: [
    variant("Near Mint", "Foil", 5.08),
    variant("Lightly Played", "Foil", 4),
    variant("Damaged", "Foil", 7.34),
    variant("Near Mint", "Normal", 1),
  ],
};

assert.equal(cappedSellMarket(bolt, "NM", "foil"), 5.08);
assert.equal(cappedSellMarket(bolt, "DMG", "foil"), 4);
assert.equal(cappedSellMarket(bolt, "NM", "nonfoil"), 1);

const damagedOnly: JustTcgCardV1 = {
  ...bolt,
  variants: [variant("Near Mint", "Foil", 5.08), variant("Damaged", "Foil", 7.34)],
};
assert.equal(cappedSellMarket(damagedOnly, "DMG", "foil"), 5.08);

assert.equal(steadiedMarket(7.34, [{ p: 2 }, { p: 2 }, { p: 2.1 }]), 2);
assert.equal(steadiedMarket(5.08, [{ p: 4.8 }, { p: 5 }, { p: 5.2 }]), 5.08);
assert.equal(steadiedMarket(9, [{ p: 8 }]), 9);

const spiked: JustTcgCardV1 = {
  ...bolt,
  variants: [
    variant("Near Mint", "Foil", 5.08),
    {
      ...variant("Damaged", "Foil", 7.34),
      priceHistory: [
        { t: 1, p: 2 },
        { t: 2, p: 2 },
        { t: 3, p: 2.1 },
        { t: 4, p: 7.34 },
      ],
    },
  ],
};
assert.equal(cappedSellMarket(spiked, "DMG", "foil"), 2.05);

const spikeQuote = totalSellOffer([{ market: 2, quantity: 1 }]);
spikeQuote.steadiedCount = 1;
assert.match(sellOfferSummary(spikeQuote), /last 30 days/);

console.log("sell-offer.selftest: ok");
