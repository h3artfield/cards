// Run with the offline readiness runner. Exercise the real rubric, handler,
// transaction fallback, and deck shelf projection with an isolated catalog.
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import type { EditableDeckV1 } from "../src/lib/professor-deck-editor/types-v1";
function fixture(path: string, exports: unknown) {
  const filename = require.resolve(path);
  require.cache[filename] = { id: filename, filename, loaded: true, exports } as NodeJS.Module;
}
const base = "../src/app/api/store/[slug]/professor/deck-editor/";
let customerId = "owner",
  storeId = "shop",
  ban = false;
const commander = { name: "Fynn, the Fangbearer", oracleId: "fynn", colorIdentity: ["G"] };
const deck = {
  deckId: "key",
  customerId,
  storeId,
  storeSlug: "demo",
  revision: 4,
  commander,
  baselineCards: [],
  cards: [
    { oracleId: "forest", name: "Forest", isLand: true, copies: 99, board: "mainboard", cardKey: "forest" },
    { oracleId: "cut", name: "Ancient Tomb", copies: 1, board: "cut", cardKey: "old" },
  ],
} as unknown as EditableDeckV1;
fixture("../src/lib/firebase/admin", { getAdminFirestore: () => null });
fixture(base + "authorize", { authorizeDeckEditorV1: async () => ({ customerId, storeId }) });
fixture("../src/lib/professor-deck-editor/bulletins-server", {
  professorBulletins: async () => ({
    rows: ban
      ? [{ format: "Commander", type: "ban", publishedAt: "2020-01-01", cardName: commander.name }]
      : [],
  }),
});
const byOracleId = new Map(
  [commander, deck.cards[0]].map((c) => [
    c.oracleId,
    {
      oracleId: c.oracleId,
      canonicalName: c.name,
      oracleText: "",
      typeLine: c === commander ? "Legendary Creature" : "Basic Land",
      colorIdentity: ["G"],
      legalities: { commander: "legal" },
    },
  ]),
);
fixture("../src/lib/deck-synthesis/professor-brew-catalog-runtime-v1", {
  getDeckResolutionCatalogRuntime: async () => ({ byOracleId }),
});
async function run() {
  const { POST } = await import("../src/app/api/store/[slug]/professor/deck-editor/measured-bracket/route");
  const store = await import("../src/lib/professor-deck-editor/store-v1");
  const { deckListEntryFromHandDeckV1: shelf } =
    await import("../src/lib/professor-deck-editor/deck-list-v1");
  await store.createEditableDeckIfAbsentV1(deck);
  const check = (atRevision = 4, deckId = "key") =>
    POST(
      new NextRequest("https://example.test/?deckId=" + deckId, {
        method: "POST",
        body: JSON.stringify({ bracket: 5, atRevision }),
      }),
      { params: Promise.resolve({ slug: "demo" }) },
    );
  customerId = "other";
  assert.equal((await check()).status, 404);
  customerId = "owner";
  storeId = "another";
  assert.equal((await check()).status, 404);
  storeId = "shop";
  assert.equal((await check(3)).status, 409);
  ban = true;
  assert.equal((await check()).status, 422);
  ban = false;
  assert.equal(shelf((await store.getEditableDeckV1("key"))!).checkedBracket, null);
  const res = await check();
  const data = await res.json();
  assert.equal(res.status, 200, data.error);
  assert.equal(data.measuredBracket.bracket, 2);
  assert.equal(data.measuredBracket.verified, true);
  const current = (await store.getEditableDeckV1("key"))!;
  assert.equal(current.revision, 4);
  assert.equal(shelf(current).checkedBracket, 2);
  assert.equal(shelf({ ...current, revision: 5 }).checkedBracket, null);
  assert.equal(
    shelf({ ...current, measuredBracket: { ...current.measuredBracket!, verified: false } }).checkedBracket,
    null,
  );
  await store.createEditableDeckIfAbsentV1({
    ...deck,
    deckId: "short",
    cards: [{ ...deck.cards[0], copies: 98 }],
  });
  assert.equal((await check(4, "short")).status, 422);
  console.log(
    "PASS saved bracket recomputation, customer and shop scope, revisions, bans, incomplete list and stamp expiry",
  );
}
void run();
