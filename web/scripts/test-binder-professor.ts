import assert from "node:assert/strict";
import { answerBinder, type BinderContext } from "../src/lib/collection/binder-professor";
import type { CustomerDeckListEntryV1 as Deck } from "../src/lib/professor-deck-editor/deck-list-v1";
import type { CollectionCard } from "../src/lib/types";

const card = (id: string, displayName: string, quantity: number, foil = false) =>
  ({ id, displayName, quantity, status: "owned", finish: foil ? "foil" : "nonfoil" }) as CollectionCard;
const binder = [
  card("a", "Island", 3),
  card("b", "Mountain", 1),
  card("c", "Mountain", 1, true),
  card("d", "Forest", 1, true),
  { ...card("e", "Forest", 2, true), needsReview: true },
];
function deck(deckName: string, name: string): Deck {
  return { key: deckName, deckName, href: "/" + deckName, roster: [{ name, copies: 100 }] } as Deck;
}
const decks = [deck("Grove", "Forest"), deck("Tide", "Island"), deck("Ember", "Mountain")];
const ask = (q: string, previous?: BinderContext, lists = decks, cards = binder) =>
  answerBinder(q, cards, lists, { c: 2, d: 4 }, new Set(["d"]), previous);

const closest = ask("Which deck am I closest to completing?");
assert.equal(closest.links[0].href, "/Tide");
const first = ask("Which cards are missing from that one?", closest.context);
assert.deepEqual(first.missing, [{ name: "Island", copies: 97 }]);
assert.deepEqual(first.matches, []);
const second = ask("What is my second closest deck?", first.context);
assert.deepEqual(
  second.links.map((link) => link.href),
  ["/Ember"],
);
assert.match(ask("How many cards am I still missing?", second.context).message, /98 more copies/);
assert.equal(ask("What about the first?", second.context).links[0].href, "/Tide");
assert.equal(ask("And the next one?", second.context).links[0].href, "/Grove");
assert.equal(ask("What is missing from Grove?").links[0].href, "/Grove");
assert.equal(ask("What is missing from that one?").links.length, 0);
assert.equal(ask("What about the fourth one?", second.context).links.length, 0);
assert.equal(ask("Which cards are missing?", second.context, decks.slice(0, 2)).links.length, 0);
assert.equal(
  ask("Which cards are missing?", second.context, decks, [card("z", "Mountain", 100)]).missing?.length,
  0,
);

const duplicates = ask("Show duplicates");
const foils = ask("Which of those are foil?", duplicates.context);
assert.deepEqual(duplicates.matches, ["a", "b", "c"]);
assert.deepEqual(foils.matches, ["c"]);
assert.match(ask("What are they worth?", foils.context).message, /\$2\.00 estimated/);
assert.deepEqual(ask("Value of selected cards", foils.context).matches, ["d"]);
assert.deepEqual(ask("Show foils", foils.context).matches, ["c", "d"]);
assert.equal(ask("Which decks use those?", foils.context).links[0].href, "/Ember");
assert.deepEqual(ask("Which of those are foil?", duplicates.context, decks, binder.slice(3)).matches, []);
assert.deepEqual(ask("What are they worth?", { rowIds: [] }).matches, []);
assert.deepEqual(ask("Which cards am I missing?", foils.context).matches, []);
console.log(
  "PASS binder follow-ups, references, complete missing counts, stale lists and scoped row selection",
);
