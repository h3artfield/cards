import assert from "node:assert/strict";
import { buildGatheringDeckPrefill, gatheringCommanderPrompt } from "./gathering-deck-build";
import { cartCanBuildMagicDeck } from "./cart";

const pile = [
  {
    inventoryItemId: "1",
    name: "Gandalf the White",
    qty: 1,
    colorIdentity: ["W"],
    isCommander: true,
    typeLine: "Legendary Creature — Avatar Wizard",
  },
  {
    inventoryItemId: "2",
    name: "Sol Ring",
    qty: 1,
    colorIdentity: [],
  },
  {
    inventoryItemId: "3",
    name: "Wayfarer's Bauble",
    qty: 1,
    colorIdentity: [],
  },
];
const prefill = buildGatheringDeckPrefill(pile);

assert.equal(prefill.commanderName, "Gandalf the White");
assert.equal(prefill.decklist, "1 Sol Ring\n1 Wayfarer's Bauble");
assert.equal(gatheringCommanderPrompt(pile), null);
assert.ok(prefill.deckPreferences.includes("Sol Ring"));
assert.ok(prefill.deckPreferences.includes("Wayfarer's Bauble"));
assert.ok(!prefill.deckPreferences.toLowerCase().includes("gandalf"));

const twoCommanders = [
  ...pile,
  {
    inventoryItemId: "4",
    name: "Atraxa, Praetors' Voice",
    qty: 1,
    colorIdentity: ["W", "U", "B", "G"],
    isCommander: true,
    typeLine: "Legendary Creature — Phyrexian Angel Horror",
  },
];
assert.deepEqual(
  gatheringCommanderPrompt(twoCommanders)?.map((card) => card.name),
  ["Gandalf the White", "Atraxa, Praetors' Voice"],
);
const chosen = buildGatheringDeckPrefill(twoCommanders, "Atraxa, Praetors' Voice");
const chosenList = chosen.decklist ?? "";
assert.equal(chosen.commanderName, "Atraxa, Praetors' Voice");
assert.ok(chosenList.includes("1 Gandalf the White"));
assert.ok(chosenList.includes("1 Sol Ring"));
assert.ok(!chosenList.includes("Atraxa"));

const doubled = buildGatheringDeckPrefill([
  { inventoryItemId: "c", name: "Atraxa, Praetors' Voice", qty: 1, colorIdentity: ["G"], isCommander: true },
  { inventoryItemId: "s1", name: "Sol Ring", qty: 2, colorIdentity: [] },
  { inventoryItemId: "i", name: "Island", qty: 4, colorIdentity: ["U"] },
]);
const doubledList = doubled.decklist ?? "";
assert.ok(doubledList.includes("1 Sol Ring"));
assert.ok(!doubledList.includes("2 Sol Ring"));
assert.ok(doubledList.includes("4 Island"));

assert.equal(cartCanBuildMagicDeck("magic", [{ gameKey: "magic" }]), true);
assert.equal(cartCanBuildMagicDeck("magic", [{}]), true);
assert.equal(cartCanBuildMagicDeck("flesh-blood", [{ gameKey: "magic" }]), false);
assert.equal(cartCanBuildMagicDeck("one-piece", []), false);
assert.equal(
  cartCanBuildMagicDeck("magic", [{ gameKey: "magic" }, { gameKey: "one-piece" }]),
  false,
);

console.log("gathering-deck-build.selftest: ok");
