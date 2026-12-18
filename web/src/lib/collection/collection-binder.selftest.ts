import { binderTypes, matchesBinderType } from "./binder-card-type";
import { browseHidesDeckGaps, missingDeckCards } from "./collection-deck-gaps";
import assert from "node:assert/strict";
import {
  cardMatchesCollectionGame,
  collectionDecklistText,
  defaultBinderMode,
  filterBinderCards,
  isCollectionCommander,
  pickDeckCommander,
} from "./collection-binder";
import { parseCollectionGame } from "./collection-game";
import { binderPriceGap } from "./collection-finish";
import { buildOwnedCardIndex, deckOwnershipPercent } from "./owned-index";
import type { CollectionCard } from "../types";

function card(partial: Partial<CollectionCard> & { id: string; displayName: string }): CollectionCard {
  return {
    storeId: "s",
    customerId: "c",
    frontImageUrl: "https://example.test/card.jpg",
    itemType: "raw",
    status: "owned",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

assert.equal(parseCollectionGame("pokemon"), "pokemon");
assert.equal(parseCollectionGame("nope"), "magic");

const atra = card({
  id: "1",
  displayName: "Atraxa, Praetors' Voice",
  category: "magic",
  typeLine: "Legendary Creature — Phyrexian Angel Horror",
  canBeCommander: true,
  setName: "Commander 2016",
  quantity: 1,
  createdAt: "2026-01-02T00:00:00.000Z",
});
const bolt = card({
  id: "2",
  displayName: "Lightning Bolt",
  category: "magic",
  typeLine: "Instant",
  setName: "Limited Edition Alpha",
  quantity: 3,
  createdAt: "2026-01-03T00:00:00.000Z",
});
const pika = card({
  id: "3",
  displayName: "Pikachu",
  category: "pokemon",
  createdAt: "2026-01-04T00:00:00.000Z",
});
const review = card({
  id: "4",
  displayName: "Black Lotus",
  category: "magic",
  needsReview: true,
  visionJson: {
    importCandidates: [{ scryfallId: "x", name: "Black Lotus", setCode: "lea", collectorNumber: "1" }],
  },
});

assert.equal(isCollectionCommander(atra), true);
assert.equal(isCollectionCommander(bolt), false);
assert.equal(
  isCollectionCommander(
    card({
      id: "teferi",
      displayName: "Teferi, Hero of Dominaria",
      typeLine: "Legendary Planeswalker — Teferi",
      canBeCommander: false,
    }),
  ),
  false,
);
assert.equal(
  isCollectionCommander(
    card({
      id: "fow",
      displayName: "Force of Will",
      typeLine: "Instant",
      canBeCommander: false,
    }),
  ),
  false,
);
assert.equal(cardMatchesCollectionGame(pika, "pokemon"), true);
assert.equal(cardMatchesCollectionGame(pika, "magic"), false);
assert.equal(cardMatchesCollectionGame(bolt, "magic"), true);

const magicView = filterBinderCards([atra, bolt, pika, review], {
  game: "magic",
  sort: "name",
});
assert.deepEqual(
  magicView.map((row) => row.displayName),
  ["Atraxa, Praetors' Voice", "Black Lotus", "Lightning Bolt"],
);

const commanders = filterBinderCards([atra, bolt], {
  game: "magic",
  filter: "commanders",
});
assert.equal(commanders.length, 1);
assert.equal(commanders[0]?.id, "1");

const red = filterBinderCards(
  [card({ ...bolt, colors: ["R"], colorIdentity: ["R"] }), card({ ...atra, colors: ["W", "U", "B", "G"], colorIdentity: ["W", "U", "B", "G"] })],
  { game: "magic", browse: { colors: ["R"], colorMode: "exact" } },
);
assert.deepEqual(red.map((row) => row.id), ["2"]);

assert.equal(defaultBinderMode([review, atra]), "import");
assert.equal(defaultBinderMode([atra, bolt]), "view");
assert.equal(defaultBinderMode([]), "import");

assert.equal(pickDeckCommander([bolt, atra])?.id, "1");
assert.equal(
  collectionDecklistText([atra, bolt], atra.id),
  "3 Lightning Bolt",
);

const owned = buildOwnedCardIndex([bolt]);
assert.equal(
  deckOwnershipPercent(
    [{ name: "Lightning Bolt" }, { name: "Atraxa, Praetors' Voice" }, { name: "Island" }],
    owned,
  ),
  33,
);
assert.equal(deckOwnershipPercent([], owned), null);
const ownedByOracle = buildOwnedCardIndex([
  card({
    id: "9",
    displayName: "Captain Sisay",
    oracleId: "sisay-oracle",
    category: "magic",
  }),
]);
assert.equal(
  deckOwnershipPercent(
    [
      { name: "Sisay, Weatherlight Captain", oracleId: "sisay-oracle" },
      { name: "Sol Ring" },
    ],
    ownedByOracle,
  ),
  50,
);

assert.equal(binderPriceGap({}), "Needs condition and finish");
assert.equal(binderPriceGap({ finish: "foil" }), "Needs a condition");
assert.equal(binderPriceGap({ conditionEstimate: "NM" }), "Needs a finish");
assert.equal(binderPriceGap({ conditionEstimate: "NM", finish: "nonfoil" }), null);

const priced = filterBinderCards(
  [card({ ...bolt, finish: "foil", oracleText: "Draw a card." })],
  { game: "magic", browse: { finish: "nonfoil" } },
);
assert.equal(priced.length, 0);
const roles = filterBinderCards(
  [card({ ...bolt, oracleText: "Draw a card." })],
  { game: "magic", browse: { rolesAny: ["draw"] } },
);
assert.equal(roles.length, 1);

const token = card({ id: "5", displayName: "Thopter", typeLine: "Token Artifact Creature — Thopter" });
const walker = card({ id: "6", displayName: "Teferi", typeLine: "Legendary Planeswalker — Teferi", canBeCommander: false });
const sentinel = card({ id: "7", displayName: "Esper Sentinel", typeLine: "Artifact Creature — Human Soldier" });
const cardsByType = [review, token, walker, sentinel, bolt, atra];
assert.deepEqual(binderTypes(atra), ["Commander", "Creature"]);
assert.deepEqual(binderTypes(token), ["Token", "Creature", "Artifact"]);
assert.deepEqual(binderTypes(walker), ["Planeswalker"]);
assert.deepEqual(binderTypes(review), ["Unknown"]);
assert.deepEqual(binderTypes({ typeLine: "Legendary Land — Island" }), ["Land"]);
assert.deepEqual(binderTypes({ typeLine: "Battle — Siege // Creature — Dragon" }), ["Battle", "Creature"]);
assert.deepEqual(binderTypes({ typeLine: "Kindred Instant — Shapeshifter" }), ["Instant", "Kindred"]);
assert.equal(matchesBinderType({ typeLine: "Creature — Land Wurm" }, ["Land"]), false);
assert.equal(matchesBinderType({ typeLine: "Instant // Land" }, ["Land"]), true);
const byType = (typesAny: string[]) => filterBinderCards(cardsByType, {
  game: "magic", sort: "type", browse: { typesAny },
}).map((c) => c.id);
assert.deepEqual(byType([]), ["1", "7", "2", "6", "5", "4"]);
assert.deepEqual(byType(["Commander"]), ["1"]);
assert.deepEqual(byType(["Planeswalker", "Token"]), ["6", "5"]);
assert.deepEqual(byType(["Creature", "Artifact"]), ["1", "7", "5"]);
assert.deepEqual(byType(["Unknown"]), ["4"]);
assert.equal(browseHidesDeckGaps({ typesAny: ["Creature"] }), false);
const missingByType = missingDeckCards({
  roster: cardsByType.map((c) => ({
    name: c.displayName, cardKey: c.id, oracleId: null, typeLine: c.typeLine,
    canBeCommander: c.canBeCommander,
  })),
  owned: buildOwnedCardIndex([sentinel]), query: "", typesAny: ["Creature", "Planeswalker"], sortByType: true,
});
assert.deepEqual(missingByType.map((r) => r.cardKey), ["1", "6", "5"]);
console.log("PASS  collection binder types, deck gaps, game filters and commander selection");
