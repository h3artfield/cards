import { firstBuy } from "../src/lib/professor-deck-editor/first-buy";
import assert from "node:assert/strict";
import type { Piece } from "../src/lib/professor-deck-editor/workshop";
import type { CollectionCard } from "../src/lib/types";
import type { CustomerDeckListEntryV1 } from "../src/lib/professor-deck-editor/deck-list-v1";
import {
  deckBridge,
  planCart,
  planMissingCart,
  readDeckCommand,
  namedCards,
} from "../src/lib/professor-deck-editor/deck-bridge";
import { buildOwnedCardIndex, rosterOwnership } from "../src/lib/collection/owned-index";
import { answerBinder } from "../src/lib/collection/binder-professor";
function card(name: string, quantity = 1, typeLine = "Artifact", isCommander = false): Piece {
  return {
    name,
    quantity,
    key: name,
    oracleId: name,
    typeLine,
    land: typeLine.includes("Land"),
    oracleText: "",
    roles: [],
    mv: null,
    isCommander,
  };
}
const cards = [
  card("Yuriko, the Tiger's Shadow", 1, "Legendary Creature — Human Ninja", true),
  card("Island", 6, "Basic Land — Island"),
  card("Sol Ring"),
  card("Baleful Strix", 1, "Artifact Creature — Bird"),
  card("Commit // Memory", 1, "Instant // Sorcery"),
];
const cmd = (s: string, chosen = cards.slice(1, 3)) => readDeckCommand(s, cards, chosen);
const checks = [
  ["Add all to collection", "binder"],
  ["Add 3 copies of Island to my binder", "binder"],
  ["Add my entire deck to my binder", "binder"],
  ["Save Yuriko, the Tiger’s Shadow to my collection", "binder"],
  ["Remove one Sol Ring from my collection", "removeBinder"],
  ["Take two copies of Island out of my binder", "removeBinder"],
  ["Select all lands", "select"],
  ["Select all creatures", "select"],
  ["Select all nonlands", "select"],
  ["Select Sol Ring and Baleful Strix", "select"],
  ["Select my commander", "select"],
  ["Highlight Commit", "select"],
  ["Purchase all in-stock cards", "cart"],
  ["Add missing cards to my cart", "cart"],
  ["Buy this deck", "cart"],
  ["Buy the selected cards", "cart"],
  ["Buy Sol Ring", "cart"],
  ["Clone this deck", "clone"],
  ["Duplicate my deck as Ninjas", "clone"],
  ["Copy it", "clone"],
  ["Bench selected", "bench"],
  ["Cut the selected cards", "cut"],
  ["Add them to my collection", "binder"],
  ["Add my missing cards to the binder", "binder"],
];
for (const [q, k] of checks) {
  const result = cmd(q);
  assert(result && typeof result !== "string" && result.type === k, q);
}
for (const q of [
  "Don't buy this deck",
  "Can I buy Sol Ring?",
  "What is Sol Ring worth?",
  "Swap Sol Ring for Arcane Signet",
  "Explain how Yuriko wins",
  "I might remove Sol Ring from the binder",
  "How many copies of Island do I own?",
  "Add Sol Ring and Unknown Card to my collection",
  "Buy all except Sol Ring",
  "Remove my whole deck from my collection",
  "Delete selected from my binder",
]) {
  const result = cmd(q, []);
  assert(!result || typeof result === "string", q);
}
assert.deepEqual(namedCards("Yuriko, the Tiger's Shadow and Commit", cards), [cards[0].name, cards[4].name]);
assert.equal((cmd(checks[1][0]) as { quantity: number }).quantity, 3);
assert((cmd("Add missing cards to my cart") as { missing: boolean }).missing);
const held = (i: number, id: string, quantity = 1) =>
  ({
    id,
    oracleId: cards[i].name,
    displayName: cards[i].name,
    quantity,
    typeLine: cards[i].typeLine,
    status: "owned",
  }) as CollectionCard;
const binder = [
  held(1, "1", 2),
  held(1, "2"),
  held(2, "3"),
  { ...held(1, "4", 4), status: "sold" } as CollectionCard,
  { ...held(1, "5", 6), category: "pokemon" } as CollectionCard,
];
const item = (id: string, quantity: number, listPrice: number) => ({
  inventoryItemId: id,
  scryfallId: id,
  quantity,
  listPrice,
  onlineQty: quantity,
  cartEligible: true,
});
const a = item("a", 2, 0.75),
  b = item("b", 3, 0.35),
  c = item("c", 4, 0.25);
