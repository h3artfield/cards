import assert from "node:assert/strict";
import {
  verifiedPivot,
  checkCommanderRequest,
  commanderReply,
  planThemeChange,
  designTheme,
  readTheme,
  type ThemeCard,
} from "../src/lib/professor-deck-editor/retheme";
import { deckColorIdentityV1, type EditableDeckV1 } from "../src/lib/professor-deck-editor/types-v1";
import { applyDeckEditOpsV1 } from "../src/lib/professor-deck-editor/ops-v1";
import { parseDeckEditOpsV1 } from "../src/lib/professor-deck-editor/parse-ops-v1";
import { chance, landAndRamp } from "../src/lib/professor-deck-editor/workshop";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { deckListEntryFromHandDeckV1 } from "../src/lib/professor-deck-editor/deck-list-v1";
import { ColorBand, ColorIdentityBand } from "../src/components/professor/deck-editor/ColorBand";

const request = readTheme("SWAP OUT DRAGONS FOR BIRDS AND REDESIGN DECK")!;
assert.deepEqual(request, { from: "dragons", to: "birds", keep: false });
for (const prompt of [
  "Swap out all Dragons for Birds and redesign the deck.",
  "Replace all Dragons with Birds",
  "I want Birds instead of Dragons",
  "Can you turn my Dragon deck into a Bird deck?",
  "Change every Dragon to a Bird",
  "Swap all of my Dragons for Birds, then rebuild the deck",
])
  assert.ok(readTheme(prompt), prompt);
for (const prompt of [
  "Swap out Elvish Mystic for Birds of Paradise",
  "Do not replace Dragons with Birds",
  "How do I beat Dragons?",
  "Replace Island with Forest",
])
  assert.equal(readTheme(prompt), null, prompt);
assert.equal(readTheme("Swap all Dragons for Birds and keep my commander")?.keep, true);
assert.equal(landAndRamp(4, 2, 1, 3), 25);
assert.equal(landAndRamp(10, 3, 0, 9), 0);
assert.equal(landAndRamp(10, 5, 5, 9), 100);
assert.equal(landAndRamp(10, 6, 5, 9), null);
assert.equal(chance(99, 38, 7, 3), 54.8);
assert.equal(chance(99, 38, 7, 2, 2), 28.1);

const rows: ThemeCard[] = [];
function make(name: string, types: string, ci: string, text = "", canLead = false) {
  const card = { name, types, id: name, ci: ci.split(""), text, canLead, mv: 2, cost: ci };
  rows.push(card);
  return card;
}
const lead = make("Old", "Legendary Creature — Dragon", "UR", "Copy other Dragons.", true);
make("New", "Legendary Creature — Wizard", "U", "Whenever you cast a Bird spell, copy it.", true);
make("Dragon A", "Creature — Dragon", "R");
make("Dragon B", "Creature — Dragon", "U");
make("Dragon's Helper", "Artifact", "", "Dragons you control get +1/+1.");
make("Island", "Basic Land — Island", "U");
make("Mountain", "Basic Land — Mountain", "R");
make("Bird A", "Creature — Bird", "U", "Flying");
make("Bird B", "Creature — Bird", "U", "Flying");
make("Bird C", "Creature — Bird", "U", "Flying");
make("Excluded Bird", "Creature — Bird", "G");
make("Benched Bird", "Creature — Bird", "U");
const commander = { name: lead.name, oracleId: lead.id, colorIdentity: lead.ci };
const deck = {
  commander,
  revision: 9,
  changeLog: [],
  cards: ["Dragon A", "Dragon B", "Dragon's Helper", "Island", "Mountain", "Benched Bird"].map((name, i) => ({
    name,
    cardKey: "o:" + name,
    oracleId: name,
    copies: i === 3 ? 90 : i === 4 ? 6 : 1,
    board: i === 5 ? "considering" : "mainboard",
    markerIds: [],
    isBasicLand: i === 3 || i === 4,
    isLand: i === 3 || i === 4,
  })),
} as unknown as EditableDeckV1;

