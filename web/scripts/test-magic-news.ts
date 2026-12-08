import assert from "node:assert/strict";
import { ledeFromModel, storiesFromModel } from "../src/lib/magic-news/briefing";
import { EDH_TOP_COMMANDERS_URL } from "../src/lib/magic-news/load";
import { commandersFromEdhPage, dropsFromScryfallSets, lastNewsRefreshMs, secretLairsFromCards, standardFromRotation } from "../src/lib/magic-news/parse";

const html = `before {"commanders":{"edges":[{"node":{"name":"Kinnan, Bonder Prodigy","colorId":"UG","breakdownUrl":"/commander/Kinnan","cards":[{"imageUrls":["https://example.test/k.jpg"]}],"stats":{"conversionRate":0.31,"topCuts":40,"count":120,"metaShare":0.04}}},{"node":{"name":"Too Few","colorId":"R","stats":{"conversionRate":0.9,"topCuts":2,"count":3,"metaShare":0.001}}}]}} after`;
const commanders = commandersFromEdhPage(html, 30);
assert.equal(commanders.length, 2);
assert.equal(commanders[0].name, "Kinnan, Bonder Prodigy");
assert.equal(commanders[0].href, "https://edhtop16.com/commander/Kinnan");
assert.equal(EDH_TOP_COMMANDERS_URL, "https://edhtop16.com/?sortBy=TOP_CUTS&timePeriod=SIX_MONTHS");
assert.equal(commanders[0].imageUrl, "https://example.test/k.jpg");

const drops = dropsFromScryfallSets(
  [
    { name: "Reality Fracture", code: "rf", set_type: "expansion", released_at: "2026-10-02" },
    { name: "Star Trek", code: "trk", set_type: "expansion", released_at: "2026-11-13" },
    { name: "Out Today", code: "out", set_type: "expansion", released_at: "2026-12-07" },
    { name: "Nauctis: The Sunken Realm", code: "nau", set_type: "expansion", released_at: "2027-02-05" },
    { name: "Old Set", code: "old", set_type: "expansion", released_at: "2020-01-01" },
    { name: "Token Set", code: "tok", set_type: "token", released_at: "2027-02-05" },
  ],
  "2026-12-07",
);
assert.deepEqual(drops.map((drop) => drop.name), ["Nauctis: The Sunken Realm"]);
assert.equal(new Date(lastNewsRefreshMs(Date.parse("2026-12-08T06:01:00Z"))).toISOString(), "2026-12-08T00:00:00.000Z");
assert.equal(new Date(lastNewsRefreshMs(Date.parse("2026-12-08T18:30:00Z"))).toISOString(), "2026-12-08T18:00:00.000Z");
assert.equal(new Date(lastNewsRefreshMs(Date.parse("2026-12-09T01:00:00Z"))).toISOString(), "2026-12-09T00:00:00.000Z");
assert.equal(new Date(lastNewsRefreshMs(Date.parse("2026-07-08T16:00:00Z"))).toISOString(), "2026-07-07T23:00:00.000Z");

const lairs = secretLairsFromCards(
  [
    { name: "Sol Ring", released_at: "2026-11-01" },
    { name: "Rhystic Study", released_at: "2026-11-01" },
    { name: "Ancient Card", released_at: "2020-01-01" },
  ],
  "2026-12-07",
);
assert.equal(lairs.length, 1);
assert.deepEqual(lairs[0].names, ["Sol Ring", "Rhystic Study"]);

const standard = standardFromRotation(
  [
    { name: "Bloomburrow", enterDate: { exact: "2024-08-02T00:00:00.000" }, exitDate: { exact: "2027-01-01T00:00:00.000", rough: "Q1 2027" } },
    { name: "UUB2", enterDate: { exact: "2027-07-31T00:00:00.000" }, exitDate: { exact: null, rough: "Q1 2030" } },
    { name: "Kaladesh", enterDate: { exact: "2016-09-30T00:00:00.000" }, exitDate: { exact: "2018-10-05T00:00:00.000", rough: "Q4 2018" } },
  ],
  new Date("2026-12-07T12:00:00Z"),
);
assert.deepEqual(standard.legal.map((set) => set.name), ["Bloomburrow"]);
assert.equal(standard.nextRotation, "Q1 2027");

const sourced = storiesFromModel({
  lede: "A short briefing.",
  stories: [
    {
      title: "Stores get a foil Sol Ring",
      summary: "WPN stores start handing out a promo.",
      bullets: ["In-store only"],
      source: "Wizards of the Coast",
      sourceUrl: "https://magic.wizards.com/news/example",
      published: "December 7",
    },
    { title: "No link", summary: "This one is dropped.", source: "Rumor", sourceUrl: "not a url" },
  ],
});
assert.equal(sourced.length, 1);
assert.equal(sourced[0].title, "Stores get a foil Sol Ring");
assert.equal(ledeFromModel({ lede: "A short briefing." }), "A short briefing.");

console.log("magic news: ok");
