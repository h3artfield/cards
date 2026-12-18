import assert from "node:assert/strict";
import {
  articleLinks,
  buildNewsCatalog,
  extractWizardsArticle,
  NEWS_ARCHIVE,
  NEWS_ROOT,
  officialArticleUrl,
} from "../src/lib/magic-news/signals";
import { pollWizardsPages, selectedSignals } from "../src/lib/magic-news/signals-server";
import { loadSemanticMapPoints } from "../src/lib/semantic-visualization/artifact-loader";

const catalog = buildNewsCatalog(loadSemanticMapPoints());
const now = new Date("2026-12-16T18:00:00.000Z");
const sourceUrl = NEWS_ARCHIVE + "/commander-banned-and-restricted-december-14-2026";
const title = "Commander Banned and Restricted Announcement";
function page(body: string, date = "Dec 14, 2026", headline = title) {
  return "<article><h1>" + headline + "</h1><div>" + date + "</div>" + body + "</article>";
}
const html = page(
  "<p><strong>Commander</strong></p><p><auto-card>Griselbrand</auto-card> is unbanned.</p><p>Sylvan Primordial is unbanned.</p><p>Effective date: December 14, 2026</p>",
);
const run = (content: string, url = sourceUrl) =>
  extractWizardsArticle({ now, sourceUrl: url, html: content, catalog });
