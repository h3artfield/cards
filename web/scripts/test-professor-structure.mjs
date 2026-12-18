// node scripts/test-professor-structure.mjs — real route and scoring, isolated persistence.
import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
const require = createRequire(import.meta.url);
const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    return next(name.startsWith("@/") ? fileURLToPath(new URL(name.slice(2), src)) : name, context);
  },
});
require.extensions[".ts"] = (mod, file) =>
  mod._compile(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    file,
  );
globalThis.fetch = async () => {
  throw Error("Unexpected network request");
};
function mock(name, exports) {
  const id = require.resolve(fileURLToPath(new URL(name, src)));
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
const scope = { customerId: "reader", storeSlug: "test", storeId: "test-id" };
const card = (id, name, typeLine, oracleText, extra = {}) => ({
  oracleId: id,
  canonicalName: name,
  typeLine,
  oracleText,
  manaValue: 2,
  legalities: { commander: "legal" },
  colorIdentity: ["G"],
  games: ["paper"],
  ...extra,
});
const cards = [
  card("a", "Alpha", "Legendary Creature — Elf", "Partner", { manaCost: "{G}" }),
  card("b", "Beta", "Legendary Creature — Elf", "Partner"),
  card("c", "Forest", "Basic Land — Forest", "{T}: Add {G}.", { manaValue: 0, producedMana: ["G"] }),
  card("d", "Test the Path", "Sorcery", "Draw a card."),
  card("e", "Unused", "Instant", "", { colorIdentity: ["U"] }),
];
const byId = new Map(cards.map((c) => [c.oracleId, c]));
let calls = 0,
  queries = 0;
const db = {
  getAll: async (...ids) => {
    calls++;
    assert.ok(ids.length <= 100);
    return ids.map((id) => ({ data: () => byId.get(id) }));
  },
  collection: () => ({
    doc: (id) => id,
    where(field, op, names) {
      queries++;
      assert.equal(field, "normalizedName");
      assert.equal(op, "in");
      assert.ok(names.length <= 30);
      return {
        limit: () => ({
          get: async () => ({ docs: names.includes("forest") ? [{ data: () => cards[2] }] : [] }),
        }),
      };
    },
  }),
};
mock("lib/firebase/admin", { getAdminFirestore: () => db });
mock("lib/api-utils", {
  jsonOk: (x) => Response.json(x),
  jsonError: (_, status) => Response.json({}, { status }),
  handleRouteError: (e) => {
    throw e;
  },
});
let auth = scope;
mock("app/api/store/[slug]/professor/deck-editor/authorize", { authorizeDeckEditorV1: () => auth });
const commander = { name: "Alpha", oracleId: "a", colorIdentity: ["G"] };
const row = (id, copies = 1, board = "mainboard") => ({
  board,
  cardKey: id,
  copies,
  name: byId.get(id).canonicalName,
  oracleId: id,
  isBasicLand: id === "c",
});
const initial = {
  ...scope,
  deckId: "reader_hand-test",
  buildId: null,
  commander,
  revision: 0,
  baselineCards: [],
  cards: [row("c", 98), row("d"), row("e", 1, "considering")],
};
let deck = initial;
mock("lib/professor-deck-editor/store-v1", { getEditableDeckV1: () => deck });
const buildId = "xyz";
let saved = { ...scope, id: "reader_xyz", buildId };
mock("lib/customer-saved-decks/customer-saved-deck-store", { getCustomerSavedDeck: () => saved });
let jobs = 0;
const job = { ...scope, userId: "reader", buildId, commanderName: "Alpha", bracket: 3 };
mock("lib/deck-synthesis/professor-sol-directed-build-job-store-v1-1-1", {
  getSolDirectedBuildJobV111: () => {
    jobs++;
    return {
      job,
      result: {
        commander,
        status: "COMPLETE",
        constructedDeck: {
          lands: [{ name: "Forest", copies: 98 }],
          nonlands: [{ name: cards[3].canonicalName, oracleId: "d" }],
        },
      },
    };
  },
});
const { GET } = require("@/app/api/store/[slug]/decks/structure/route");
const { diagnose } = require("@/lib/professor-deck-editor/workshop");
const { rosterFromEditableDeck } = require("@/lib/professor-deck-editor/deck-list-v1");
function expected(d) {
  return diagnose(
    rosterFromEditableDeck(d).map((r) => {
      const c = byId.get(r.oracleId);
      return {
        name: r.name,
        oracleId: r.oracleId,
        quantity: r.copies,
        land: c.typeLine.includes("Land"),
        roles: [],
        isCommander: ["a", "b"].includes(r.oracleId),
        oracleText: c.oracleText,
        typeLine: c.typeLine,
        mv: c.manaValue,
        manaCost: c.manaCost,
        produces: c.producedMana ?? [],
      };
    }),
    3,
    null,
  ).score;
}
const call = (source = "hand", deckId = initial.deckId) =>
  GET(
    { nextUrl: { searchParams: new URLSearchParams({ source, deckId }) } },
    { params: Promise.resolve({ slug: "test" }) },
  );
const get = async (...args) => {
  const res = await call(...args);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  return res.json();
};
auth = { error: new Response("", { status: 401 }) };
assert.equal((await call()).status, 401);
auth = scope;
assert.equal((await call("x")).status, 400);
assert.equal((await call("hand", "x/y")).status, 400);
assert.equal((await call("professor")).status, 404);
for (const field of ["customerId", "storeSlug", "storeId", "deckId"]) {
  deck = { ...initial, [field]: "other" };
  assert.equal((await call()).status, 404);
}
deck = { ...initial, cards: [row("c", 98)] };
assert.equal((await get()).score, null);
assert.equal(calls, 0);
deck = initial;
const target = expected(deck);
assert.ok(Number.isFinite(target));
for (const r of await Promise.all([get(), get(), get()])) assert.equal(r.score, target);
assert.equal(calls, 1);
deck = {
  ...initial,
  partner: { name: "Beta", oracleId: "b", colorIdentity: ["G"] },
  cards: [row("c", 97), row("d")],
};
assert.deepEqual(
  rosterFromEditableDeck(deck).map((r) => r.copies),
  [1, 1, 97, 1],
);
assert.equal((await get()).score, expected(deck));
assert.equal(calls, 2);
deck = { ...initial, cards: [row("c", 98), row("e")] };
assert.equal((await get()).score, null);
deck = { ...initial, cards: [row("c", 98), { ...row("d"), name: "Unknown", oracleId: "missing" }] };
assert.equal((await get()).score, null);
deck = { ...initial, deckId: saved.id, buildId };
assert.equal((await get("professor", saved.id)).score, target);
assert.equal(jobs, 0);
deck = null;
saved.customerId = "other";
assert.equal((await call("professor", saved.id)).status, 404);
assert.equal(jobs, 0);
saved.customerId = scope.customerId;
job.storeId = "other";
assert.equal((await call("professor", saved.id)).status, 404);
job.storeId = scope.storeId;
const sealed = await get("professor", saved.id);
assert.equal(sealed.score, target);
assert.equal(sealed.libraryCount, 99);
assert.deepEqual(
  sealed.roster.map((r) => r.copies),
  [1, 1, 98],
);
assert.equal(queries, 2);
// One bounded batch even with 100 distinct IDs. Verify a different curve,
// interaction and mana supply against diagnose, independent of the tiny fixture.
const full = Array.from({ length: 99 }, (_, i) => {
  const id = "fixture-" + i;
  const c =
    i < 37
      ? card(id, "Woods " + i, "Land", "{T}: Add {G}.", { manaValue: 0, producedMana: ["G"] })
      : card(id, "Spell " + i, "Instant", i < 48 ? "Draw a card." : "Destroy target artifact.", {
          manaValue: (i % 5) + 1,
          manaCost: "{G}",
        });
  byId.set(id, c);
  return row(id);
});
deck = { ...initial, cards: full };
const before = calls;
const score = (await get()).score;
assert.equal(score, expected(deck));
assert.notEqual(score, target);
assert.equal(calls, before + 1);
assert.equal(queries, 2);
console.log(
  "Structure matches Workshop",
  target,
  "— scope, cache, edits, partners, unresolved, illegal and sealed builds passed",
);
