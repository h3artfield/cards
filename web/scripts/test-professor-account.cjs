// Run from web with node scripts/test-professor-account.cjs.
// Reads only anonymized local snapshots. No HTTP or database access.
const fs = require("node:fs"),
  path = require("node:path"),
  M = require("node:module");
const assert = require("node:assert/strict"),
  ts = require("typescript");
process.chdir(path.resolve(__dirname, ".."));
const offline = () => {
  throw Error("No external access during account tests");
};
global.fetch = offline;
require("node:net").Socket.prototype.connect = offline;
const resolve = M._resolveFilename;
M._resolveFilename = function (spec, ...args) {
  return resolve.call(
    this,
    spec.startsWith("@/") ? path.join(process.cwd(), "src", spec.slice(2)) : spec,
    ...args,
  );
};
require.extensions[".ts"] = (m, file) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    file,
  );
const {
  planAccountCards,
  binderShortfalls,
  quoteAccountCards,
  binderSearch,
} = require("../src/lib/professor-deck-editor/customer-tools");
const { checkoutRequest, validateCartForCheckout } = require("../src/lib/store-inventory/validate-cart");
const { addCartLine } = require("../src/lib/store-inventory/cart");
const { normalizeCardName: norm, playableCopy } = require("../src/lib/collection/owned-index");
const {
  fallbackInterpretation,
  validatedAccountSearch,
  accountSearchFilters,
} = require("../src/lib/store-inventory/interpret-inventory-query");
const { singleAccountSearch } = require("../src/lib/professor-deck-editor/assistant-tools");
const search = { type: "search", name: "all shards", cards: [] },
  empty = { type: "search", cards: [] },
  credit = { type: "credit", cards: [] };
assert.deepEqual(singleAccountSearch([empty, credit, search, search]), [search, credit]);
assert.deepEqual(singleAccountSearch([search, empty]), [search]);
assert.deepEqual(singleAccountSearch([credit]), [credit]);
const request = (type, cards, options = {}) => ({ type, cards, scope: "named", ...options });
const mix = planAccountCards([
  request("hold", ["A"], { quantity: 3, maxSubtotal: 12 }),
  request("cart", ["B"], { quantity: 2, maxSubtotal: 8 }),
]);
assert.deepEqual(
  mix.items.map((c) => c.quantity),
  [3, 2],
);
assert.equal(mix.maxSubtotal, 8);
assert.equal(
  planAccountCards([request("binder", [], { scope: "selection" })], ["A", "A", "B"]).items.length,
  2,
);
for (const invalid of [
  [request("cart", [])],
  [request("cart", ["A", "a"])],
  [request("cart", ["A"]), request("binder", ["B"])],
  [request("cart", ["A"], { quantity: 0 })],
  [request("hold", ["A"], { scope: "deck" })],
  [
    request(
      "cart",
      Array.from({ length: 101 }, (_, i) => "card" + i),
    ),
  ],
])
  assert.throws(() => planAccountCards(invalid));
