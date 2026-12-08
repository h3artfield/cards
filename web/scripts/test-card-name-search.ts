/**
 * Add cards: finding a card by part of its name. A fake Scryfall, no network.
 *
 *   npx tsx scripts/test-card-name-search.ts
 */
import assert from "node:assert/strict";
import { CARD_NAME_PAGES, cardNameQuery, cardNameWords, cardNameMatchNote, listScryfallPrintingsByName, orderCardNames, searchScryfallCardNames } from "../src/lib/deck-builder/scryfall-printing-search";

let n = 0;
const card = (name: string, more: Record<string, unknown> = {}) => ({
  object: "card", id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, oracle_id: `11111111-0000-4000-8000-${String(n).padStart(12, "0")}`,
  name, lang: "en", layout: "normal", set: "tst", set_name: "Test Set", collector_number: String(n), rarity: "common", type_line: "Instant",
  released_at: "2020-01-01", finishes: ["nonfoil", "foil"], games: ["paper"], image_uris: { normal: `https://img.test/${n}.jpg` }, legalities: {}, ...more,
});
const page = (data: unknown[], total: number, next?: string) => new Response(JSON.stringify({ object: "list", total_cards: total, has_more: Boolean(next), next_page: next, data }), { status: 200 });

async function main() {
  // What is sent to Scryfall.
  assert.deepEqual(cardNameWords("  Lightning   Bolt "), ["Lightning", "Bolt"]);
  assert.equal(cardNameQuery("lightning"), '"lightning" game:paper');
  assert.equal(cardNameQuery("lightning bolt"), '"lightning" "bolt" game:paper');
  assert.equal(cardNameQuery("Urza's saga"), '"Urza\'s" "saga" game:paper');
  assert.equal(cardNameQuery('bolt" or t:land e:lea (x) is:funny'), '"bolt" "or" "t" "land" "e" "lea" "x" "is" game:paper', "nothing typed is read as search syntax: every word is a quoted name word");
  assert.equal(cardNameQuery("a"), null, "one letter is too little to search");
  assert.equal(cardNameQuery("  "), null);
  assert.equal(cardNameQuery("--"), null);
  assert.equal(cardNameQuery("Jötun Grunt")!.includes("Jötun"), true, "accented names are kept");

  // Best matches first.
  assert.deepEqual(orderCardNames([{ name: "Chain Lightning" }, { name: "Lightning Helix" }, { name: "Ball Lightning" }, { name: "Lightning Bolt" }], "lightning").map((c) => c.name), ["Lightning Bolt", "Lightning Helix", "Ball Lightning", "Chain Lightning"], "names that start with what was typed, then the rest, each in name order");
  assert.deepEqual(orderCardNames([{ name: "Seasoned Pyromancer" }, { name: "Séance" }], "seance").map((c) => c.name), ["Séance", "Seasoned Pyromancer"], "an accent does not push the matching name down");

  // Every name comes back, across pages, one row per name.
  const urls: string[] = [];
  const names = ["Ball Lightning", "Chain Lightning", "Lightning Angel", "Lightning Bolt", "Lightning Greaves", "Lightning Helix", "Lightning Strike"];
  const twoPages = async (url: string) => {
    urls.push(url);
    return url.includes("page=2") ? page(names.slice(4).map((x) => card(x)), 7) : page([...names.slice(0, 4).map((x) => card(x)), card("Lightning Bolt")], 7, "https://api.scryfall.com/cards/search?page=2&q=x");
  };
  const found = await searchScryfallCardNames({ query: "lightning", fetcher: twoPages });
  assert.deepEqual(found.names.map((c) => c.name), ["Lightning Angel", "Lightning Bolt", "Lightning Greaves", "Lightning Helix", "Lightning Strike", "Ball Lightning", "Chain Lightning"], "all seven names from both pages, none twice");
  assert.deepEqual([found.total, found.truncated, found.failed], [7, false, false]);
  assert.equal(urls.length, 2);
  assert.ok(urls[0]!.includes("unique=cards") && urls[0]!.includes("order=name") && decodeURIComponent(urls[0]!).includes('q="lightning" game:paper'), urls[0]);
  assert.equal(found.names[0]!.typeLine, "Instant");
  assert.ok(found.names[0]!.imageNormal?.startsWith("https://img.test/"));

  // A card found by another name it was printed under says so; a card whose own name matches says nothing.
  assert.deepEqual(cardNameMatchNote({ name: "Lightning Bolt", flavor_name: "Storm Arrow" }, "lightning"), {}, "its own name holds the word: nothing to explain");
  assert.deepEqual(cardNameMatchNote({ name: "Plain Soldier", flavor_name: "Lightning, Army of One" }, "lightning"), { otherName: "Lightning, Army of One", viaOtherName: true });
  assert.deepEqual(cardNameMatchNote({ name: "Plain Soldier", printed_name: "Lightning Trooper" }, "LIGHTNING troop"), { otherName: "Lightning Trooper", viaOtherName: true }, "any letter case, part words");
  assert.deepEqual(cardNameMatchNote({ name: "Two // Faces", card_faces: [{ name: "Two" }, { name: "Faces", flavor_name: "Lightning Face" }] }, "lightning"), { otherName: "Lightning Face", viaOtherName: true }, "a face's other name counts");
  assert.deepEqual(cardNameMatchNote({ name: "Plain Soldier" }, "lightning"), { viaOtherName: true }, "matched, but this printing does not carry the other name: say so without inventing one");
  assert.deepEqual(cardNameMatchNote({ name: "Plain Soldier", flavor_name: "Quiet Walker" }, "lightning"), { viaOtherName: true }, "an other name that does not hold the word is not offered as the reason");
  assert.deepEqual(cardNameMatchNote({ name: "Jötun Grunt" }, "jotun"), {}, "accents do not make a name look unmatched");
  assert.deepEqual(cardNameMatchNote({ name: "Plain Soldier", flavor_name: 42, card_faces: "x" } as Record<string, unknown>, "lightning"), { viaOtherName: true }, "odd shapes from outside are ignored");
  const mixed = await searchScryfallCardNames({ query: "lightning", fetcher: async () => page([card("Lightning Bolt"), { ...card("Plain Soldier"), flavor_name: "Lightning, Army of One" }], 2) });
  assert.deepEqual(mixed.names.map((c) => [c.name, c.otherName ?? null, c.viaOtherName ?? false]), [["Lightning Bolt", null, false], ["Plain Soldier", "Lightning, Army of One", true]]);

  // More names than fit: it stops after its pages and says so.
  let calls = 0;
  const endless = async () => { calls += 1; return page([card(`Card ${calls}`)], 900, `https://api.scryfall.com/cards/search?page=${calls + 1}&q=x`); };
  const many = await searchScryfallCardNames({ query: "card", fetcher: endless });
  assert.deepEqual([calls, many.names.length, many.total, many.truncated], [CARD_NAME_PAGES, CARD_NAME_PAGES, 900, true], "it reads its three pages, reports the real total, and says the list was cut");

  // A next page that is not Scryfall's is never followed.
  let hops = 0;
  const elsewhere = async () => { hops += 1; return page([card("Lightning Bolt")], 2, "https://evil.example/next"); };
  const safe = await searchScryfallCardNames({ query: "lightning", fetcher: elsewhere });
  assert.deepEqual([hops, safe.names.length], [1, 1], "only Scryfall's own next page is followed");

  // Nothing found, and Scryfall down.
  const none = await searchScryfallCardNames({ query: "zzzz", fetcher: async () => new Response(JSON.stringify({ object: "error", code: "not_found" }), { status: 404 }) });
  assert.deepEqual(none, { names: [], total: 0, truncated: false, failed: false }, "Scryfall's 404 for no match is an empty list, not a failure");
  const accent = await searchScryfallCardNames({
    query: "seance",
    fetcher: async (url) =>
      url.includes("/cards/autocomplete")
        ? new Response(JSON.stringify({ data: ["Séance", "Séance Board"] }), { status: 200 })
        : new Response(JSON.stringify({ object: "error", code: "not_found" }), { status: 404 }),
  });
  assert.deepEqual(accent.names.map((c) => c.name), ["Séance", "Séance Board"], "a quoted miss still offers the accented name from typeahead");
  const down = await searchScryfallCardNames({ query: "lightning", fetcher: async () => new Response("", { status: 503 }) });
  assert.deepEqual([down.names.length, down.failed], [0, true], "an outage is reported as one");
  const thrown = await searchScryfallCardNames({ query: "lightning", fetcher: async () => { throw new Error("network"); } });
  assert.equal(thrown.failed, true);
  let asked = 0;
  await searchScryfallCardNames({ query: "a", fetcher: async () => { asked += 1; return page([], 0); } });
  assert.equal(asked, 0, "too little typed: Scryfall is not asked");

  // Step two: every printing of the chosen card, newest first, with what Add cards needs.
  const printUrls: string[] = [];
  const prints = await listScryfallPrintingsByName({
    name: 'Lightning Bolt" or e:lea',
    fetcher: async (url) => {
      printUrls.push(url);
      return page([card("Lightning Bolt", { set: "clu", set_name: "Ravnica: Clue Edition", released_at: "2024-02-23", tcgplayer_id: 535000, finishes: ["nonfoil"] }), card("Lightning Bolt", { set: "lea", set_name: "Limited Edition Alpha", released_at: "1993-08-05", tcgplayer_id: 8000, tcgplayer_etched_id: 9000, finishes: ["nonfoil", "etched"] })], 2);
    },
  });
  assert.ok(decodeURIComponent(printUrls[0]!).includes('q=!"Lightning Bolt or e:lea" game:paper') && printUrls[0]!.includes("unique=prints") && printUrls[0]!.includes("order=released") && printUrls[0]!.includes("dir=desc"), printUrls[0]);
  assert.deepEqual(prints.printings.map((p) => [p.setName, p.releasedAt, p.tcgplayerId, p.tcgplayerEtchedId, p.finishes]), [["Ravnica: Clue Edition", "2024-02-23", "535000", undefined, ["nonfoil"]], ["Limited Edition Alpha", "1993-08-05", "8000", "9000", ["nonfoil", "etched"]]], "set, release day, TCGplayer ids and finishes come through, in Scryfall's newest-first order");
  assert.deepEqual([prints.total, prints.truncated, prints.failed], [2, false, false]);
  assert.deepEqual(await listScryfallPrintingsByName({ name: '  "" ', fetcher: async () => { throw new Error("must not be asked"); } }), { printings: [], total: 0, truncated: false, failed: false });

  console.log("card name search: all assertions passed");
}
void main();
