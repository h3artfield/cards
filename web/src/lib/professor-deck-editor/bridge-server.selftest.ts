import assert from "node:assert/strict";
import type { DeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import type { EditableDeckV1 } from "./types-v1";
import { catalogCandidates } from "./bridge-server";
import { workshopEvidence } from "./workshop-server";

function fixture(name: string, oracleText = "You gain 3 life.") {
  return {
    canonicalName: name,
    oracleId: name,
    oracleText,
    typeLine: "Enchantment",
    colorIdentity: ["W"],
    manaValue: 2,
    layout: "normal",
    legalities: { commander: "legal" },
  };
}

async function check() {
  const all = [
    { ...fixture("Lead", "Whenever you gain life, draw a card."), typeLine: "Legendary Creature — Rabbit" },
    fixture("Source", "Create a Treasure token."),
    fixture("Connection", "Whenever an artifact you control enters, you gain 1 life."),
    fixture("Producer"),
    { ...fixture("Relative", ""), typeLine: "Creature — Rabbit" },
    fixture("Danger", "Whenever another creature you control enters, this creature deals 2 damage to it."),
    fixture("Receiver", "Whenever you draw a card, each opponent loses 1 life."),
    fixture("Answer", "Destroy target creature."),
    fixture("Unrelated", "Creatures you control have flying."),
    { ...fixture("Wrong color"), colorIdentity: ["R"] },
    { ...fixture("Banned"), legalities: { commander: "banned" } },
    { ...fixture("Token"), layout: "token" },
    fixture("No paper"),
    fixture("Cut"),
    fixture("Bench"),
    fixture("Multiple"),
    ...Array.from({ length: 9 }, (_, i) => ({ ...fixture("A" + i), manaValue: 1, layout: "token" })),
  ];
  const catalog = {
    byOracleId: new Map(all.map((c) => [c.oracleId, c])),
    byNormalizedName: new Map(),
    paperByOracleId: new Map(all.map((c) => [c.oracleId, { paperEligible: c.oracleId !== "No paper" }])),
  } as unknown as DeckResolutionCatalog;
  function row(name: string, board = "mainboard", copies = 1) {
    return { name, oracleId: name, board, cardKey: "key-" + name, copies, isLand: false };
  }
  const deck = {
    commander: { name: "Lead", oracleId: "Lead", colorIdentity: ["W"] },
    cards: [row("Source"), row("Cut", "cut"), row("Bench", "considering"), row("Multiple", "considering", 2)],
    revision: 1,
  } as EditableDeckV1;
  const data = await workshopEvidence(deck, catalog);
  const found = data.pool.map((c) => c.name).sort();
  assert.deepEqual(found, ["Answer", "Bench", "Connection", "Producer", "Receiver"]);
  assert.equal(data.pool.find((c) => c.bench)?.key, "key-Bench");
  assert.ok(data.cards[0].roles.includes("card_draw"));
  assert.ok(!data.pool.some((c) => c.near));
  const hits = catalogCandidates(catalog, data.cards, new Set(["W"]));
  assert.deepEqual(
    hits.bridges.map((h) => h.link),
    ["artifact entry>life gain"],
  );
  assert.ok(hits.feeders.some((h) => h.c.oracleId === "Producer" && h.link === "life gain"));
  assert.ok(hits.payoffs.some((h) => h.c.oracleId === "Receiver" && h.link === "card draw"));
  assert.ok(hits.support.some((h) => h.c.oracleId === "Answer" && h.link === "Answers"));
  const enoughAnswers = [...data.cards, { ...data.pool.find((c) => c.name === "Answer")!, quantity: 9 }];
  assert.ok(
    !catalogCandidates(catalog, enoughAnswers, new Set(["W"])).support.some((h) => h.link === "Answers"),
  );
  assert.equal(catalogCandidates(catalog, data.cards, new Set(["R"])).feeders[0]?.c.oracleId, "Wrong color");
  const family = catalogCandidates(
    catalog,
    [{ ...data.cards[0], oracleText: "Rabbits you control get +1/+1." }],
    new Set(["W"]),
  );
  assert.ok(family.feeders.some((h) => h.c.oracleId === "Relative"));
  assert.ok(!family.payoffs.some((h) => h.c.oracleId === "Danger"));
  const exact = await workshopEvidence(deck, catalog, "Unrelated");
  assert.deepEqual(
    exact.pool.map((c) => c.name),
    ["Unrelated"],
  );
  assert.equal((await workshopEvidence(deck, catalog, "Banned")).pool.length, 0);
  assert.deepEqual((await workshopEvidence(deck, catalog, "", true)).pool.map((c) => c.name).sort(), found);
  console.log("Workshop catalog retrieval checks passed");
}
void check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