const field = (displayName, id, qty = 1) => ({
  id,
  displayName,
  quantity: qty,
  status: "owned",
  category: "magic",
  createdAt: "2026-01-01",
  typeLine: "Creature",
  oracleText: "Flying",
  finish: "nonfoil",
  conditionEstimate: "NM",
});
const binder = [
  field("A", "a"),
  { ...field("B", "b"), needsReview: true },
  { ...field("A", "c"), category: "pokemon" },
  { ...field("A", "d"), typeLine: "Token Creature" },
  { ...field("A", "e"), status: "sold" },
];
const missing = planAccountCards([request("binder", ["A", "B"], { missing: true })]);
assert.deepEqual(
  binderShortfalls(missing, binder).map((c) => c.name),
  ["B"],
);
const filters = [
  { ...field("A", "a"), legalities: { modern: "legal" }, colorIdentity: ["W", "U", "B"] },
  {
    ...field("B", "b"),
    legalities: { modern: "banned" },
    colorIdentity: ["W", "U", "B"],
    oracleText: "Draw two cards.",
  },
];
const red = { ...field("Threat", "r"), typeLine: "Creature — Dragon", colors: ["R"], finish: "foil" };
const vocabulary = [
  red,
  { ...red, id: "g", colors: ["G"] },
  { ...red, id: "n", finish: "nonfoil" },
  { ...red, id: "price" },
  { ...red, id: "fake", typeLine: "Creature — Dragonfly" },
];
const vocabularyPool = [
  { name: "Hellkite Tyrant", types: "Creature — Dragon" },
  { name: "Dragons", types: "Card" },
  { name: "Llanowar Elves", types: "Creature — Elf Druid" },
  { name: "Nightsky Mimic", types: "Creature — Shapeshifter" },
  { name: "Dragon's Approach", types: "Sorcery" },
  { name: "Esper Sentinel", types: "Artifact Creature — Human Soldier" },
  { name: "Red Elemental Blast", types: "Instant" },
  { name: "The One Ring", types: "Legendary Artifact" },
  { name: "Mystic Remora", types: "Enchantment" },
  { name: "Foil", types: "Instant" },
];
for (const raw of [null, {}, { priceMax: 5 }, { colors: ["R"] }]) {
  const sparse = validatedAccountSearch("red foil Dragons under $5", raw, 499, vocabularyPool);
  assert.deepEqual(
    [sparse.q, sparse.typeLine, sparse.finish, sparse.selectedColors, sparse.listPriceMax],
    ["", "Dragon", "foil", ["R"], 4.99],
  );
}
for (const name of ["The One Ring", "Red Elemental Blast", "Dragon's Approach", "Esper Sentinel", "Foil"]) {
  const ordinary = validatedAccountSearch("show me " + name, undefined, null, vocabularyPool);
  assert.equal(ordinary.q, name);
  assert.equal(ordinary.selectedColors.length, 0);
  assert.equal(ordinary.typeLine, undefined);
}
const elves = validatedAccountSearch("nonfoil green elves", null, null, vocabularyPool);
assert.deepEqual([elves.typeLine, elves.finish, elves.selectedColors], ["Elf", "nonfoil", ["G"]]);
const literal = validatedAccountSearch("foil Esper Sentinel", null, null, vocabularyPool);
assert.deepEqual([literal.q, literal.selectedColors, literal.finish], ["Esper Sentinel", [], "foil"]);
const dragon = validatedAccountSearch(
  "red foil dragons under $5",
  { colors: ["R"], subtype: "Dragon", finish: "foil", priceMax: 5 },
  499,
);
assert.deepEqual(
  binderSearch(vocabulary, dragon, { r: 4.99, g: 3, n: 3, price: 5, fake: 2 }).map((c) => c.id),
  ["r"],
);
assert.deepEqual(binderSearch([{ ...red, conditionEstimate: undefined }], dragon, { r: 2 }), []);
assert.deepEqual(
  new Set(accountSearchFilters.required),
  new Set(Object.keys(accountSearchFilters.properties)),
);
const interactions = [
  { ...field("Sweep", "w"), colors: ["W"], oracleText: "Exile all creatures." },
  { ...field("Night", "b"), colors: ["B"], oracleText: "Destroy all creatures." },
  { ...field("Spot", "s"), colors: ["W"], oracleText: "Exile target creature." },
  { ...field("Stop", "u"), colors: ["U"], oracleText: "Counter target spell." },
  { ...field("Count", "c"), colors: ["U"], oracleText: "Put a +1/+1 counter on target creature." },
  { ...field("Charm", "x"), colors: [], colorIdentity: ["W", "U", "B"] },
  { ...field("Esper Sentinel", "e"), colors: ["W"], colorIdentity: ["W"] },
];
for (const [q, props, id] of [
  ["white board wipes", { colors: ["W"], tags: ["board-wipe"] }, "w"],
  ["removal", { tags: ["removal"] }, "s"],
  ["counterspells", { tags: ["counterspell"] }, "u"],
  ["Esper cards", {}, "x"],
  ["Esper Sentinel", { name: "Esper Sentinel" }, "e"],
])
  assert.deepEqual(
    binderSearch(interactions, validatedAccountSearch(q, props)).map((c) => c.id),
    [id],
  );
