import assert from "node:assert/strict";
import { officialNews, relevantNews, cautionFor, baseline } from "../src/lib/professor-deck-editor/bulletins";
import { formatBrief } from "../src/lib/professor-deck-editor/bulletins-server";
import { listingLines } from "../src/lib/magic-news/listing-check";
import type { WizardsSignal } from "../src/lib/magic-news/types";
import type { CardPriceSnapshot } from "../src/lib/prices/types";
const now = Date.parse("2026-12-17T10:00:00Z");
const item = {
  ...baseline[0],
  type: "ban" as const,
  publishedAt: "2026-12-16T09:00:00Z",
  effectiveAt: "2026-12-20T00:00:00Z",
  fact: "Test future ban",
  sourceUrl: "https://magic.wizards.com/en/news/announcements/test",
};
const rows = officialNews(
  [item, item, { ...item, sourceUrl: "https://magic.wizards.com.example.org/en/news/announcements/test" }],
  now,
);
assert.equal(rows.filter((r) => r.fact === item.fact).length, 1);
assert.equal(cautionFor(rows, "Griselbrand", now), false);
assert.equal(cautionFor(rows, "Griselbrand", now + 7 * 86400000), true);
assert.equal(cautionFor([{ ...item, format: "Pioneer" }], "Griselbrand", now + 7 * 86400000), false);
assert.equal(relevantNews(rows, ["Griselbrand"])[0].fact, item.fact);
assert.ok(formatBrief(rows, ["Griselbrand"])?.notices.some((n) => n.detail === item.fact));
assert.equal(
  relevantNews(rows, ["Storm Crow"]).some((n) => n.cardName),
  false,
);
const signal = { ...baseline[0], oracleId: "fixture" } as WizardsSignal;
const listing = {
  title: "MTG Griselbrand AVR #106 NM English nonfoil",
  price: { currency: "USD", value: "9.00" },
  itemWebUrl: "https://www.ebay.com/itm/123456789123?junk=123",
  buyingOptions: ["FIXED_PRICE"],
  shippingOptions: [{ shippingCost: { currency: "USD", value: "1.00" } }],
};
const price = {
  capturedAt: "2026-12-13T06:00:00Z",
  category: "mtg",
  rawUngraded: 10,
  identityKey: "test",
  cardName: "Griselbrand",
  setCode: "AVR",
  collectorNumber: "106",
  currency: "USD",
  source: "pricecharting",
  exactIdentityMatch: true,
  finish: "nonfoil",
  treatment: "normal",
} as CardPriceSnapshot;
const show = (patch: Partial<typeof listing> = {}, history = [price]) =>
  listingLines(signal, [{ ...listing, ...patch }], history, now).join(" ");
assert.match(show(), /at or below/);
assert.doesNotMatch(show(), /junk/);
assert.equal(show({ title: "MTG Hound of Griselbrand AVR" }), "");
assert.equal(show({ title: "MTG Griselbrand proxy" }), "");
assert.equal(show({ itemWebUrl: "https://ebay.com.bad.example/itm/123456789123" }), "");
assert.equal(show({ price: { currency: "USD", value: "9.01" } }), "");
assert.match(show({}, [{ ...price, capturedAt: "2026-12-15T00:00:00Z" }]), /No verified/);
assert.match(show({ title: "Griselbrand MTG MM3 #72 NM nonfoil English" }), /No verified/);
assert.match(show({ title: "Griselbrand MTG AVR #106 foil English" }), /No verified/);
console.log(
  "Dated Commander evidence, source and format isolation, listing identity, shipping and price history passed",
);
