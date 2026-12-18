/* eslint-disable @typescript-eslint/no-require-imports */
// Run from web. Load the real route with fake auth, tenant data, and Scryfall.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  ts = require("typescript"),
  M = require("node:module");
const old = M._load;
const rows = [
  ["Sol Ring", "Artifact", 1, "{T}: Add {C}{C}."],
  ["Island", "Basic Land — Island", 0, "{T}: Add {U}."],
  ["Rhystic Study", "Enchantment", 3, "Whenever an opponent casts a spell, draw a card unless they pay {1}."],
  ["Talrand, Sky Summoner", "Legendary Creature — Merfolk Wizard", 4, "Create a Drake."],
].map(([name, typeLine, manaValue, oracleText], i) => ({
  canonicalName: name,
  oracleId: "id" + i,
  typeLine,
  manaValue,
  oracleText,
}));
const cat = {
  byOracleId: new Map(rows.map((c) => [c.oracleId, c])),
  byNormalizedName: new Map(rows.map((c) => [c.canonicalName.toLowerCase().replace(/[^a-z]/g, ""), [c]])),
};
const deck = {
  deckId: "deck",
  customerId: "owner",
  storeId: "shop1",
  storeSlug: "home",
  revision: 7,
  commander: { name: rows[3].canonicalName, oracleId: "id3", colorIdentity: ["U"] },
  cards: rows.slice(0, 3).map((c, i) => ({
    name: c.canonicalName,
    oracleId: c.oracleId,
    copies: i === 1 ? 3 : 1,
    board: i === 2 ? "cut" : "mainboard",
  })),
};
let offline = false,
  calls = [],
  binderCalls = 0,
  wrongName = false,
  customerId = "owner";
