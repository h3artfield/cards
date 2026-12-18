import { topdeckEvent, tournamentList } from "../src/lib/professor-deck-editor/topdeck-export";
import { packDecks, packingIntent } from "../src/lib/collection/packing";
import type { CustomerDeckListEntryV1 as Deck } from "../src/lib/professor-deck-editor/deck-list-v1";
import assert from "node:assert/strict";
import type { CollectionCard } from "../src/lib/types";
import {
  payableBy,
  paymentPath,
  experimentRequest,
  manaFits,
  adviseHand,
  candidates,
  runExperiments,
  sampleSize,
  decision,
} from "../src/lib/professor-deck-editor/experiments";
import { budgetBasket } from "../src/lib/professor-deck-editor/deck-priorities";
import type { BridgeRow } from "../src/lib/professor-deck-editor/deck-bridge";
import { gameSignature, replayEvidence } from "../src/lib/professor-deck-editor/replay-evidence";
import { playLines } from "../src/lib/professor-deck-editor/play-lines";
import { searchPairs } from "../src/lib/collection/discovery";
import type { Piece, GameRecord } from "../src/lib/professor-deck-editor/workshop";
function piece(name: string, extra: Partial<Piece> = {}): Piece {
  return {
    name,
    quantity: 1,
    oracleText: "",
    oracleId: name,
    key: name,
    roles: [],
    typeLine: "Creature",
    manaCost: "{2}",
    land: false,
    mv: 2,
    isCommander: false,
    ...extra,
  };
}
const lead = piece("Leader", { isCommander: true }),
  forest = piece("Forest", { land: true, typeLine: "Basic Land — Forest", quantity: 35 }),
  dual = piece("Dual", { land: true, produces: ["U", "G"] });
const two = piece("Blue", { manaCost: "{U}{U}" });
assert.equal(manaFits(two, [dual, forest], 2), false);
assert.equal(manaFits(two, [dual, dual], 2), true);
assert.equal(manaFits(piece("Hybrid", { manaCost: "{G/U}{U}" }), [dual, forest], 2), true);
assert.equal(manaFits(piece("Unknown", { manaCost: "{X}{R}" }), [dual, forest], 2), false);
assert.equal(adviseHand([two, dual, forest], [], 1, true, [two, two, forest]).chance, 0);
assert.equal(adviseHand([two, dual, forest], [], 0, false, [two, two, forest]).chance, 67);
assert.equal(adviseHand([two, dual, forest], [], 0, false, [two, two, forest]).blocked, "Blue");
const out = piece("Old", { manaCost: "{5}", mv: 5 });
const add = piece("New", { manaCost: "{G}", mv: 1, oracleText: "Draw a card." });
const cards = [lead, forest, out, piece("Filler", { quantity: 63, manaCost: "{7}", mv: 7 })];
const plan = { out, add, reason: "", weight: 1 };
const data = { cards, revision: 1, pool: [add], pairs: [] };
assert.equal(candidates([plan, plan, { ...plan, out: lead }], []).length, 1);
assert.equal(candidates([plan], [out.name]).length, 0);
const [trial] = runExperiments(data, [plan, { ...plan, add: lead }, { ...plan, out: lead }], 3, "Combo", 4);
const d = trial.metrics.find((x) => x.label === "Draw")!;
assert.equal(d.before, 0);
assert.ok(d.plus > 0 && d.plus <= trial.seen && trial.seen < sampleSize);
assert.equal(trial.metrics[0].plus + trial.metrics[0].minus, 0);
assert.ok(trial.examples.every((x) => x.names.includes("Old")));
assert.deepEqual(trial.metrics, runExperiments(data, [plan], 3, "Combo", 4)[0].metrics);
assert.match(decision(trial, "Draw"), /Worth a trial/);
assert.equal(data.cards[2].name, "Old");
const game = { before: gameSignature(cards), after: gameSignature(trial.cards) } as GameRecord;
assert.equal(replayEvidence([...cards].reverse(), [game]).length, 1);
assert.equal(replayEvidence(trial.cards, [game]).length, 0);
assert.equal(
  replayEvidence(
    cards.map((c) => ({ ...c, isCommander: false })),
    [game],
  ).length,
  0,
);
const chord = piece("Chord", {
  typeLine: "Instant",
  oracleText:
    "Search your library for a creature card with mana value X or less, put it onto the battlefield, then shuffle.",
});
const army = piece("Assembly", {
  oracleText: "Create five 1/1 colorless Thopter artifact creature tokens with flying.",
});
const line = playLines([lead, chord, army]);
assert.ok(line.risks(chord, add).some((x) => x.key === "instantTutor"));
assert.ok(line.risks(army, add).some((x) => x.key === "flyingArmy"));
assert.match(line.caution(piece("Growth", { oracleText: "Populate." })), /creature token/);
function row(name: string, price: number, owned = 0, quantity = 0): BridgeRow {
  return {
    card: piece(name),
    owned,
    held: [],
    offers: [{ inventoryItemId: name, name, unitPrice: price, maxQuantity: 1, quantity }],
  };
}
const basket = budgetBasket(
  [row("A", 5), row("B", 2.12), row("C", 2.88), row("D", 1, 1), row("E", 1, 0, 1)],
  5,
  "Balance",
);
assert.deepEqual(
  basket.items.map((x) => x.name),
  ["B", "C"],
);
assert.equal(basket.price, 5);
const binder = [
  {
    displayName: "Maker",
    typeLine: "Legendary Creature",
    oracleText: "Create two 1/1 green Saproling creature tokens.",
  },
  { displayName: "Outlet", typeLine: "Creature", oracleText: "Sacrifice another creature: You gain 1 life." },
].map((c) => ({
  ...c,
  id: c.displayName,
  status: "owned",
  category: "magic",
  colorIdentity: ["G"],
})) as CollectionCard[];
function pairs() {
  const g = searchPairs(binder, new Set());
  let x = g.next();
  while (!x.done) x = g.next();
  return x.value;
}
assert.equal(pairs()[0].lead, "Maker");
binder[1].colorIdentity = ["B"];
assert.equal(pairs().length, 0);
console.log(
  "Professor experiments · paired opportunities, timing, guards, basket, binder and replay isolation passed",
);

