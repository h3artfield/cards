import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { deckLinks, deckMapHref, mapDeckPoints, readMapDeck } from "../src/lib/semantic-visualization/deck-links";

import { inventoryOverlayForStore } from "../src/lib/semantic-visualization/inventory-overlay";
import type { InventoryItem } from "../src/lib/types";

const stock: InventoryItem = {
  id: "first", storeId: "demo", displayName: "Clue maker", category: "magic", source: "manual",
  acquiredAt: "2026-01-01", catalogOracleId: "oracle", quantityOnHand: 4, quantityReserved: 2,
};
const overlay = inventoryOverlayForStore([
  stock,
  { ...stock, id: "held", quantityReserved: 4 },
  { ...stock, id: "wrong-shop", storeId: "other" },
  { ...stock, id: "wrong-game", category: "pokemon" },
  { ...stock, id: "another-printing", quantityReserved: 3 },
], "demo", "demo");
assert.equal(overlay.oracle.totalQty, 3);
assert.deepEqual(overlay.oracle.items.map((i) => i.inventoryItemId), ["first", "another-printing"]);
assert.equal(overlay.oracle.items[0].name, "Clue maker");

const card = (name: string, oracleText = "", typeLine = "Creature") => ({ name, oracleText, typeLine });
const cards = [
  card("Makers", "Create two 1/1 green Saproling creature tokens."),
  card("Outlet", "Sacrifice another creature: You gain 1 life."),
  card("Reaper", "Whenever a creature dies, draw a card."),
  card("Health", "Whenever you gain life, draw a card."),
  card("Scholar", "Whenever you draw your second card each turn, scry 1."),
  card("Treasure", "Create a Treasure token."),
  card("Forge", "Sacrifice an artifact: Add {R}."),
  card("Cantrip", "Draw a card.", "Instant"),
  card("Caster", "Whenever you cast an instant or sorcery spell, scry 1."),
  card("Forest", "", "Basic Land — Forest"),
  card("Farmer", "Search your library for a basic land card, put it onto the battlefield, then shuffle."),
  card("Harvest", "Landfall — Whenever a land enters under your control, scry 2."),
  card("Sprout", "Put a +1/+1 counter on target creature."),
  card("Grow", "Proliferate."),
  card("Loot", "Discard a card: Draw a card."),
  card("Mad", "Madness {R}"),
  card("Blank"), card(" makers "), card(" "), card("Opponent", "Target opponent may draw a card."),
];
const links = deckLinks(cards);
for (const [source, target] of [
  ["Makers", "Outlet"], ["Outlet", "Reaper"], ["Outlet", "Health"], ["Reaper", "Scholar"],
  ["Treasure", "Forge"], ["Cantrip", "Caster"], ["Cantrip", "Scholar"], ["Farmer", "Harvest"],
  ["Sprout", "Grow"], ["Loot", "Mad"],
]) {
  assert.ok(links.some(({ from, to }) => from === source && to === target), source + " → " + target);
}
assert.equal(links.length, new Set(links.map(({ from, to }) => JSON.stringify([from, to]))).size);
assert.deepEqual(links, deckLinks([...cards].reverse()));
assert.ok(links.every(({ from, to, reason, strength }, i) =>
  from !== to && reason.length && strength > 0 && strength <= (links[i - 1]?.strength ?? 1)));
assert.ok(!links.some(({ from, to }) => ["Opponent", "Blank", "Forest"].includes(from) || to === "Makers"));
assert.deepEqual(deckLinks([card("A", "Whenever you gain life, scry 1."), card("B", "Whenever you gain life, scry 2.")]), []);
assert.deepEqual(deckLinks([card("A", "Create a Food token."), card("B", "Sacrifice a Treasure: Scry 1.")]), []);
const matched = mapDeckPoints([card("Fire"), card("Traveler’s Coin"), card("Missing")], [
  { oracleId: "1", name: "Fire // Ice" }, { oracleId: "2", name: "Traveler's Coin" },
]);
assert.equal(matched.get("Fire")?.oracleId, "1");
assert.equal(matched.get("Traveler’s Coin")?.oracleId, "2");
assert.equal(matched.size, 2);