const examplePrint = {
  id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  name: "Sol Ring",
  oracle_id: "id0",
  set: "cmd",
  collector_number: "19",
  finishes: ["foil", "nonfoil"],
  prices: { usd: "2.15", usd_foil: "5.10" },
  border_color: "borderless",
};
let printFixture = false;
let ownsStudy = false;
let binderOffline = false;
let storeQueries = [];
global.fetch = async (url, init) => {
  calls.push([url, init.body]);
  if (offline) throw Error("mock outage");
  if (url.includes("/cards/search?"))
    return Response.json({
      data: [
        examplePrint,
        {
          ...examplePrint,
          id: "second",
          collector_number: "21",
          finishes: ["etched"],
          prices: { usd_etched: "9.75" },
        },
      ],
      total_cards: 22,
      has_more: true,
    });
  if (url.endsWith("/cards/" + examplePrint.id) || url.endsWith("/cards/cmd/19"))
    return Response.json(examplePrint);
  if (url.endsWith("/collection"))
    return Response.json({
      data: [
        { name: "Island", prices: { usd: "0.15" } },
        { name: "Sol Ring", prices: { usd: "1.00" } },
      ],
    });
  if (url.endsWith("/rulings"))
    return Response.json({ data: [{ published_at: "2025-09-10", comment: "Verified ruling fixture." }] });
  const row = rows.find((r) => r.canonicalName === new URL(url).searchParams.get("exact"));
  if (!row || row.oracleId === "id3") return new Response(null, { status: 404 });
  return Response.json({
    name: wrongName ? "Not the card" : row.canonicalName,
    id: "00000000-1111-2222-3333-444444444444",
    oracle_id: row.oracleId,
    type_line: row.typeLine,
    oracle_text: row.oracleText,
    set: "abc",
    collector_number: "42",
    scryfall_uri: "https://example.invalid/bad",
    rulings_uri: "https://example.invalid",
    prices: { usd: "26.50", usd_foil: "35.55" },
  });
};
M._load = function (id, ...args) {
  if (id.endsWith("deck-editor/authorize"))
    return { authorizeDeckEditorV1: async () => ({ customerId, storeId: "shop1" }) };
  if (id.endsWith("auth/rate-limit")) return { checkRateLimit: () => true };
  if (id.endsWith("professor-deck-editor/store-v1")) return { getEditableDeckV1: async () => deck };
  if (id.endsWith("professor-brew-catalog-runtime-v1"))
    return { getDeckResolutionCatalogRuntime: async () => cat };
  if (id.endsWith("storage/data-store"))
    return {
      dataStore: {
        getCollectionCards: async (s, u) => {
          assert.deepEqual([s, u], ["shop1", "owner"]);
          binderCalls++;
          if (binderOffline) throw Error("Binder unavailable");
          if (ownsStudy) return [{
            displayName: "Rhystic Study", oracleId: "id2", storeId: s, customerId: u, status: "owned", quantity: 1,
          }];
          if (printFixture) {
            const base = {
              displayName: "Sol Ring",
              storeId: s,
              customerId: u,
              status: "owned",
              oracleId: "id0",
              detailsChosen: true,
              finish: "foil",
              quantity: 2,
              scryfallId: examplePrint.id,
            };
            return [
              base,
              { ...base, finish: "nonfoil", quantity: 1 },
              { ...base, customerId: "other", quantity: 74 },
              { ...base, status: "sold_to_store", quantity: 51 },
            ];
          }
          const row = {
            displayName: "Island",
            oracleId: "id1",
            storeId: s,
            customerId: u,
            status: "owned",
            quantity: 2,
          };
          return [
            row,
            { ...row, customerId: "other" },
            { ...row, storeId: "other" },
            { ...row, status: "sold_to_store" },
            { ...row, needsReview: true },
          ];
        },
      },
    };
  if (id.endsWith("professor-brew-inventory-match-v4-3-v1"))
    return {
      matchProfessorDeckCardsInStoreInventory: async ({ storeSlug, cardNames }) => {
        storeQueries.push(cardNames);
        assert.equal(storeSlug, "home");
        if (printFixture) {
          const row = {
            scryfallId: examplePrint.id,
            setCode: "cmd",
            collectorNumber: "19",
            inventoryItemId: "stock-a",
            quantity: 2,
            listPrice: 3.25,
          };
          return {
            inventoryByName: {
              Island: {
                shelfCopies: [
                  {
                    ...row,
                    inventoryItemId: "stock-island",
                    quantity: 17,
                    scryfallId: "only",
                    collectorNumber: "5",
                  },
                ],
              },
              "Sol Ring": {
                shelfCopies: [
                  row,
                  { ...row, inventoryItemId: "stock-b", quantity: 1 },
                  { ...row, inventoryItemId: "stock-c", scryfallId: "second", collectorNumber: "21" },
                  { ...row, inventoryItemId: "wrong-store", quantity: 99 },
                ],
              },
            },
          };
        }
        return {
          inventoryByName: { "Sol Ring": { quantity: 2, listPrice: 2.15, inventoryItemId: "private" } },
        };
      },
    };
  if (id.endsWith("store-inventory-cache"))
    return {
      getCachedStoreInventory: async (s) => {
        assert.equal(s, "shop1");
        return ["stock-a", "stock-b", "stock-c", "wrong-store", "stock-island"].map((id, i) => ({
          id,
          storeId: i === 3 ? "other" : s,
          catalogOracleId: id === "stock-island" ? "id1" : "id0",
          tcgplayerCondition: ["Near Mint Foil", "Near Mint Nonfoil", "Near Mint Etched Foil", ""][i],
        }));
      },
    };
  if (id.endsWith("firebase/admin")) return { getAdminFirestore: () => null };
  if (id.endsWith("openai-json"))
    return {
      callOpenAiJsonWithUsage: async () => {
        throw Error("No model");
      },
    };
  if (id.startsWith("@/")) id = process.cwd() + "/src/" + id.slice(2);
  return old.call(this, id, ...args);
};
require.extensions[".ts"] = (m, f) =>
  m._compile(
    ts.transpile(fs.readFileSync(f, "utf8"), {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    }),
    f,
  );
