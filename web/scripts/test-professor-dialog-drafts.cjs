// Run node scripts/test-professor-dialog-drafts.cjs from web.
// Reads the de-identified dialogs 15-20, checked-shop and artwork snapshots in
// .cache/coach-eval, and the cached local Oracle catalog from Dec 16.
// No network, external writes or model requests. Inject only fixture identity,
// bulletin, catalog and artwork sources. Exercise the real POST route, deck
// construction, preview hashes and in-memory store.
require("../scripts/refresh-professor-preview-pools.cjs");
const fs = require("fs"),
  assert = require("node:assert/strict");
const root = ".cache/coach-eval/",
  dir = root + "dialogs/";
const read = (p) => JSON.parse(fs.readFileSync(p));
const { resultPicks, uniqueSeeds, exactCart } = require("@/lib/professor-deck-editor/result-memory");
const art = require("@/lib/professor-deck-editor/artwork");
const shelf = Object.values(read(root + "checked-shop.json").inventory).flatMap((i) => i.shelfCopies ?? [i]);
const tags = ["dog", "rabbit", "cat"];
const index = Object.fromEntries(tags.map((k) => [k, read(root + "art-test-" + k + ".json")]));
const memory = (tag) => {
  const rows = art.artworkMatches(tag, index[tag], shelf, null).shop;
  return { tag, source: "shop", shown: Math.min(8, rows.length), rows };
};
function inject(spec, exports) {
  const id = require.resolve(spec);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
const editor = "@/app/api/store/[slug]/professor/deck-editor/";
let testUser = "test";
inject(editor + "authorize", {
  authorizeDeckEditorV1: async () => ({ storeId: "shop", customerId: testUser }),
});
inject("@/lib/professor-deck-editor/bulletins-server", { professorBulletins: async () => ({ rows: [] }) });
art.artworkIndex = async (tag) => index[tag];
const { getEditableDeckV1 } = require("@/lib/professor-deck-editor/store-v1");
(async () => {
  const catalog = await require("../scripts/lib/load-deck-resolution-catalog").loadDeckResolutionCatalog();
  const {
    goldenOracleCardIsSoleCommanderPoolCandidate,
  } = require("@/lib/deck-builder/commander-pool-eligibility");
  const paperEligibleSoleCommanderNames = new Set(
    [...catalog.byOracleId.values()]
      .filter(goldenOracleCardIsSoleCommanderPoolCandidate)
      .map((c) => c.canonicalName),
  );
  inject("@/lib/deck-synthesis/professor-brew-catalog-runtime-v1", {
    getDeckResolutionCatalogRuntime: async () => catalog,
  });
  inject("@/lib/deck-synthesis/professor-commander-search-catalog-v1", {
    getCommanderSearchCatalogRuntime: async () => ({ paperEligibleSoleCommanderNames }),
    isPaperEligibleCommanderNameFast: (cc, name) => cc.paperEligibleSoleCommanderNames.has(name),
  });
  const { POST } = require(editor + "around/route");
  async function call(b, status = 200) {
    const r = await POST(new Request("http://offline.invalid", { method: "POST", body: JSON.stringify(b) }), {
      params: Promise.resolve({ slug: "test" }),
    });
    const payload = await r.json();
    if (r.status !== status)
      throw Error("Expected " + status + ", got " + r.status + " " + payload.error?.slice(0, 200));
    return payload;
  }

  const { randomUUID } = require("node:crypto");
  const questions = read(dir + "questions.json");
  const expected = {
    15: ["dog", "cart:2", "draft:all", "draft:1,2"],
    16: ["rabbit", "draft:shown", "draft:1,4", "read"],
    17: ["cat", "draft:1,2,3", "draft:2", "cart:2"],
    18: ["dog", "read", "draft:1,2", "cart:1"],
    19: ["dog", "draft:1,2", "rabbit", "draft:1,2"],
    20: ["dog", "read", "credit", "read", "draft:2"],
  };
  let savedCount = 0,
    cartCount = 0,
    turns = 0;
  for (const [id, checks] of Object.entries(expected)) {
    testUser = "test-player-" + id;
    const records = read(dir + (process.argv[2] ?? "") + id + ".json");
    assert.equal(records.length, checks.length);
    let current;
    for (const [i, record] of records.entries()) {
      const { out, q } = record;
      const check = checks[i],
        tools = out.tools ?? [];
      assert.equal(q, questions[Number(id) - 1][i + 1]);
      assert.equal(out.mode, "model", "OpenAI response required for " + id + "/" + i);
      turns++;
      if (tags.includes(check)) {
        assert.equal(tools.length, 1);
        assert.equal(tools[0].type, "artwork");
        assert.equal(tools[0].name, check);
        current = memory(check);
      }
      assert.deepEqual(
        record.memory.rows.map((c) => [c.name, c.id]),
        current.rows.map((c) => [c.name, c.id]),
      );
      if (tags.includes(check)) continue;
      if (id === "20") assert.deepEqual(record.memory.remembered, [2]);
      if (check === "read") {
        assert.equal(tools.length, 0);
        assert(out.reply.trim());
        const referenced = id === "16" ? [1, 4] : [2];
        for (const n of referenced) {
          const p = current.rows[n - 1];
          assert(
            [p.printedTitle, p.name].some((title) => title && out.reply.includes(title.split(",")[0])),
            "Missing remembered card at " + id + "/" + i,
          );
        }
        continue;
      }
      assert.equal(tools.length, 1, "Unexpected extra action at " + id + "/" + i);
      const t = tools[0];
      if (check === "credit") {
        assert.equal(t.type, "credit");
        continue;
      }
      const [kind, positions] = check.split(":");
      const picks = resultPicks(current, t);
      const wanted =
        positions === "all"
          ? current.rows
          : positions === "shown"
            ? current.rows.slice(0, current.shown)
            : positions.split(",").map((n) => current.rows[Number(n) - 1]);
      assert.deepEqual(
        picks.map((p) => p.id),
        wanted.map((p) => p.id),
      );
      if (kind === "cart") {
        assert.equal(t.type, "resultCart");
        const quote = exactCart(picks, current.rows, [], t);
        assert.equal(quote.items.length, picks.length);
        assert.equal(quote.items[0].inventoryItemId, wanted[0].inventoryItemId);
        cartCount++;
        continue;
      }
      assert.equal(t.type, "resultBuild");
      const seeds = uniqueSeeds(picks);
      const b = { tag: current.tag, picks: seeds.map(({ name, id }) => ({ name, id })), target: 3 };
      const { choices } = await call(b);
      const name = t.name ?? choices[0]?.name;
      if (id === "18") assert.equal(name, "Rin and Seri, Inseparable");
      const preview = await call({ ...b, name });
      assert.equal(
        preview.draft.list.reduce((n, str) => n + Number.parseInt(str), 1),
        100,
      );
      const approval = { ...b, name, save: preview.hash, requestId: randomUUID() };
      const { deckId } = await call(approval);
      const deck = await getEditableDeckV1(deckId);
      assert.equal(deck.commander.name, name);
      assert.equal(deck.reportVersion, 2);
      const actual = [deck.commander, ...deck.cards];
      assert.equal(new Set(actual.map((c) => c.oracleId)).size, actual.length);
      assert.deepEqual(
        deck.cards.map((c) => c.copies + " " + c.name),
        preview.draft.list,
      );
      assert.deepEqual(deck.baselineCards, deck.cards);
      for (const seed of seeds) {
        const row = actual.find((c) => c.name === seed.name);
        assert(row && row.printing?.scryfallId === seed.id, "Favorite printing lost: " + seed.name);
        assert(row === deck.commander || row.markerIds.includes("build-around"));
      }
      if (!savedCount) {
        assert.equal((await call(approval)).deckId, deckId);
        await call({ ...approval, save: "out-of-date" }, 409);
        await call({ ...b, picks: [{ name: seeds[0].name, id: seeds[1].id }] }, 409);
      }
      savedCount++;
      console.log(
        "Draft",
        id,
        i + 1,
        name,
        seeds.length + " favorites",
        preview.draft.lands + " lands",
        "floor " + preview.draft.floor,
      );
    }
  }
  testUser = "missing-identity";
  const dog = memory("dog").rows[1];
  const single = { picks: [{ name: dog.name, id: dog.id }], name: dog.name, target: 3, tag: "dog" };
  const options = await call({ ...single, name: undefined });
  assert.equal(options.choices[0].name, dog.name);
  const preview = await call(single);
  const { deckId } = await call({ ...single, save: preview.hash });
  assert.equal((await getEditableDeckV1(deckId)).commander.printing.scryfallId, dog.id);
  const api = require("@/lib/processing/scryfall-client");
  api.scryfallPost = async (url, body) => {
    assert.equal(url, "https://api.scryfall.com/cards/collection");
    assert.deepEqual(body.identifiers, [{ id: dog.id }]);
    return Response.json({
      data: [
        {
          id: dog.id,
          oracle_id: (await getEditableDeckV1(deckId)).commander.oracleId,
          games: ["paper"],
          set: dog.set,
          set_name: dog.setName,
          collector_number: dog.number,
          lang: "en",
        },
      ],
    });
  };
  const untagged = await call({ ...single, tag: undefined });
  assert.equal(untagged.hash, preview.hash);
  await call({ ...single, tag: undefined, picks: [{ name: "Sol Ring", id: dog.id }] }, 409);
  assert.equal(savedCount, 10);
  assert.equal(cartCount, 3);
  console.log(
    "PASS",
    turns,
    "turns",
    savedCount,
    "drafts",
    cartCount,
    "cart previews plus commander and untagged printing checks",
  );
})().catch((e) => {
  console.error(e.stack?.slice(0, 650));
  process.exitCode = 1;
});