const inventory = {
  Island: { ...a, shelfCopies: [a, b, { ...c, cartEligible: false }] },
  [cards[0].name]: item("leader", 1, 4),
  "Sol Ring": item("ring", 1, 2),
};
const missing = rosterOwnership(
  cards.map((c) => ({ ...c, copies: c.quantity })),
  buildOwnedCardIndex(binder.filter((c) => c.category !== "pokemon")),
)!.missing;
const purchase = planMissingCart(missing, inventory, []);
assert.deepEqual(
  purchase.items.map((line) => [line.inventoryItemId, line.quantity]),
  [
    ["leader", 1],
    ["b", 3],
  ],
);
assert.equal(purchase.price, 5.05);
assert.equal(purchase.unavailable, 2);
const repeat = planMissingCart(missing, inventory, purchase.items);
assert.equal(repeat.count, 0);
assert.equal(repeat.covered, 4);
const split = planMissingCart([{ name: "Island", copies: 7 }], inventory, []);
assert.equal(split.count, 5);
assert.equal(split.unavailable, 2);
assert.equal(planMissingCart([], inventory, []).count, 0);
assert.equal(planMissingCart(missing, {}, []).unavailable, 6);
const rows = deckBridge(cards, binder, inventory, {}, {}, []);
assert.equal(rows[1].owned, 3);
assert.equal(planCart(rows).count, 7);
assert.equal(planCart(rows).price, 8.55);
assert.equal(planCart(rows, true).count, 4);
assert.equal(planCart(rows, true).price, 5.05);
assert.equal(planCart(rows, true).unavailable, 2);
const partial = deckBridge(cards, binder, inventory, {}, {}, [
  { ...b, maxQuantity: 3, unitPrice: 0.35, quantity: 1, name: "Island" },
]);
assert.equal(planCart(partial, true).count, 3);
assert.equal(planCart(partial, true).covered, 1);
assert.equal(
  planCart(deckBridge(cards, binder, inventory, { Island: { scryfallId: "a" } }, {}, [])).count,
  4,
);
assert.equal(
  planCart(deckBridge(cards, binder, inventory, { Island: { scryfallId: "none" } }, {}, [])).count,
  2,
);

assert.match(firstBuy("What should I buy first under $25?", rows, true)!, /Yuriko/);
assert.match(firstBuy("What should I buy first under $4?", rows, true)!, /Island/);
assert.match(firstBuy("Which card should I buy first up to $4?", rows, true)!, /Yuriko/);
assert.match(firstBuy("What should I buy first under $0.35?", rows, true)!, /None/);
assert.equal(firstBuy("Which card should I buy first in foil?", rows, true), null);
assert.match(
  firstBuy(
    "What should I buy first?",
    rows.map((r) => ({ ...r, owned: 10 })),
    true,
  )!,
  /covers every slot/,
);
assert.match(firstBuy("What should I buy first?", rows, false)!, /need your binder/);
const maker = { ...card("Makers"), oracleText: "Create two 1/1 green Saproling creature tokens." };
const payoff = { ...card("Outlet"), oracleText: "Sacrifice another creature: You gain 1 life." };
const linked = deckBridge(
  [maker, payoff, card("Unrelated")],
  [{ ...held(2, "outlet"), oracleId: "Outlet", displayName: "Outlet" }],
  { Makers: item("makers", 1, 5), Unrelated: item("other", 1, 1) },
  {},
  {},
  [],
);
const advice = firstBuy("What should I buy first?", linked, true)!;
assert.match(advice, /Makers/);
assert.match(advice, /Outlet/);
const decks = [
  {
    deckName: "Ninjas",
    commanderName: cards[0].name,
    href: "/x",
    roster: [
      { name: "Island", copies: 99 },
      { name: cards[0].name, copies: 1 },
    ],
  },
] as CustomerDeckListEntryV1[];
const ask = (q: string) =>
  answerBinder(q, binder.slice(0, 3), decks, { "1": 0.5, "2": 1, "3": 2 }, new Set(["1"]));
assert.equal(ask("Which deck is closest?").links[0].label, "Ninjas · 3 / 100 (3%)");
assert.deepEqual(ask("Show duplicates").matches, ["1", "2"]);
assert.match(ask("Value of selected cards").message, /\$1\.00/);
assert.equal(ask("Most valuable cards").matches[0], "3");
console.log(
  "PASS 35 command cases, named split cards, ownership, printing allocation, cart caps and binder comparisons",
);
