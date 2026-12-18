/* eslint-disable @typescript-eslint/no-require-imports -- This Node CommonJS harness installs fixture modules in require.cache before loading route handlers. */
// Offline replay of actual unscripted Professor interactions from web/.cache/coach-eval/open-deck.
// Run from web with node scripts/test-professor-open-decks.cjs alpha-6 beta-12 gamma-6 delta-12 epsilon-6
// To verify the precise mapping of the last proposed revision, append one
// --pair "Card out|Card in" per expected swap. The order of pairs is immaterial.
// Each proposed swap starts on its original saved deck and is confirmed, replayed
// with a stale revision and undone. Only pins the player confirmed carry forward.
require("./refresh-professor-preview-pools.cjs");
const fs = require("fs"),
  assert = require("node:assert/strict");
const root = ".cache/coach-eval/",
  dir = root + "open-deck/";
const read = (p) => JSON.parse(fs.readFileSync(p));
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
  const data = read(".cache/local-playtests/lists.json"),
    paired = read(root + "paired.json"),
    shop = read(root + "checked-shop.json").inventory,
    all = [];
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

  const totals = { turns: 0, swaps: 0, undone: 0, inspected: 0, filterProposals: 0, locks: 0 };
  let turn, prior;
  const names = [],
    expected = [];
  for (const args = process.argv.slice(2); args.length;) {
    const arg = args.shift();
    if (arg === "--prior") {
      prior=args.shift();
      assert(/^[a-z][a-z0-9]*-\d+$/.test(prior),"Use an earlier deck conversation for prior pins.");
    } else if (arg === "--turn") {
      turn=Number(args.shift());
      assert(Number.isInteger(turn)&&turn>=1, "Use --turn with a one-based turn number.");
    } else if (arg !== "--pair") names.push(arg);
    else {
      const parts = args
        .shift()
        ?.split("|")
        .map((p) => p.trim());
      assert(parts?.length === 2 && parts.every(Boolean), 'Use --pair "Card out|Card in".');
      expected.push(parts.join(" → "));
    }
  }
  assert(names.length, "Provide one or more name-index archives.");
  for (const label of names) {
    const key = label.replace(/^recall:/, "");
    const id = key.match(/^[a-z][a-z0-9]*-(\d+)$/);
    assert(id, "Provide a name-index label.");
    const filename = key + ".json";
    const records = read((label.startsWith("recall:") ? root + "open-recall/" : dir) + filename);
    assert(records.length);
    if (expected.length) {
      const target = turn===undefined ? records.at(-1) : records[turn-1];
      assert(target, "Requested turn missing from " + filename);
      const actual = (target.out.tools ?? [])
        .filter((t) => t.type === "swap")
        .map((t) => t.cards.join(" → "));
      assert.deepEqual(
        actual.sort(),
        [...expected].sort(),
        "Wrong preview for the requested swap set in " + filename,
      );
    }
    // Keep failed historical attempts for action testing. These are separate
    // assertions for the latest targeted rules retests after the fixes.
    if (label === "epsilon-6") {
      const text = records[0].out.reply;
      for (const match of [/\{7\}/, /\{T\}/, /35, 35, and 36/, /eight Myr remain/i])
        assert.match(text, match);
      assert.doesNotMatch(text, /unused|\{2\}\{R\}/i);
    } else if (label === "delta-12") {
      const text = records[0].out.reply;
      assert.match(text, /cannot cast either/i);
      assert.match(text, /before triggers are put on the stack/i);
      assert.match(records[1].out.reply, /24 damage/i);
      assert.match(records[1].out.reply, /Farewell resolves afterward/i);
    }
    const index = Number(id[1]);
    const { sample, owned } = all[index];
    testUser = "fixture-" + label;
    const cards = sample.cards.filter((c) => !c.bench);
    binder = owned.map((c, i) => ({ ...c, id: "owned" + i, customerId: testUser, storeId: "shop" }));
    const heads = cards
      .filter((c) => c.isCommander)
      .map((c) => ({
        name: c.name,
        oracleId: c.oracleId,
        colorIdentity: catalog.byOracleId.get(c.oracleId).colorIdentity,
      }));
    const deckId = "sample-" + label;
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
        throw Error("Case " + label + " " + method + ": " + res.status + " " + reply.error);
      return reply;
    };

    let revision = 1;
    const protectedNames = new Set();
    if(prior){
      assert.equal(records.length,1);
      assert.equal(Number(prior.split("-").at(-1)),index);
      const original=read(dir+prior+".json");
      const i=original.findIndex(t=>t.q===records[0].q);
      assert(i>0,"No earlier conversation matches the restored prompt");
      assert.deepEqual(original[i].locks,records[0].locks);
      for(const lock of original[i].locks){
        assert(original.slice(0,i).some(t=>t.out.tools?.some(a=>a.type==="protect"&&a.cards.includes(lock))));
        protectedNames.add(lock);
      }
    }
    for (const { out, locks } of records) {
      assert.equal(out.mode, "model");
      assert(out.reply.trim());
      totals.turns++;
      for (const lock of locks) assert(protectedNames.has(lock), "Cannot carry unconfirmed lock: " + lock);
      protectedNames.clear();
      for (const lock of locks) protectedNames.add(lock);
      const grouped = groupWorkshopActions(out.tools ?? [], [], cards);
      assert.deepEqual(grouped.rejected, []);
      for (const t of grouped.actions) {
        if (t.type === "protect") {
          for (const name of t.cards) {
            assert(cards.some((c) => c.name === name));
            if (!protectedNames.has(name)) totals.locks++;
            protectedNames.add(name);
          }
        } else if (t.type === "search") {
          assert(t.name && out.patch);
          console.log("Filter proposal", JSON.stringify(out.patch));
          totals.filterProposals++;
        } else if (t.type === "select") {
          assert(t.cards.every((name) => cards.some((c) => c.name === name)));
        } else if (t.type === "swap") {
          const steps = t.edits ?? [t],
            current = await getEditableDeckV1(deckId),
            info = await workshopEvidence(current, catalog);
          assert.equal(current.revision, revision);

          console.log("Testing", steps.map((s) => s.cards.join(" -> ")).join(", "));
          const planned = await planWorkshopEdits(
            steps,
            info,
            sample.target,
            [...protectedNames],
            (name) => workshopEvidence(current, catalog, name),
            async () => {},
          );
          if (protectedNames.size)
            await assert.rejects(
              planWorkshopEdits(
                [{ type: "swap", cards: [[...protectedNames][0], steps[0].cards[1]] }],
                info,
                sample.target,
                [...protectedNames],
                (name) => workshopEvidence(current, catalog, name),
                async () => {},
              ),
              /protected/,
            );
          const payload = { deckId, expectedRevision: revision, atomic: true, ops: planned.ops };
          const result = await invoke("PATCH", payload);
          assert.equal(result.deck.revision, revision + 1);
          assert.equal(result.rejected.length, 0);
          assert.equal(
            result.deck.cards
              .filter((c) => c.board === "mainboard")
              .reduce((n, c) => n + c.copies, heads.length),
            100,
          );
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
          await invoke("PATCH", { deckId, expectedRevision: revision + 1, atomic: true, ops: planned.undo });
          const restored = await getEditableDeckV1(deckId);
          assert.deepEqual(restored.cards, deck.cards);
          revision = restored.revision;
          totals.undone += steps.length;
        } else if (t.type === "inspect" || t.type === "hold" || t.type === "cart") {
          const quote = quoteAccountCards(planAccountCards([t]), shop, binder, []);
          assert.equal(quote.rows.length, t.cards.length);
          totals.inspected += t.cards.length;
        } else if (t.type === "lookup") {
          assert(t.cards.length && t.cards.every(name=>typeof name==="string" && name.trim()));
          console.log("Printing lookup requested", t.cards);
        } else throw Error("Unexpected step " + t.type);
      }
    }
    assert.deepEqual((await getEditableDeckV1(deckId)).cards, deck.cards);
    console.log("Actions replayed", filename, heads.map((c) => c.name).join(" and "));
  }
  console.log(totals);
})().catch((e) => {
  console.error(e.stack?.slice(0, 650));
  process.exitCode = 1;
});