assert.deepEqual(readTheme("Replace all Dragons with Birds but keep Miirym"), { ...request, keep: true });
assert.match(checkCommanderRequest("Old", rows, request) ?? "", /Consider New/);
assert.equal(checkCommanderRequest("New", rows, request), undefined);
assert.equal(
  verifiedPivot("My dragons are out. Rebuild around birds", { from: "dragon", to: "bird" }),
  "Swap all dragons for birds",
);
assert.equal(verifiedPivot("Keep all Dragons, just add Birds", { from: "dragon", to: "bird" }), undefined);
assert.equal(verifiedPivot("I like Dragons", { from: "dragon", to: "bird" }), undefined);
const prior = JSON.stringify(deck);
for (const keep of [true, false]) {
  const conflict = planThemeChange(deck, rows, { ...request, keep }, []);
  assert.ok("kind" in conflict && conflict.kind === "commander-conflict");
  assert.equal("ops" in conflict, false);
  assert.equal(conflict.removed, 2);
  assert.equal(conflict.alternative?.name, "New");
  assert.equal(commanderReply("switch to New", conflict), "switch");
  assert.equal(commanderReply("keep Old", conflict), "keep");
  assert.equal(commanderReply("don't switch", conflict), undefined);
  const chosen = planThemeChange(deck, rows, { ...request, keep }, [], "switch");
  assert.ok("cards" in chosen && chosen.cards[0].name === "New");
  const kept = planThemeChange(deck, rows, { ...request, keep }, [], "keep");
  assert.ok("cards" in kept && kept.cards[0].name === "Old" && kept.plan[0].includes("requirement"));
  assert.equal(JSON.stringify(deck), prior);
}
const design = designTheme(deck, rows, request);
assert.equal(design.cards[0].name, "New");
assert.deepEqual(design.identity, ["U"]);
assert.equal(
  design.cards.reduce((n, c) => n + c.quantity, 0),
  100,
);
assert.equal(design.cards.find((c) => c.name === "Island")?.quantity, 96);
assert.ok(
  design.cards.every(
    (c) => !c.name.startsWith("Dragon") && !c.name.startsWith("Excluded") && !c.name.startsWith("Benched"),
  ),
);
function apply(base: EditableDeckV1, ops: typeof design.ops) {
  assert.ok(parseDeckEditOpsV1(ops).ok);
  const result = applyDeckEditOpsV1({ deck: base, ops, now: "2026-12-16T00:00:00Z" });
  assert.equal(result.rejected.length, 0);
  return result.deck;
}
const back = apply(apply(deck, design.ops), design.undo);
assert.deepEqual(back.commander, commander);
assert.deepEqual(back.cards, deck.cards);
assert.throws(() => designTheme(deck, rows, request, ["Dragon A"]), /Unpin|protected/);
assert.throws(() =>
  designTheme(
    deck,
    rows.filter((c) => c.name !== "Bird C"),
    request,
  ),
);
assert.throws(
  () => designTheme({ ...deck, revision: 10, cards: deck.cards.slice(1) }, rows, request),
  /100 slots/,
);
assert.equal(designTheme(deck, rows, { ...request, keep: true }).cards[0].name, "Old");
const pair = { ...deck, partner: { name: "Second", oracleId: "other", colorIdentity: ["G", "W", "B", "U"] } };
assert.deepEqual(deckColorIdentityV1(pair), ["W", "U", "B", "R", "G"]);
const shelfIdentity = deckListEntryFromHandDeckV1(pair).colorIdentity;
assert.deepEqual(shelfIdentity, deckColorIdentityV1(pair));
const compactBand = (identity?: string[]) =>
  renderToStaticMarkup(createElement(ColorIdentityBand, { identity, compact: true }));
assert.match(compactBand(shelfIdentity), /White, Blue, Black, Red, Green/);
assert.match(compactBand(["G", "U", "G"]), /Blue, Green/);
assert.match(compactBand([]), /Colorless/);
assert.equal(compactBand(undefined), "");
assert.match(
  renderToStaticMarkup(createElement(ColorBand, { deck: pair })),
  /White, Blue, Black, Red, Green/,
);
assert.match(
  renderToStaticMarkup(
    createElement(ColorBand, { deck: { commander: { ...commander, colorIdentity: [] } } }),
  ),
  /Colorless/,
);
console.log(
  "PASS theme prompts, color band, exact draw odds, commander change, mana repair, pins, rollback and insufficient pools",
);