assert.deepEqual(experimentRequest("Compare three ramp swaps under $15 against combo"), {
  goal: "Ramp",
  lane: "Combo",
  budget: "14.99",
  history: false,
});
assert.equal(experimentRequest("Compare three upgrades but keep all my Dragons"), null);
assert.equal(experimentRequest("Show multiplayer results")?.history, true);

const classCard = piece("Class", {
  mv: 1,
  manaCost: "{U}",
  oracleText:
    "{3}{U}: Level 2\nWhen this Class becomes level 2, return target instant or sorcery card from your graveyard to your hand.",
});
const path = paymentPath(classCard, "Recovery");
assert.deepEqual(
  path.map((s) => s.mv),
  [1, 4],
);
const lands = [dual, forest, forest, forest];
assert.equal(payableBy(classCard, path, [classCard, ...lands], 4), true);
assert.equal(payableBy(classCard, path, [...lands, ...Array(6).fill(out), classCard], 4), false);
assert.equal(payableBy(classCard, path, [classCard, dual, forest, forest], 4), false);
const sacrifice = piece("Shredder", {
  manaCost: "{1}",
  mv: 1,
  oracleText: "{5}, {T}, Sacrifice this artifact: Return target card from your graveyard to your hand.",
});
assert.equal(payableBy(sacrifice, paymentPath(sacrifice, "Recovery"), [sacrifice, ...lands], 4), false);

const [forced] = runExperiments(data, [plan], 3, "Combo", 4, true);
assert.equal(forced.seen, sampleSize);
assert.ok(forced.metrics.find((m) => m.label === "Draw")!.plus > d.plus);
assert.ok(forced.examples.every((e) => e.names[0] === "Old"));

assert.equal(paymentPath(piece("Rock", { oracleText: "{T}: Add {G}." }), "Ramp").length, 1);

assert.equal(packingIntent("Can I sleeve my decks at the same time?"), "shared");
assert.equal(packingIntent("Extras after reserving decks"), "spares");
assert.equal(packingIntent("Which deck am I closest to?"), null);
const pairLists = ["a", "b"].map((key) => ({
  key,
  roster: [
    { name: "Dual", oracleId: "dual", copies: 1 },
    { name: "Forest", copies: 99 },
  ],
})) as Deck[];
const pairBinder = [
  { displayName: "Dual", quantity: 1, oracleId: "dual", status: "owned" },
  { displayName: "Forest", quantity: 199, status: "owned" },
  { displayName: "Dual", quantity: 2, oracleId: "dual", status: "owned", needsReview: true },
] as CollectionCard[];
const packed = packDecks(pairLists, pairBinder);
assert.equal(packed.missing, 1);
assert.equal(packed.shared[0].name, "Dual");
assert.equal(packed.extras[0].extra, 1);
assert.equal(packDecks(pairLists.slice(0, 1), pairBinder).missing, 0);
assert.equal(packDecks([...pairLists, { key: "c" } as Deck], pairBinder).extras.length, 0);
assert.equal(
  packDecks(pairLists, [...pairBinder, { ...pairBinder[0], displayName: "Other printing" }]).missing,
  0,
);

assert.equal(topdeckEvent("https://topdeck.gg/event/test-slug?q=x"), "https://topdeck.gg/event/test-slug");
assert.equal(topdeckEvent("https://topdeck.gg.example.org/event/bad"), null);
assert.equal(topdeckEvent("https://topdeck.gg@other.example/event/test"), null);
assert.equal(tournamentList(cards.slice(0, 2)), null);
assert.equal(tournamentList(cards)?.split("\n")[1], "1 Leader");
assert.ok(tournamentList(cards)?.includes("~~Mainboard~~\n35 Forest"));
const partner = piece("Partner", { isCommander: true });
assert.ok(
  tournamentList([lead, partner, { ...forest, quantity: 98 }])?.startsWith(
    "~~Commanders~~\n1 Leader\n1 Partner",
  ),
);
assert.equal(tournamentList([lead, partner, { ...forest, name: "Forest\n1 Bad", quantity: 98 }]), null);