const samples = ["Tatyova, Benthic Druid", "Purphoros, God of the Forge", "Scute Swarm", "Rampant Growth",
  "Solemn Simulacrum", "Young Pyromancer", "Evolving Wilds", "Moraug, Fury of Akoum", "Avenger of Zendikar"];
const indexFile = join(__dirname, "../data/milestones/mechanical-space/semantic-oracle-snapshot-v1/index.jsonl");
const snapshot = readFileSync(indexFile, "utf8").trim().split(/\r?\n/).flatMap((line) => {
  const row = JSON.parse(line);
  return samples.includes(row.name) ? [row] : [];
});
assert.equal(snapshot.length, samples.length);
const oracleLinks = deckLinks(snapshot);
for (const source of ["Rampant Growth", "Solemn Simulacrum", "Evolving Wilds"]) {
  for (const target of ["Scute Swarm", "Tatyova, Benthic Druid", "Moraug, Fury of Akoum", "Avenger of Zendikar"]) {
    assert.ok(oracleLinks.some(({ from, to }) => from === source && to === target), source + " → " + target);
  }
}
for (const source of ["Young Pyromancer", "Scute Swarm", "Avenger of Zendikar"]) {
  assert.ok(oracleLinks.some(({from, to}) => from === source && to === "Purphoros, God of the Forge"), source);
}
assert.deepEqual(deckLinks([card("Token", "Create a 1/1 Rat creature token."), card("Foe", "Whenever a creature an opponent controls enters, draw a card.")]), []);
console.log("Oracle sample passed", snapshot.length, "cards,", oracleLinks.length, "directed links");
const globalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const storage = new Map<string, string>();
const location = { search: "" };
try {
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location, sessionStorage: {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
  } } });
  assert.equal(deckMapHref("demo", cards), "/s/demo/inventory/semantic-map?deck=1");
  assert.equal(readMapDeck("demo"), null);
  location.search = "?deck=1";
  assert.deepEqual(readMapDeck("other"), []);
  assert.deepEqual(deckLinks(readMapDeck("demo")!), links);
  storage.forEach((_, key) => storage.set(key, "{"));
  assert.deepEqual(readMapDeck("demo"), []);
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location } });
  assert.equal(deckMapHref("demo", cards), "/s/demo/inventory/semantic-map?deck=unavailable");
  assert.deepEqual(readMapDeck("demo"), []);
} finally {
  if (globalWindow) Object.defineProperty(globalThis, "window", globalWindow);
  else Reflect.deleteProperty(globalThis, "window");
}
console.log("Professor deck links passed", links.length, "directed links, scoped session transfer and name matching");

const specific = deckLinks([card("Squirrel","Create a 1/1 green Squirrel creature token."),card("Kitchen","If you would create a Clue, Food, or Treasure token, create one of each instead."),card("Treasure maker","Create a Treasure token.")]);
assert.ok(!specific.some(l=>l.from==="Squirrel"&&l.to==="Kitchen"));
assert.ok(specific.some(l=>l.from==="Treasure maker"&&l.to==="Kitchen"));
assert.ok(deckLinks([card("Fish","","Creature — Merfolk"),card("Lord","Other Merfolk creatures you control get +1/+1.")]).some(l=>l.from==="Fish"&&l.to==="Lord"));

const engine=deckLinks([card("Blood Artist","Whenever Blood Artist or another creature dies, target player loses 1 life."),card("Outlet","Sacrifice a creature: Scry 1."),card("Returner","Return this card from your graveyard to the battlefield tapped.")]);
assert.ok(engine.some(l=>l.from==="Outlet"&&l.to==="Blood Artist"));
assert.ok(engine.some(l=>l.from==="Returner"&&l.to==="Outlet"));