async function main() {
  const story = run(html)!;
  assert.equal(story.publishedAt, "2026-12-14T00:00:00.000Z");
  assert.equal(story.verifiedAt, now.toISOString());
  assert.deepEqual(
    story.signals.map((s) => s.cardName),
    ["Griselbrand", "Sylvan Primordial"],
  );
  for (const item of story.signals) {
    assert.equal(item.direction, "up");
    assert.equal(item.type, "unban");
    assert.equal(item.format, "Commander");
    assert.equal(item.effectiveAt, "2026-12-14T00:00:00.000Z");
    assert.equal(item.oracleId, catalog.get(item.cardName.toLowerCase())?.oracleId);
    assert.ok(item.uncertainty && item.rationale && item.fact);
    assert.ok(!("price" in item));
  }
  assert.equal(run(html, sourceUrl + "?tracking=2")?.signals[0].id, story.signals[0].id);
  for (const invalid of [
    "http://magic.wizards.com/en/news/a/banned",
    "https://magic.wizards.com.evil.test/en/news/c/banned",
    "https://admin@magic.wizards.com/en/news/c/test",
    "https://magic.wizards.com:8443/en/news/c/test",
    "https://magic.wizards.com/en/other/article",
    "//external.invalid/en/news/a/article",
    "javascript:alert(1)",
  ]) {
    assert.equal(officialArticleUrl(invalid), null);
    assert.equal(run(html, invalid), null);
  }
  assert.equal(run('<link rel="canonical" href="https://outside.invalid">' + html), null);
  for (const d of ["Dec 17, 2026", "Oct 10, 2026", "Nov 31, 2026", "unknown"])
    assert.equal(run(page("<p>Commander</p>", d)), null);
  assert.equal(
    run('<meta property="article:published_time" content="2026-12-14T17:27:53Z">' + html)?.publishedAt,
    "2026-12-14T17:27:53.000Z",
  );
  const multi = run(
    page(
      "<p>Pioneer</p><li>Monstrous Rage is banned.</li><p>Modern</p><li>Mana Vault is restricted.</li><p>Vintage</p><li>Mox Opal is unrestricted.</li><p>Unrecognized Variant</p><li>Gamble is banned.</li>",
      undefined,
      "Banned and Restricted Announcement",
    ),
  );
  assert.deepEqual(
    multi?.signals.map((s) => [s.format, s.type, s.direction]),
    [
      ["Pioneer", "ban", "down"],
      ["Modern", "restriction", "down"],
      ["Vintage", "unrestriction", "up"],
    ],
  );
  const noise = run(
    page(
      "<p>Perhaps Griselbrand is unbanned.</p><p>Griselbrand is not banned.</p><p>Unknown Made-up Card is banned.</p><p>Effective date: December 24, 2026</p><p>Gamble is banned.</p>",
    ),
  );
  assert.equal(noise?.signals.length, 1);
  assert.equal(noise?.signals[0].direction, "uncertain");
  assert.equal(noise?.signals[0].cardName, "");
  assert.equal(noise?.signals[0].effectiveAt, "2026-12-24T00:00:00.000Z");
  const mention = run(
    page(
      "<p><auto-card>Sol Ring</auto-card> is popular.</p><p>Entomb is unbanned.</p>",
      undefined,
      "Commander Deck Building",
    ),
  );
  assert.deepEqual(
    mention?.signals.map((s) => [s.cardName, s.type, s.direction]),
    [["Sol Ring", "card_news", "uncertain"]],
  );
  assert.equal(
    run(page("<p>Sol Ring is reprinted.</p>", undefined, "Commander Reprints"))?.signals[0].direction,
    "down",
  );
  const preview = run(
    page(
      "<h2>New abilities</h2><auto-card>Future Sentinel of Test Lake</auto-card><auto-card>Sol Ring</auto-card>",
      undefined,
      "New Mechanics",
    ),
  );
  const fallback = preview?.signals.find((s) => !s.oracleId);
  assert.equal(fallback?.type, "rules_update");
  assert.equal(fallback?.direction, "uncertain");
  assert.equal(fallback?.cardName, "");
  assert.match(fallback?.fact ?? "", /Future Sentinel of Test Lake/);
  assert.match(fallback?.fact ?? "", /New abilities/);
  assert.equal(fallback?.publishedAt, story.publishedAt);
  assert.equal(preview?.signals.length, 2);
  const bracket = run(
    page(
      "<p>Let’s get into the changes.</p><p>Entomb</p><p>Four cards coming off the list</p><h3>Panoptic Mirror</h3><p>Those are all the Game Changer updates.</p>",
      undefined,
      "Commander Brackets Beta Update",
    ),
    NEWS_ARCHIVE + "/commander-brackets-beta-update-december-14-2026",
  );
  assert.deepEqual(
    bracket?.signals.map((s) => s.type),
    ["game_changer_added", "game_changer_removed", "rules_update"],
  );
  const later = run(
    page("<p>Commander</p><p>Griselbrand is banned.</p>", "Dec 16, 2026"),
    NEWS_ARCHIVE + "/new-banned-list",
  )!;
  assert.deepEqual(
    selectedSignals([later, story]).map((s) => s.type),
    ["ban", "unban"],
  );
  const archive =
    '<a href="/en/news/announcements/commander-banned-and-restricted-december-14-2026">story</a><a href="//attacker.invalid/en/news/a/article">ignored</a>';
  assert.deepEqual(articleLinks(archive), [sourceUrl]);
  const hits: string[] = [];
  const read = async (url: string) => {
    hits.push(url);
    if (url === NEWS_ROOT || url === NEWS_ARCHIVE) return archive;
    assert.equal(url, sourceUrl);
    return html;
  };
  const state = await pollWizardsPages(now, undefined, read);
  assert.equal(state.articles.length, 1);
  assert.equal(state.articles[0].signals.length, 2);
  const second = await pollWizardsPages(new Date(now.getTime() + 300000), state, read);
  assert.deepEqual(second.articles, state.articles);
  assert.equal(hits.filter((h) => h === sourceUrl).length, 1);
  await assert.rejects(
    pollWizardsPages(now, state, async () => {
      throw Error("offline");
    }),
    /index/,
  );
  console.log(
    "Wizards signals passed: official links, dates, real catalog, multi-format changes, unsupported claims, reprints, brackets, supersession, poll caching and outage handling.",
  );
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
