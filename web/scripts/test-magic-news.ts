import assert from "node:assert/strict";
import sharp from "sharp";
import { kindForStory, ledeFromModel, rumorsFromModel, rumorsStillOpen, storiesFromModel, storyPicture } from "../src/lib/magic-news/briefing";
import { composePoster, composeReleasePoster, posterLines, releaseStripKey, releaseStrips, reusableReleasePoster, selectNewsPosters } from "../src/lib/magic-news/posters";
import { EDH_TOP_COMMANDERS_URL } from "../src/lib/magic-news/load";
import { collapseReleaseSets, commandersFromEdhPage, dropsFromScryfallSets, lastNewsRefreshMs, secretLairsFromCards, standardFromRotation } from "../src/lib/magic-news/parse";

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
assert.deepEqual(
  collapseReleaseSets([
    { name: "Nauctis: The Sunken Realm Commander", code: "NAC", releasedAt: "2027-02-05", kind: "commander" },
    { name: "Nauctis: The Sunken Realm", code: "NAU", releasedAt: "2027-02-05", kind: "expansion" },
    { name: "Darkhold Destiny Commander", code: "DDC", releasedAt: "2027-04-09", kind: "commander" },
    { name: "Marvel: Darkhold Destiny", code: "MDD", releasedAt: "2027-04-09", kind: "expansion" },
  ]).map((drop) => drop.name),
  ["Nauctis: The Sunken Realm", "Marvel: Darkhold Destiny"],
);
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

const rumors = rumorsFromModel({
  rumors: [
    {
      claim: "A new product is being discussed",
      detail: "A forum post, still unconfirmed",
      source: "Reddit",
      sourceUrl: "https://example.test/rumor",
    },
    { claim: "No page", detail: "Someone said it", source: "Chat", sourceUrl: "not a url" },
  ],
});
assert.equal(rumors.length, 1);
assert.equal(rumors[0].claim, "A new product is being discussed");
assert.equal(storyPicture({ title: "Star Wars is coming", imageUrl: "https://cards.scryfall.io/art_crop/front/a.jpg" }), "https://cards.scryfall.io/art_crop/front/a.jpg");
assert.equal(storyPicture({ title: "Nauctis prerelease", imageUrl: null }), "/news-art/nau.png");
assert.equal(storyPicture({ title: "A ban update", imageUrl: null }), null);
assert.equal(kindForStory({ title: "Arena adds a Powered Cube", summary: "Online play." }), "arena");
assert.equal(kindForStory({ title: "Wizards officially unveiled Star Wars for 2027", summary: "A crossover." }), "crossover");
assert.equal(kindForStory({ title: "Standard rotation is locked in", summary: "Early 2027." }), "tournament");
assert.equal(kindForStory({ title: "Wizards announced the 2027 release slate", summary: "Nauctis and Darkhold Destiny." }), "product");
assert.equal(
  rumorsStillOpen(
    [{ title: "Wizards officially unveiled Star Wars for 2027", summary: "It is official." }],
    [{ claim: "Star Wars was only a rumor before it was officially announced", detail: "Unconfirmed until the announcement.", source: "Forum", sourceUrl: "https://example.test/sw" }],
  ).length,
  0,
);

const posters = selectNewsPosters({
  today: "2026-12-08",
  releases: [
    { name: "Nautica: The Sunken Realm", code: "NAU", releasedAt: "2027-02-05", kind: "expansion" },
  ],
  secretLairs: [
    { releasedAt: "2026-11-30", names: ["Endless Sands", "A Very Long Second Name That Should Not Fit"] },
  ],
  stories: [
    {
      title: "Stores get a foil Sol Ring",
      summary: "A promo.",
      bullets: [],
      source: "Wizards",
      sourceUrl: "https://magic.wizards.com/news/example",
      published: "December 8",
      imageUrl: "https://cards.scryfall.io/art_crop/sol.jpg",
    },
  ],
});
assert.deepEqual(posters.map((poster) => poster.id), ["release", "secret-lair", "story"]);
assert.equal(posters[1].headline, "Endless Sands");

const noProduct = selectNewsPosters({
  today: "2026-12-08",
  releases: [],
  secretLairs: [],
  stories: [
    {
      title: "MagicCon is coming to Japan",
      summary: "A visit.",
      bullets: [],
      source: "Wizards",
      sourceUrl: "https://magic.wizards.com/news/japan",
      published: "December 8",
      imageUrl: null,
    },
  ],
});
assert.equal(noProduct.length, 0);
assert.deepEqual(posterLines("Feb 5 Nautica The Sunken Realm", 18), ["Feb 5 Nautica The", "Sunken Realm"]);

const strips = releaseStrips(
  [
    { name: "Nauctis: The Sunken Realm", code: "NAU", releasedAt: "2027-02-05", kind: "expansion" },
    { name: "Nauctis: The Sunken Realm Commander", code: "NAC", releasedAt: "2027-02-05", kind: "commander" },
    { name: "Darkhold Destiny Commander", code: "MDC", releasedAt: "2027-04-09", kind: "commander" },
    { name: "Marvel: Darkhold Destiny", code: "MDD", releasedAt: "2027-04-09", kind: "expansion" },
    { name: "Later Set", code: "LTR", releasedAt: "2027-07-01", kind: "expansion" },
  ],
  "2026-12-08",
);
assert.deepEqual(strips.map((strip) => strip.code), ["NAU", "NAC", "MDC", "MDD"]);
const keptPoster = {
  id: "release" as const,
  imageUrl: "https://example.test/releases.png",
  headline: "Upcoming releases",
  width: 1200,
  height: 1300,
  paintedAt: "2026-12-08T18:00:00.000Z",
  sourceKey: releaseStripKey(strips),
};
assert.equal(
  reusableReleasePoster(keptPoster, strips, new Date("2026-12-11T18:00:00.000Z"))?.imageUrl,
  keptPoster.imageUrl,
);
assert.equal(reusableReleasePoster(keptPoster, strips, new Date("2026-12-12T18:00:00.000Z")), null);
assert.equal(reusableReleasePoster(keptPoster, strips.slice(0, 3), new Date("2026-12-09T18:00:00.000Z")), null);

void (async () => {
  const swatch = await sharp({ create: { width: 32, height: 16, channels: 3, background: "#1d4e89" } }).png().toBuffer();
  const stacked = await composeReleasePoster(strips.slice(0, 2), [swatch, swatch]);
  const stackedMeta = await sharp(stacked).metadata();
  assert.equal(stackedMeta.width, 1200);
  assert.ok((stackedMeta.height ?? 0) > 700);
  const painted = await composePoster(
    await sharp({ create: { width: 8, height: 8, channels: 3, background: "#102030" } }).png().toBuffer(),
    { id: "secret-lair", headline: "Endless Sands", date: "Nov 30, 2026", artUrl: null },
  );
  assert.ok(painted.length > 1000);
  console.log("magic news: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