const shards = fallbackInterpretation("show me all the shards").patch;
assert.equal(binderSearch(filters, shards).length, 2);
assert.equal(binderSearch(filters, { ...shards, format: "modern" }).length, 1);
assert.equal(
  binderSearch(filters, { ...shards, baseSemantic: { ...shards.baseSemantic, keywordsAny: ["Flying"] } })
    .length,
  1,
);
assert.equal(binderSearch(filters, { ...shards, listPriceMax: 1 }, { a: 1, b: 2 }).length, 1);
assert.equal(binderSearch(filters, { ...shards, listPriceMax: 1 }, {}).length, 0);
const stock = (id, price, quantity = 3) => ({
  inventoryItemId: id,
  listPrice: price,
  quantity,
  cartEligible: true,
  onlineQty: quantity,
});
const offers = { A: stock("a", 1), B: stock("b", 3) };
assert(quoteAccountCards(mix, offers, binder, []).overLimit);
const original = quoteAccountCards(mix, offers, binder, [{ ...offers.A, quantity: 1 }]);
assert.deepEqual(
  quoteAccountCards(mix, offers, binder, [{ ...offers.A, quantity: 1, unitPrice: 0.25 }]).stalePrices,
  ["A"],
);
assert.equal(original.basket.price, 8);
assert(!original.overLimit);
assert.equal(original.basket.covered, 1);
assert.equal(quoteAccountCards(missing, offers, binder, []).basket.price, 3);
console.log(
  "PASS account grouped quantities, user selection, mixed actions, caps, identity, price, keyword and format filters",
);
if (!process.argv.includes("--snapshots")) process.exit(0);
const cohorts = JSON.parse(fs.readFileSync(".cache/coach-eval/paired.json", "utf8"));
const previous = JSON.parse(fs.readFileSync(".cache/coach-eval/current-shop.json", "utf8")).inventory;
const stockByName = JSON.parse(fs.readFileSync(".cache/coach-eval/checked-shop.json", "utf8")).inventory;
const live = Object.values(stockByName).flatMap((r) => r.shelfCopies);
// Only substitute checkout ids for the local server validation. Eligibility,
// quantities, prices and printings are all from the verified store snapshot.
const inventory = live.map((r, i) => ({
  id: r.inventoryItemId,
  displayName: r.name,
  quantity: r.quantity,
  source: "manual",
  listPrice: r.listPrice,
  shopifyListing: { variantId: "test-" + i },
}));
const counters = {
  privateRows: 0,
  decks: 0,
  withheld: 0,
  quoted: 0,
  connectedCartChecks: 0,
  alreadyCovered: 0,
  priceTests: 0,
  existingCartTests: 0,
  stockRows: live.length,
  eligible: live.filter((i) => i.cartEligible).length,
};
const names = Object.keys(stockByName);
for (const name of Object.keys(previous)) {
  const query = planAccountCards([request("cart", [name])]);
  const savedQuote = quoteAccountCards(query, previous, [], []);
  if (!previous[name].cartEligible && !previous[name].shelfCopies.some((s) => s.cartEligible)) {
    assert.equal(savedQuote.basket.count, 0);
    counters.withheld++;
  }
}
for (const cohort of cohorts) {
  const items = cohort.cards.map((c, i) => ({ ...c, id: "row" + i }));
  counters.privateRows += items.length;
  counters.decks += cohort.decks.length;
  for (const name of names) {
    const qty = items
      .filter((c) => playableCopy(c) && norm(c.displayName) === norm(name))
      .reduce((s, c) => s + (c.quantity || 1), 0);
    const q = planAccountCards([request("hold", [name], { missing: true })]);
    const { basket, rows } = quoteAccountCards(q, stockByName, items, []);
    counters.quoted++;
    assert.equal(rows[0].owned, qty);
    assert.equal(binderShortfalls(q, items).length, qty ? 0 : 1);
    if (qty) counters.alreadyCovered++;
    const available = stockByName[name].shelfCopies.filter(
      (s) => s.cartEligible && s.listPrice > 0 && s.quantity > 0 && s.onlineQty != null,
    );
    assert.equal(basket.count, qty || !available.length ? 0 : 1);
    if (!basket.count) continue;
    const lines = basket.items.reduce(addCartLine, []);
    const expected = Math.min(...available.map((s) => s.listPrice));
    assert.equal(basket.price, Math.round(expected * 100) / 100);
    const req = checkoutRequest(
      lines.map((c) => ({
        inventoryItemId: c.inventoryItemId,
        quantity: c.quantity,
        expectedPriceCents: Math.round(c.unitPrice * 100),
      })),
    );
    assert(req);
    const validated = validateCartForCheckout(req, inventory);
    assert.equal(validated.rejected.length, 0);
    assert.equal(validated.subtotal, basket.price);
    const conflict = validateCartForCheckout(
      req,
      inventory,
      new Map(lines.map((c) => [c.inventoryItemId, c.maxQuantity])),
    );
    assert.equal(conflict.lines.length, 0);
    counters.connectedCartChecks++;
    assert.equal(quoteAccountCards(q, stockByName, items, lines).basket.count, 0);
    counters.existingCartTests++;
    assert(quoteAccountCards({ ...q, maxSubtotal: basket.price - 0.01 }, stockByName, items, []).overLimit);
    counters.priceTests++;
  }
}
console.log(
  "PASS anonymized snapshots, simulated checkout and competing reservation",
  JSON.stringify(counters),
);
