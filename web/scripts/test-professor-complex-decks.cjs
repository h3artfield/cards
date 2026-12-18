// From web: node scripts/test-professor-complex-decks.cjs [case numbers].
// Offline only. Requires recorded complex-deck snapshots, paired fixtures,
// and the local Dec 16 catalog. Uses actual edit services in a memory store.
require("../scripts/refresh-professor-preview-pools.cjs");
const fs = require("fs"),
  assert = require("node:assert/strict");
const root = ".cache/coach-eval/",
  dir = root + "complex-deck/";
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

  const data = read(".cache/local-playtests/lists.json"),
    paired = read(root + "paired.json"),
    shop = read(root + "checked-shop.json").inventory,
    all = [];
  const indices = read(".cache/complex-deck-index.json"),
    questions = read(".cache/complex-deck.json");
  const { createEditableDeckIfAbsentV1 } = require("@/lib/professor-deck-editor/store-v1");
  const { createEditableDeckFromScratchV1 } = require("@/lib/professor-deck-editor/from-scratch-v1");
  const { checkEditableDeckLegalityV1 } = require("@/lib/professor-deck-editor/legality-v1");
  const { createCatalogCardFactsLookupV1 } = require("@/lib/professor-deck-editor/catalog-lookup-v1");
  const { workshopEvidence } = require("@/lib/professor-deck-editor/workshop-server");
  const { groupWorkshopActions, planWorkshopEdits } = require("@/lib/professor-deck-editor/workshop-actions");
  const { planAccountCards, quoteAccountCards } = require("@/lib/professor-deck-editor/customer-tools");
  const { NextRequest } = require("next/server");
  let binder = [];
  inject("@/lib/storage/data-store", { dataStore: { getCollectionCards: async () => binder } });
  inject("@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1", {
    matchProfessorDeckCardsInStoreInventory: async ({ cardNames }) => ({
      inStockNames: cardNames.filter((n) => shop[n]),
      inventoryByName: Object.fromEntries(cardNames.filter((n) => shop[n]).map((n) => [n, shop[n]])),
    }),
  });
  inject("@/lib/deck-synthesis/professor-imported-deck-hydrate-v1-1-1", {});
  inject("@/lib/deck-synthesis/professor-sol-directed-build-job-store-v1-1-1", {});
  inject("@/lib/professor-deck-editor/delete-deck-v1", {});
  const api = require(editor + "route"),
    clone = require(editor + "clone/route");
  for (const cohort of paired)
    for (const d of cohort.decks)
      if (d.savedId) all.push({ sample: data.find((s) => s.id === d.savedId), owned: cohort.cards });
  const selected = process.argv.slice(2).map(Number);
  const expected = [
    ["inspect", "inspect", "protect", "answer", "swap,swap", "answer"],
    ["answer", "artwork", "answer", "resultBuild", "answer", "swap"],
    ["protect", "inspect", "inspect", "answer", "swap", "select"],
    ["inspect", "inspect", "answer", "clone", "swap,swap", "view"],
    ["inspect", "hold", "protect", "answer", "swap", "answer"],
    ["answer", "inspect", "inspect", "answer", "swap", "create"],
  ];
  const exchanges = [
    [
      ["Walking Ballista", "Flusterstorm"],
      ["Heraldic Banner", "Case of the Ransacked Lab"],
    ],
    [["Queen Allenal of Ruadach", "Caretaker's Talent"]],
    [["Memory Jar", "Esper Sentinel"]],
    [
      ["Lae'zel, Vlaakith's Champion", "Caesar, Legion's Emperor"],
      ["Night's Whisper", "Esper Sentinel"],
    ],
    [["Whispersilk Cloak", "Bloated Contaminator"]],
    [["Timetwister", "Gitaxian Probe"]],
  ];
  const totals = {
    turns: 0,
    reviewed: 0,
    swaps: 0,
    undone: 0,
    drafts: 0,
    clones: 0,
    holds: 0,
    created: 0,
    locks: 0,
  };
  for (const [n, index] of indices.entries()) {
    const id = n + 1;
    if (selected.length && !selected.includes(id)) continue;
    const { sample, owned } = all[index];
    testUser = "fixture-" + id;
    const cards = sample.cards.filter((c) => !c.bench);
    binder = owned.map((c, i) => ({ ...c, id: "owned" + i, customerId: testUser, storeId: "shop" }));
    const heads = cards
      .filter((c) => c.isCommander)
      .map((c) => ({
        name: c.name,
        oracleId: c.oracleId,
        colorIdentity: catalog.byOracleId.get(c.oracleId).colorIdentity,
      }));
    const deckId = "sample-" + id;
    const deck = {
      ...createEditableDeckFromScratchV1({
        deckId,
        customerId: testUser,
        storeId: "shop",
        storeSlug: "test",
        commander: heads[0],
        partner: heads[1],
        now: "2026-12-17",
      }),
      bracket: sample.target,
      revision: 1,
      cards: cards
        .filter((c) => !c.isCommander)
        .map((c) => ({
          cardKey: c.key,
          name: c.name,
          oracleId: c.oracleId,
          board: "mainboard",
          copies: c.quantity,
          isBasicLand: c.quantity > 1,
          isLand: c.land,
          markerIds: [],
          professor: null,
          origin: "user",
        })),
    };
    await createEditableDeckIfAbsentV1(deck);
    const params = { params: Promise.resolve({ slug: "test" }) };
    const invoke = async (method, body, status = 200) => {
      const handler = method === "clone" ? clone.POST : api[method];
      const res = await handler(
        new NextRequest("http://offline.invalid/?deckId=" + deckId, {
          method: method === "clone" ? "POST" : method,
          body: JSON.stringify(body),
        }),
        params,
      );
      const reply = await res.json();
      if (res.status !== status)
        throw Error("Case " + id + " " + method + ": " + res.status + " " + reply.error);
      return reply;
    };
    const filename = fs
      .readdirSync(dir)
      .filter((file) => new RegExp("^v[0-9]+-" + id + "[.]json$").test(file))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .at(-1);
    const records = read(dir + filename);
    assert.equal(records.length, questions[n].length);
    const protectedNames = new Set();
    for (const [i, { q, out, surface, memory }] of records.entries()) {
      assert.deepEqual([surface, q], questions[n][i]);
      assert.equal(out.mode, "model", id + "/" + (i + 1) + " model answer");
      assert(out.reply.trim());
      totals.turns++;
      const kinds = (out.tools ?? [])
        .filter((t) => !(t.type === "protect" && t.cards.every((name) => protectedNames.has(name))))
        .map((t) => t.type);
      assert.equal(
        kinds.join(",") || "answer",
        expected[n][i],
        "Wrong step in " + filename + " turn " + (i + 1),
      );
      const text = out.reply;
      if (id === 1 && i === 3) {
        assert.match(text, /2\/2 .*Drake/i);
        assert.match(text, /1\/1 .*Bird Illusion/i);
      }
      if (id === 1 && i === 5)
        assert.match(text, /one Drake trigger|triggers? (?:only )?once|exactly one trigger/i);
      if (id === 2 && i === 4) assert.match(text, /12 Elf|twelve Elf/i);
      if (id === 3 && i === 3) {
        assert.match(text, /mana value (?:of |is )?3|mana-value-3/i);
        assert.match(text, /above Oswald|resolves? first/i);
      }
      if (id === 4 && i === 2) {
        assert.match(text, /four|4/);
        assert.match(text, /no additional|do not|don't|don’t/i);
      }
      if (id === 5 && i === 5) {
        assert.doesNotMatch(text, /toxic 1 and Fynn each trigger|toxic (?:1 )?(?:also )?triggers/i);
        assert.match(text, /already|no poison|first poison/i);
      }
      if (id === 6 && i === 0) {
        assert.match(text, /98/);
        assert.match(text, /Jeskai|red/i);
      }
      if (id === 6 && i === 3) {
        assert.match(text, /green|\{G\}/i);
        assert.doesNotMatch(text, /does not add red|not Jeskai|white-blue, not/i);
      }
      const grouped = groupWorkshopActions(out.tools ?? [], [], cards);
      assert.deepEqual(grouped.rejected, []);
      for (const t of grouped.actions) {
        if (t.type === "protect") {
          for (const name of t.cards) {
            assert(cards.some((c) => c.name === name));
            if (!protectedNames.has(name)) totals.locks++;
            protectedNames.add(name);
          }
        } else if (t.type === "select") {
          assert.deepEqual(new Set(t.cards), protectedNames);
        } else if (t.type === "swap") {
          const steps = t.edits ?? [t],
            info = await workshopEvidence(deck, catalog);
          assert.deepEqual(
            new Set(steps.map((step) => step.cards.join(" → "))),
            new Set(exchanges[n].map((pair) => pair.join(" → "))),
          );
          const planned = await planWorkshopEdits(
            steps,
            info,
            sample.target,
            [...protectedNames],
            (name) => workshopEvidence(deck, catalog, name),
            async () => {},
          );
          if (protectedNames.size)
            await assert.rejects(
              planWorkshopEdits(
                [{ type: "swap", cards: [[...protectedNames][0], steps[0].cards[1]] }],
                info,
                sample.target,
                [...protectedNames],
                (name) => workshopEvidence(deck, catalog, name),
                async () => {},
              ),
              /protected/,
            );
          const payload = { deckId, expectedRevision: 1, atomic: true, ops: planned.ops };
          const result = await invoke("PATCH", payload);
          assert.equal(result.deck.revision, 2);
          assert.equal(result.rejected.length, 0);
          for (const step of steps) {
            assert(result.deck.cards.some((c) => c.name === step.cards[0] && c.board === "cut"));
            assert(result.deck.cards.some((c) => c.name === step.cards[1] && c.board === "mainboard"));
            totals.swaps++;
          }
          for (const name of protectedNames)
            assert(result.deck.cards.some((c) => c.name === name && c.board === "mainboard"));
          const initial = checkEditableDeckLegalityV1({
            deck,
            lookup: createCatalogCardFactsLookupV1(catalog),
          });
          const previous = new Set(initial.violations.map((v) => v.message));
          assert.deepEqual(
            result.legality.violations.filter((v) => !previous.has(v.message)),
            [],
          );
          const stale = await invoke("PATCH", payload, 409);
          assert.equal(stale.conflict, true);
          await invoke("PATCH", { deckId, expectedRevision: 2, atomic: true, ops: planned.undo });
          const restored = await getEditableDeckV1(deckId);
          assert.deepEqual(restored.cards, deck.cards);
          totals.undone += steps.length;
        } else if (t.type === "inspect" || t.type === "hold") {
          const quote = quoteAccountCards(planAccountCards([t]), shop, binder, []);
          assert.equal(quote.rows.length, t.cards.length);
          if (t.type === "hold") {
            assert.equal(t.maxSubtotal, 20);
            assert.equal(t.quantity, 1);
            assert.equal(quote.basket.count, 1);
            assert(!quote.overLimit);
            totals.holds++;
          } else totals.reviewed++;
        } else if (t.type === "clone") {
          const src = await getEditableDeckV1(deckId);
          const copy = await invoke("clone", { deckName: t.name, revision: src.revision });
          const saved = await getEditableDeckV1(copy.deckId);
          assert.deepEqual(saved.cards, src.cards);
          assert.equal(saved.deckName, "Twin Assault");
          assert.notEqual(saved.deckId, src.deckId);
          totals.clones++;
        } else if (t.type === "create") {
          const reply = await invoke("POST", { commanderName: t.cards[0], deckName: t.name });
          assert.equal(reply.deck.cards.length, 0);
          assert.equal(reply.deck.deckName, "Goblins After Hours");
          assert.equal(reply.deck.commander.name, "Krenko, Mob Boss");
          totals.created++;
        } else if (t.type === "resultBuild") {
          const seeds = uniqueSeeds(resultPicks(memory, t));
          assert.deepEqual(
            seeds.map((c) => c.name),
            ["Pawpatch Recruit", "Diligent Zookeeper"],
          );
          const args = {
            target: 3,
            tag: memory.tag,
            picks: seeds.map(({ name, id }) => ({ name, id })),
            name: t.name,
          };
          const preview = await call(args);
          const receipt = await call({ ...args, save: preview.hash });
          const built = await getEditableDeckV1(receipt.deckId);
          assert.equal(built.commander.name, "Trostani, Selesnya's Voice");
          assert.equal(
            built.cards.reduce((n, c) => n + c.copies, 1),
            100,
          );
          for (const seed of seeds) assert(built.cards.some((c) => c.printing?.scryfallId === seed.id));
          totals.drafts++;
        } else if (t.type === "view") {
          assert.equal(t.page, "Table fit");
        } else if (t.type !== "artwork" && t.type !== "lookup") throw Error("Unexpected step " + t.type);
      }
    }
    assert.deepEqual((await getEditableDeckV1(deckId)).cards, deck.cards);
    console.log("PASS", filename, heads.map((c) => c.name).join(" and "));
  }
  console.log(totals);
})().catch((e) => {
  console.error(e.stack?.slice(0, 650));
  process.exitCode = 1;
});