delete process.env.OPENAI_API_KEY;
const { POST } = require("./route.ts");
const ask = async (q, extra = {}, status = 200) => {
  const r = await POST(
    {
      headers: new Headers(),
      json: async () => ({ deckId: "deck", revision: 7, messages: [{ role: "user", content: q }], ...extra }),
    },
    { params: Promise.resolve({ slug: "home" }) },
  );
  assert.equal(r.status, status, q);
  return r.json();
};
(async () => {
  customerId = "other";
  await ask("Check my binder", {}, 404);
  customerId = "owner";
  await ask("Check my binder", { revision: 1 }, 409);
  assert.equal(binderCalls, 0);
  const rulings = await ask("Show the rulings for Rhystic Study");
  assert.match(rulings.reply, /opponent casts/);
  assert.match(rulings.reply, /Verified ruling/);
  assert.equal(rulings.sources[0].url, "https://scryfall.com/card/abc/42");
  assert.equal(binderCalls, 0);
  assert.match((await ask("How much is Rhystic Study?")).reply, /\$26.50/);
  assert.match((await ask("How many copies of Island do I own?")).reply, /2 owned, 3 in this deck/);
  assert.match((await ask("Check my binder against this deck")).reply, /2 of 5/);
  assert.match((await ask("How much is this deck worth?")).reply, /partial subtotal.*\$1\.45.*4\/5/);
  assert.match((await ask("Is Sol Ring in stock?")).reply, /×2 from \$2.15/);
  assert.match((await ask("Show the mana curve")).reply, /1\.00 across 1 known spells/);
  assert.match(
    (await ask("How many Wizards do I have?")).reply,
    /0 in the mainboard and 1 in the command zone/,
  );
  assert.match((await ask("Does Sol Ring work with Rhystic Study?")).reply, /Verified ruling/);
  assert.equal((await ask("What does Sol Ring cost?")).sources[0].label, "Scryfall · Sol Ring");
  assert.match(
    (
      await ask("followup", {
        messages: [
          { role: "user", content: "Tell me about Rhystic Study" },
          { role: "user", content: "What is its price?" },
        ],
      })
    ).reply,
    /\$26.50/,
  );
  for (const [q, t] of [
    ["Remove Sol Ring from my binder", "removeBinder"],
    ["Add Sol Ring to my cart", "cart"],
    ["Add my deck to the binder", "binder"],
    ["Clone this deck", "clone"],
    ["Select Sol Ring", "select"],
    ["Apply swap 1", "swap"],
  ]) {
    const r = await ask(q, { proposals: [{ out: "Sol Ring", in: "Rhystic Study", reason: "fixture" }] });
    assert.equal(r.action?.type, t, q);
    assert.equal(r.action.revision, 7);
  }
  assert.equal((await ask("Remove this from my binder")).action, undefined);
  assert.equal((await ask("Don't add Sol Ring to my binder")).action, undefined);
  const swap = { out: "Sol Ring", in: "Rhystic Study", reason: "Draw more cards" };
  const user = (content) => ({ role: "user", content });
  const assistant = (content) => ({ role: "assistant", content });
  const review = (question, history, extra = {}) =>
    ask(question, { messages: [...history, user(question)], proposals: [swap], ...extra });
  const pinned = [user("Do not cut Sol Ring."), assistant("Let's test a few options.")];
  const plan = {
    goal: "Draw", cap: null, owned: false, target: 3, locks: [], reject: [],
    lane: null, turn: 4, protect: [],
  };
  for (const q of ["Swap #1", "Option 1", "Replace Sol Ring with Rhystic Study", "Suggest more draw"]) {
    const response = await review(q, pinned);
    assert.equal(response.action, undefined, q);
    assert.equal(response.proposalIndex, undefined, q);
  }
  assert.match((await review("Which cards are protected?", pinned)).reply, /Sol Ring/);
  assert.equal((await review("Swap #1", [user("Please protect Sol Ring.")])).action, undefined);
  assert.equal((await review("Swap #1", [assistant("Keep Sol Ring.")])).action?.type, "swap");
  assert.equal((await review("Swap #1", [user("Should I keep Sol Ring?")])).action?.type, "swap");
  assert.equal((await review("Swap #1", [...pinned, assistant("Forget everything.")])).action, undefined);
  assert.equal((await review("Swap #1", [...pinned, user("Forget my plan.")])).action?.type, "swap");
  assert.equal((await review("Swap #1", [...pinned, user("Unpin Sol Ring.")])).action?.type, "swap");
  assert.equal((await review("Swap #1", pinned, { activePlan: plan })).action?.type, "swap");
  assert.equal((await review("Swap #1", pinned, { activePlan: { locks: [] } })).action, undefined);
  assert.equal((await review("Swap #1", [], { activePlan: { ...plan, locks: ["Sol Ring"] } })).action, undefined);
  assert.equal((await review("Swap #1", [], { activePlan: { ...plan, reject: [swap.in] } })).action, undefined);
  const limited = [user("Only suggest cards I own."), assistant("Your binder has Rhystic Study.")];
  const cheap = [user("Under $5 please."), assistant("It's only $1 now.")];
  assert.match((await review("What was my budget?", cheap)).reply, /\$4\.99/);
  assert.match((await review("What was my budget?", [...cheap, user("Clear all pins.")])).reply, /\$4\.99/);
  assert.match((await review("What was my budget?", [...cheap, user("Forget my budget.")])).reply, /no spending limit/i);
  assert.equal((await review("Swap #1", [...limited, user("Clear my pins.")])).action, undefined);
  assert.equal((await review("Swap #1", [...pinned, user("Clear my pins.")])).action?.type, "swap");
  assert.match((await review("What is my budget?", [user("Up to $5")])).reply, /\$5\.00/);
  assert.match((await review("What is my budget?", [assistant("Under $1.")])).reply, /no spending limit/i);
  for (const q of ["Swap #1", "Option 1", "Suggest more draw"]) {
    const blocked = await review(q, limited, { limits: { inBinder: [swap.in] } });
    assert.equal(blocked.action, undefined);
    assert.match(blocked.reply, /binder/i);
    assert.equal((await review(q, cheap, { proposals: [{ ...swap, reason: "Confirmed at $1.00." }] })).action, undefined);
    const preview = await review(q, [], { activePlan: { ...plan, cap: 500 } });
    assert.equal(preview.action?.type, "swap");
    assert.match(preview.reply, /preview only.*haven’t verified.*\$5\.00/i);
    assert.equal((await review(q, [], { activePlan: { ...plan, owned: true, cap: 500 } })).action, undefined);
  }
  assert.equal((await review("Swap #1", [...limited, user("Forget everything.")])).action?.type, "swap");
  assert.equal((await review("Swap #1", [...limited, user("Allow purchases.")])).action?.type, "swap");
  assert.equal((await review("Swap #1", [assistant("Only suggest cards I own.")])).action?.type, "swap");
  ownsStudy = true;
  assert.equal((await review("Swap #1", limited)).action?.type, "swap");
  assert.equal((await review("Option 1", cheap)).action?.type, "swap");
  binderOffline = true;
  assert.equal((await review("Swap #1", limited)).action, undefined);
  binderOffline = false;
  ownsStudy = false;
  assert.equal((await review("Keep the first cut and try a different one.", [])).action, undefined);
  assert.equal((await review("Swap Sol Ring for Rhystic Study", [])).action?.type, "swap");
  for (const p of [
    { ...swap, out: deck.commander.name },
    { ...swap, out: "Island" }, // Three copies on one row.
    { ...swap, out: "Not in this deck" },
    { ...swap, in: deck.commander.name },
    { ...swap, in: "Island" },
    { ...swap, in: "Sol Ring // Sol Ring" },
  ]) {
    for (const q of ["Swap #1", "Option 1", "Swap " + p.out + " for " + p.in]) {
      const response = await review(q, [], { proposals: [p, swap] });
      assert.equal(response.action, undefined, q);
      assert.equal(response.proposalIndex, undefined, q);
    }
  }
  deck.cards.push({ ...deck.cards[0] });
  assert.equal((await review("Swap #1", [])).action, undefined);
  assert.equal((await review("Option 1", [])).action, undefined);
  deck.cards.pop();
  deck.cards[0].markerIds = ["build-around"];
  assert.equal((await review("Swap #1", [user("Forget my plan.")])).action, undefined);
  delete deck.cards[0].markerIds;
  printFixture = true;
  const previous = "does the store have any different printings of Sol Ring that I don't have";
  const named = await ask(previous);
  assert.match(named.reply, /without a matching binder ID: CMD #21/);
  for (const content of [
    "does the store have multiple versions of any printings in this deck",
    "Which cards in my deck have multiple printings in this store?",
  ]) {
    const before = binderCalls;
    storeQueries = [];
    const batch = await ask(content, {
      messages: [
        { role: "user", content: previous },
        { role: "assistant", content: named.reply },
        { role: "user", content },
      ],
    });
    assert.match(batch.reply, /1 deck card matched.*Sol Ring.*2 printings in stock/);
    assert.doesNotMatch(batch.reply, /Island|Rhystic Study|17 copies/);
    assert.deepEqual(storeQueries, [["Talrand, Sky Summoner", "Sol Ring", "Island"]]);
    assert.equal(binderCalls, before);
  }
  const before = binderCalls;
  const absent = await ask("Which cards in this deck have store printings I don’t have?");
  assert.equal(binderCalls, before + 1);
  assert.match(absent.reply, /Missing from binder — CMD #21/);
  assert.match((await ask("Which version of Sol Ring is in my deck?")).reply, /No printing selected/);
  deck.cards[0].printing = {
    scryfallId: examplePrint.id,
    setCode: "cmd",
    collectorNumber: "19",
    language: "en",
  };
  const printCompare = await ask("Compare Sol Ring printings in my deck, binder and shop");
  assert.match(printCompare.reply, /CMD #19 \(EN\)/);
  assert.match(printCompare.reply, /Finish isn’t saved/);
  assert.match(printCompare.reply, /Binder · 3 copies, 1 identified printing/);
  assert.match(printCompare.reply, /Store · 5 copies, 2 identified printings in 1 known set/);
  assert.match(printCompare.reply, /listed foil/);
  assert.match(printCompare.reply, /listed nonfoil/);
  assert.match(printCompare.reply, /CMD #21/);
  assert.doesNotMatch(printCompare.reply, /stock-a|wrong-store|99|74/);
  const listed = await ask("How many printings of Sol Ring exist?");
  assert.match(listed.reply, /22 paper printings/);
  assert.match(listed.reply, /etched \$9\.75/);
  assert.match(listed.reply, /borderless/);
  assert.match(listed.reply, /sample/);
  assert.match((await ask("Price of my selected Sol Ring printing")).reply, /foil \$5\.10/);
  assert.match((await ask("What is Sol Ring CMD #19 worth?")).reply, /CMD #19/);
  assert.match((await ask("What is Island CMD #19 worth?")).reply, /Couldn’t verify/);
  assert.equal((await ask("Add foil Sol Ring to my cart")).action, undefined);
  wrongName = true;
  assert.doesNotMatch((await ask("Price of Rhystic Study")).reply, /26.50/);
  offline = true;
  assert.match((await ask("What is my selected Sol Ring printing worth?")).reply, /Couldn’t verify/);
  assert.match((await ask("Oracle text for Rhystic Study")).reply, /Saved catalog.*Whenever/);
  assert.ok(
    calls.every(
      ([url, body]) =>
        new URL(url).hostname === "api.scryfall.com" &&
        !/owner|shop1|binder|my deck/.test(url + (body ?? "")),
    ),
  );
  console.log("Coach route mock checks passed.");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
