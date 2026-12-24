import { applyDeckEditOpsV1 } from "../src/lib/professor-deck-editor/ops-v1";
import { editableCardsFromConstructedDeckV1 } from "../src/lib/professor-deck-editor/from-build-v1";
import assert from "node:assert/strict";
import { inOrder, pileId, readArrangement, reposition } from "../src/components/professor/deck-editor/pile-order";
import {
  fanEntries,
  livePieces,
  cardType,
  cardTypes,
  cardSubtypes,
  groupLibrary,
  copies,
  shuffleLibrary,
  fullDeckList,
} from "../src/components/professor/deck-editor/visual-library";
import type { DeckEditorDeck } from "../src/components/professor/deck-editor/types";
import { jobsOf, type Piece } from "../src/lib/professor-deck-editor/workshop";
import "../src/lib/professor-deck-editor/from-scratch-v1.selftest";

const deck = {
  commander: { name: "Lead", oracleId: "lead" },
  partner: { name: "Partner", oracleId: "second" },
  cards: [
    { name: "Forest", cardKey: "o:basic", board: "mainboard", copies: 95, isLand: true },
    {
      name: "Automaton",
      cardKey: "o:robot",
      board: "mainboard",
      copies: 1,
      display: { typeLine: "Artifact Creature — Construct", manaValue: 2 },
    },
    {
      name: "Modal",
      cardKey: "o:modal",
      board: "mainboard",
      copies: 1,
      display: { typeLine: "Sorcery // Land", manaValue: 3 },
    },
    { name: "Unresolved", cardKey: "n:unresolved", board: "mainboard", copies: 1 },
    { name: "Out", cardKey: "n:out", board: "cut", copies: 1 },
    { name: "Maybe", cardKey: "n:maybe", board: "considering", copies: 1 },
  ],
} as unknown as DeckEditorDeck;
const evidence = [
  {
    key: "o:modal",
    quantity: 5,
    land: true,
    flexLand: true,
    oracleText: "Draw two cards.",
    roles: ["card_draw"],
  },
] as Piece[];
const cards = livePieces(deck, evidence);
assert.equal(copies(cards), 100);
assert.equal(cards.filter((c) => c.isCommander).length, 2);
assert.deepEqual(cards.slice(2).map(cardType), ["Lands", "Creatures", "Sorceries", "Other"]);
assert.deepEqual(cardTypes(cards.find((c) => c.name === "Automaton")!), ["Creatures", "Artifacts"]);
assert.deepEqual(cardSubtypes(cards.find((c) => c.name === "Automaton")!), ["Construct"]);
for (const group of ["Type", "Mana value", "Role", "All cards", "Type and Tag", "Subtype"] as const) {
  for (const alphabetical of [true, false]) {
    const piles = groupLibrary(cards, group, alphabetical, "", jobsOf, undefined, undefined, {
      tagsOf: (card) => (card.name === "Modal" ? ["Draw"] : []),
      tagOrder: ["Draw"],
    });
    const unique = new Set(piles.flatMap(([, list]) => list.map((c) => c.key)));
    assert.equal(unique.size, 4);
    if (group === "Type" || group === "Type and Tag") {
      assert.ok(piles.find(([label]) => label === "Creatures")?.[1].some((c) => c.name === "Automaton"));
      assert.ok(piles.find(([label]) => label === "Artifacts")?.[1].some((c) => c.name === "Automaton"));
    } else if (group !== "Subtype") {
      assert.equal(copies(piles.flatMap(([, list]) => list)), 98);
    }
    if (group === "Subtype") {
      assert.ok(piles.find(([label]) => label === "Construct")?.[1].some((c) => c.name === "Automaton"));
    }
    if (group === "Type and Tag") {
      assert.ok(piles.find(([label]) => label === "Draw")?.[1].some((c) => c.name === "Modal"));
    }
    assert.equal(groupLibrary(cards, group, alphabetical, "draw", jobsOf)[0][1][0].name, "Modal");
  }
}
const bag = shuffleLibrary(cards, () => 0.5);
assert.equal(bag.length, 98);
assert.ok(bag.every((c) => !c.isCommander));
assert.equal(bag.filter((c) => c.name === "Forest").length, 95);
assert.equal(bag.filter((c) => c.name === "Modal").length, 1);
assert.equal(copies(cards), 100);
assert.equal(
  fullDeckList(deck),
  ["1 Lead", "1 Partner", "1 Automaton", "95 Forest", "1 Modal", "1 Unresolved"].join("\n"),
);
console.log("Visual deck checks passed");

const lands = editableCardsFromConstructedDeckV1({
  constructedDeck: {
    lands: [
      { name: "Forest", copies: 6 },
      { name: "Forest", copies: 2 },
    ],
  } as unknown as Parameters<typeof editableCardsFromConstructedDeckV1>[0]["constructedDeck"],
});
assert.equal(lands.length, 1);
assert.equal(lands[0].copies, 8);
const revise = (key: string, copies: number) =>
  applyDeckEditOpsV1({
    deck: { ...deck, revision: 0 },
    ops: [{ op: "setCopies", cardKey: key, copies }],
    now: "2026-12-16T12:00:00Z",
  });
assert.equal(revise("o:basic", 96).deck.cards[0].copies, 96);
assert.equal(revise("o:robot", 2).rejected.length, 1);

const forests=bag.filter(c=>c.name==="Forest");
assert.equal(fanEntries(forests.slice(0,7),true,true).length,7);
assert.equal(fanEntries(cards,true,false).length,100);
assert.equal(fanEntries(cards,false,false).length,cards.length);

// Arrange visible slots without changing the deck, even during a filtered search.
const all = ["a", "hidden", "b", "c"];
const arranged = reposition(all, ["a", "b", "c"], "a", "c");
assert.deepEqual(arranged, ["b", "hidden", "c", "a"]);
assert.deepEqual(reposition(arranged!, ["b", "c", "a"], "a", "b"), all);
assert.equal(reposition(all, all, "a", "a"), null);
assert.equal(reposition(all, all, "a", "deleted"), null);
assert.equal(pileId("Type", "Creatures"), pileId("Type and Tag", "Creatures"));
assert.notEqual(pileId("Type", "Creatures"), pileId("Artist", "Creatures"));
const orderSaved = readArrangement(JSON.stringify({active:true, base:"mana", piles:{main:arranged}}));
const afterEdit = ["a", "b", "new"].map(key => ({key}));
assert.deepEqual(inOrder(afterEdit, orderSaved?.piles.main).map(c => c.key), ["b", "a", "new"]);
assert.deepEqual(afterEdit.map(c => c.key), ["a", "b", "new"]);
assert.equal(readArrangement("{"), null);
