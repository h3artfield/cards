import assert from "node:assert/strict";
import type { Piece } from "../src/lib/professor-deck-editor/workshop";
import type { Neighbor } from "../src/lib/semantic-visualization/atlas-types";
import {
  readAtlas,
  deckDots,
  districtLabels,
  fitCard,
  compareNeighbors,
  readPair,
  difference,
} from "../src/lib/semantic-visualization/atlas-compare";
import { observed } from "../src/lib/semantic-visualization/observed";
const piece = (name: string, oracleText: string): Piece => ({
  name,
  oracleId: name,
  key: name,
  typeLine: "Creature",
  oracleText,
  roles: [],
  mv: 2,
  land: false,
  isCommander: false,
  quantity: 1,
});
const candidate = (name: string, text: string): Neighbor => ({
  name,
  id: name,
  text,
  type: "Creature",
  mv: 2,
  cost: "{2}",
  colors: ["G"],
  common: [],
  roles: [],
  actions: [],
  distance: 0.134,
});
const atlas = readAtlas({
  metrics: true,
  rows: [
    ["A", "Forest", 1000, 0, 0, 8],
    ["B", "Island", 500, 100, -300, 8],
    ["C", "Mountain", 500, 200, -300, 3],
  ],
});
const lands = ["Forest", "Island", "Mountain", "Unknown"].map((name) => ({
  ...piece(name, ""),
  quantity: 8,
  land: true,
}));
const deck = deckDots(atlas, lands);
assert.equal(deck.size, 3);
assert.equal(atlas.byId.get("C")?.z, -0.3);
assert.deepEqual(districtLabels(atlas.byId, deck), [{ label: "Lands", ids: ["A", "B"] }]);
const from = candidate(
  "A",
  "Whenever another nontoken Elf you control enters, create a token that's a copy of it.",
);
const to = candidate(
  "B",
  "Whenever another nontoken Elf you control enters, create a 1/1 green Elf creature token.",
);
assert.equal(fitCard(to, ["G"], true), "In deck");
assert.equal(fitCard(to, ["G"], false), "Within colors");
assert.equal(fitCard(to, ["R"], false), "Outside colors");
assert.equal(fitCard({ ...to, legal: false }, ["G"], false), "Not Commander legal");
assert.match(readPair(from, to), /Both trigger when another nontoken Elf/);
assert.match(difference(from, to), /makes a copy/);
assert.match(
  difference(from, candidate("C", "Whenever a creature an opponent controls enters this turn, draw a card.")),
  /opponent/,
);
assert.match(
  difference(
    candidate("First", "It deals X damage, where X is the number of Dragons you control."),
    candidate("Second", "It deals X damage, where X is the number of lands you control."),
  ),
  /Dragons you control to lands you control/,
);
const maker = piece("Maker", "Create two 1/1 green Saproling creature tokens.");
const rest = [
  piece("Outlet", "Sacrifice another creature: You gain 1 life."),
  piece("Forge", "Sacrifice an artifact: Add {R}."),
];
const impact = compareNeighbors([maker, ...rest], maker, [
  candidate("Treasure", "Create a Treasure token."),
  candidate("Extra", "Sacrifice a Treasure: Draw a card."),
]).get("Treasure");
assert.deepEqual(impact, { gained: ["Forge"], lost: ["Outlet"], kept: [] });
assert.ok(observed.every((s) => !s.caveat.includes("Forge · ")));
console.log(
  "PASS atlas placement, cluster counts, color and legality checks, trigger comparison and changed links",
);
