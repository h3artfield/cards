/* eslint-disable @typescript-eslint/no-require-imports */
// Run with node from web. No credentials, network, model calls or Firestore.
const assert = require("node:assert/strict");
const ts = require("typescript"),
  M = require("node:module"),
  fs = require("node:fs");
const load = M._load;
let view,
  catalog,
  auth = { customerId: "owner", storeId: "s1" };
global.fetch = () => {
  throw Error("offline");
};
M._load = function (id, ...args) {
  if (id.endsWith("firebase/admin")) return { getAdminFirestore: () => null };
  if (id.endsWith("deck-editor/authorize")) return { authorizeDeckEditorV1: async () => auth };
  if (id.endsWith("professor-sol-directed-build-job-store-v1-1-1"))
    return { getSolDirectedBuildJobV111: async () => view };
  if (id.endsWith("professor-brew-catalog-runtime-v1"))
    return { getDeckResolutionCatalogRuntime: async () => catalog };
  if (id === "@/lib/api-utils")
    return {
      jsonOk: (data) => ({ status: 200, data }),
      jsonError: (msg, status) => ({ status, msg }),
      handleRouteError: (e) => {
        throw e;
      },
    };
  if (id.startsWith("@/")) id = process.cwd() + "/src/" + id.slice(2);
  return load.call(this, id, ...args);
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
const { POST } = require("./route.ts");
const store = require("@/lib/professor-deck-editor/store-v1");
const { createEditableDeckFromScratchV1 } = require("@/lib/professor-deck-editor/from-scratch-v1");
const { applyDeckEditOpsV1 } = require("@/lib/professor-deck-editor/ops-v1");
const { normalizeOracleName } = require("@/lib/deck-builder/golden-catalog/normalize-name");
const board = () => store.getEditableDeckV1("deck");
const base = { buildId: "build", reviewRevision: 1, revision: 1, cut: "Island", add: "Draw", deckId: "deck" };
const apply = (change = {}) =>
  POST({ json: async () => ({ ...base, ...change }) }, { params: Promise.resolve({ slug: "test" }) });
const rows = ["Island", "Draw", "Cut", "Next", "Red", "Banned", "Digital", "Captain", "Bench"].map(
  (name) => ({
    canonicalName: name,
    oracleId: name,
    typeLine: name === "Island" ? "Basic Land — Island" : "Creature",
    colorIdentity: [name === "Red" ? "R" : "U"],
    legalities: { commander: name === "Banned" ? "banned" : "legal" },
  }),
);
const saved = { buildId: "build", status: "complete", requestedAt: "now", atRevision: 1 };
async function reset() {
  store.__resetEditableDeckMemoryV1();
  const empty = createEditableDeckFromScratchV1({
    ...auth,
    deckId: "deck",
    storeSlug: "test",
    commander: { name: "Captain", oracleId: "Captain", colorIdentity: ["U"] },
    now: "now",
  });
  const { deck } = applyDeckEditOpsV1({
    deck: empty,
    ops: [
      { op: "addCard", board: "mainboard", name: "Island", copies: 98, oracleId: "Island" },
      { op: "addCard", board: "mainboard", name: "Cut", oracleId: "Cut" },
      { op: "addCard", board: "considering", name: "Next", oracleId: "Next" },
    ],
    now: "now",
  });
  await store.createEditableDeckIfAbsentV1({ ...deck, professorReview: saved });
  catalog = {
    byOracleId: new Map(rows.map((r) => [r.oracleId, r])),
    byNormalizedName: new Map(rows.map((r) => [normalizeOracleName(r.canonicalName), [r]])),
    paperByOracleId: new Map(rows.map((r) => [r.oracleId, { paperEligible: r.oracleId !== "Digital" }])),
  };
  view = {
    job: {
      buildId: "build",
      status: "COMPLETE",
      userId: "owner",
      storeId: "s1",
      storeSlug: "test",
      commanderOracleId: "Captain",
      userInputs: {
        sourceDeckId: "deck",
        mode: "review",
        importedCards: deck.cards.filter((c) => c.board === "mainboard"),
      },
    },
    result: {
      buildId: "build",
      status: "COMPLETE",
      suggestedSwaps: [
        { cut: "Island", add: "Draw" },
        { cut: "Cut", add: "Next" },
        ...["Banned", "Red", "Digital", "Cut", "Captain"].map((add) => ({ cut: "Island", add })),
      ],
    },
  };
}
(async () => {
  await reset();
  const initial = await board();
  for (const payload of [
    { revision: undefined },
    { revision: 0 },
    { reviewRevision: 0 },
    { buildId: "other" },
    { cut: "Cut" },
    { add: "Next" },
    ...["Banned", "Red", "Digital", "Cut", "Captain"].map((add) => ({ add })),
  ])
    assert.ok((await apply(payload)).status >= 400);
  for (const changed of [
    { storeId: "s2" },
    { userId: "someone" },
    { status: "FAILED" },
    { userInputs: { ...view.job.userInputs, sourceDeckId: "another" } },
  ]) {
    const prior = view.job;
    view.job = { ...prior, ...changed };
    assert.equal((await apply()).status, 409);
    view.job = prior;
  }
  auth = { ...auth, customerId: "visitor" };
  assert.equal((await apply()).status, 404);
  auth.customerId = "owner";
  assert.deepEqual(await board(), initial);
  const racing = await Promise.all([apply(), apply()]);
  assert.deepEqual(racing.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await board()).cards.find((c) => c.name === "Island").copies, 97);
  assert.equal((await apply({ revision: 2 })).status, 409);
  assert.equal((await apply({ revision: 2, cut: "Cut", add: "Next" })).status, 200);
  const done = await board();
  assert.equal(
    done.cards.filter((c) => c.board === "mainboard").reduce((s, c) => s + c.copies, 0),
    99,
  );
  assert.equal(done.cards.find((c) => c.name === "Cut").board, "cut");
  assert.deepEqual(done.professorReview.appliedSwapIndices, [0, 1]);
  await reset();
  const mutate = {
    deckId: "deck",
    customerId: "owner",
    expectedRevision: 1,
    ops: [{ op: "setCopies", cardKey: "o:Island", copies: 97 }],
  };
  const reviewSwap = { buildId: "build", index: 0, atRevision: 1, storeId: "s1", storeSlug: "test" };
  assert.equal(
    (
      await store.mutateEditableDeckV1({
        ...mutate,
        reviewSwap,
        ops: [...mutate.ops, { op: "removeCard", cardKey: "missing" }],
      })
    ).ok,
    false,
  );
  assert.deepEqual(await board(), initial);
  await store.recordProfessorReviewV1({
    deckId: "deck",
    review: { ...saved, buildId: "another", status: "running" },
  });
  assert.equal((await store.mutateEditableDeckV1({ ...mutate, reviewSwap })).ok, false);
  await reset();
  await store.mutateEditableDeckV1(mutate);
  assert.equal((await apply({ revision: 2 })).status, 409);
  await reset();
  view.job.userInputs.importedCards[0] = { name: "Island", copies: 94 };
  assert.equal((await apply()).status, 409);
  console.log(
    "Review apply route passed ownership, legality, revision, stale snapshot, atomic failure, replay, competing tabs and sequential swaps",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
