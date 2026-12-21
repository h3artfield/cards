import assert from "node:assert/strict";
import {
  chance,
  diagnose,
  planChanges,
  changeOps,
  type Piece,
} from "../src/lib/professor-deck-editor/workshop";
import { applyDeckEditOpsV1 } from "../src/lib/professor-deck-editor/ops-v1";
import type { EditableDeckV1 } from "../src/lib/professor-deck-editor/types-v1";
const card = (name: string, other: Partial<Piece> = {}): Piece => ({
  name,
  key: "o:" + name,
  quantity: 1,
  oracleId: name,
  land: false,
  mv: 3,
  typeLine: "Creature",
  oracleText: "",
  roles: [],
  isCommander: false,
  ...other,
});
const cards = [
  card("Tatyova, Benthic Druid", {
    isCommander: true,
    oracleText: "Whenever a land enters the battlefield under your control, draw a card.",
  }),
  card("Forest", { land: true, quantity: 36 }),
  card("Ancient Tomb", { land: true }),
  ...Array.from({ length: 62 }, (_, i) => card("Test " + i, { mv: (i % 7) + 1 })),
];
const pool = [
  card("Command Tower", { land: true }),
  card("Cultivate", {
    roles: ["ramp"],
    oracleText: "Search your library for two basic land cards, put one onto the battlefield tapped.",
  }),
  card("Ponder", { oracleText: "Draw a card.", mv: 1 }),
  card("Chrome Mox", { roles: ["ramp"] }),
];
const data = { cards, pool, pairs: [], revision: 0 };
const juri = card("Juri, Master of the Revue", { isCommander: true });
const outlet = card("Goblin Bombardment");
const finishData = {
  ...data,
  cards: [juri, outlet, card("Swamp", { land: true, quantity: 98 })],
};
assert.equal(planChanges(finishData, 4, "Draw", [], "").length, 0);
const deliberate = planChanges(finishData, 4, "Draw", [], outlet.name)[0];
assert.equal(deliberate.out?.name, outlet.name);
assert.match(deliberate.reason, /breaks.*ten damage/i);
assert.equal(planChanges(finishData, 4, "Draw", [outlet.name], outlet.name).length, 0);
assert.equal(chance(10, 3, 1, 1), 30);
assert.equal(chance(99, 0, 7, 2, 4), 0);
assert.equal(chance(6, 2, 7, 2), null);
assert.equal(diagnose(cards, 3, []).floor, 4);
assert.equal(diagnose(cards, 3, []).n, 99);
assert.equal(diagnose(cards.slice(1, 9), 3, []).score, null);
assert.equal(diagnose([card("Armageddon")], 4, []).floor, 5);
const oneRealTurn = diagnose([
  card("Rise of the Eldrazi"),
  card("Emrakul, the Promised End", { oracleText: "After that turn, that player takes an extra turn." }),
], 3, null);
assert.deepEqual(oneRealTurn.turns, ["Rise of the Eldrazi"]);
assert.equal(oneRealTurn.floor, 2);
assert.ok(oneRealTurn.bracketReview.provisional);
assert.ok(oneRealTurn.bracketReview.missing.some(s => s.includes("Spellbook")));
const potentialUltimate = diagnose([
  card("Teferi, Master of Time", { oracleText: "−10: Take two extra turns after this one." }),
], 3, []);
assert.equal(potentialUltimate.bracketReview.countFloor, null);
assert.equal(potentialUltimate.bracketReview.countConflicts.length, 0);
assert.ok(potentialUltimate.bracketReview.reviewFlags.some(s => s.includes("plan")));
const partialPairs = diagnose([card("A"), card("B"), card("C")], 3,
  [[], ["A"], ["A","A"], ["A","B","C"], ["A","missing"]]);
assert.equal(partialPairs.live.length, 0);
const uniquePair = diagnose([card("A"), card("B")], 3, [["A","B"], ["b","a"]]);
assert.equal(uniquePair.live.length, 1);
assert.equal(diagnose([card("A"), card("B")], 3, [["A", "B"]]).floor, 4);
assert.equal(diagnose(cards, 3, [["A", "B"]]).live.length, 0);
const draw = planChanges(data, 3, "Draw", ["Test 6"], "Test 5")[0];
assert.equal(draw.add.name, "Ponder");
assert.equal(draw.out?.name, "Test 5");
assert.equal(planChanges(data, 3, "Bracket", [], "")[0].out?.name, "Ancient Tomb");
assert.equal(planChanges(data, 3, "Bracket", ["Ancient Tomb"], "").length, 0);
assert.equal(
  planChanges(data, 3, "Ramp", [], "").some((p) => p.add.name === "Chrome Mox"),
  false,
);
assert.equal(planChanges({ ...data, cards: cards.slice(0, -1) }, 3, "Draw", [], "")[0].out, null);
const start = {
  cards: cards.slice(1).map((c) => ({ ...c, cardKey: c.key, board: "mainboard", copies: c.quantity })),
  revision: 1,
  changeLog: [],
  commander: cards[0],
  markers: [],
} as unknown as EditableDeckV1;
const { ops, undo } = changeOps(draw);
const apply = (deck: EditableDeckV1, operations: typeof ops) =>
  applyDeckEditOpsV1({ deck, ops: operations, now: new Date(0).toISOString() });
const result = apply(start, ops);
assert.equal(result.rejected.length, 0);
assert.equal(result.deck.cards.find((c) => c.name === "Ponder")?.board, "mainboard");
assert.equal(result.deck.cards.find((c) => c.name === "Test 5")?.board, "cut");
assert.deepEqual(apply(result.deck, undo).deck.cards, start.cards);
console.log("Workshop odds, bracket, locks, adding, swapping and undo passed");

import { jobsOf as rolesForTest } from "../src/lib/professor-deck-editor/workshop";
assert.ok(
  rolesForTest(
    card("Bloom Tender", {
      oracleText: "Vivid — {T}: For each color among permanents you control, add one mana of that color.",
    }),
  ).includes("Ramp"),
);
assert.ok(
  !rolesForTest(card("Rivaz", { oracleText: "When this creature dies, exile it." })).includes("Answers"),
);
assert.ok(rolesForTest(card("Signet", { oracleText: "{1}, {T}: Add {U}{B}." })).includes("Ramp"));
assert.ok(
  rolesForTest(card("Greaves", { oracleText: "Equipped creature has haste and shroud." })).includes(
    "Protection",
  ),
);
const split = diagnose([card("Modal", { flexLand: true, quantity: 10 })], 3, []);
assert.equal(split.lands, 10);
assert.equal(split.flex, 10);

assert.ok(
  !rolesForTest(
    card("Recursion", { oracleText: "Return target creature card from your graveyard to the battlefield." }),
  ).includes("Answers"),
);

import { matchedHands } from "../src/lib/professor-deck-editor/matched-hands";
import { playLines } from "../src/lib/professor-deck-editor/play-lines";
import { profile, relayStories } from "../src/lib/semantic-visualization/compositions";
import { stories } from "../src/lib/semantic-visualization/route-finder";
const testPlan = { out: cards[3], add: pool[1], reason: "test", weight: 1 };
for (let i = 0; i < 200; i++) {
  const second = { ...testPlan, out: cards[2], add: pool[0] };
  assert.equal(
    matchedHands(cards, [testPlan, second], i, true, second.add.key)[0].next.name,
    second.add.name,
  );
  const deal = matchedHands(cards, [testPlan], i);
  assert.equal(deal.length, 99);
  assert.equal(deal.filter((p) => p.old !== p.next).length, 1);
  assert.equal(matchedHands(cards, [testPlan], i, true)[0].next.name, "Cultivate");
}
const spell = (name: string, oracleText: string) => card(name, { oracleText });
const lotus = spell("Lotus", "{T}: Add {W}{U}{B}{R}{G}.");
const claim = spell(
  "Claim",
  "Search your library for up to two Forest cards, put them onto the battlefield, then shuffle.",
);
const two = spell(
  "Two",
  "Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand.",
);
const greaves = spell("Greaves", "Equipped creature has haste and shroud.");
const tactical = playLines([lotus, claim, greaves]);
assert.ok(tactical.risks(lotus, two).length);
assert.ok(tactical.risks(claim, two).length);
assert.ok(tactical.risks(greaves, pool[1]).length);
assert.ok(tactical.unsupported(two));
const loop = [
  spell("Start", "Draw two cards."),
  spell("Second", "Whenever you draw a card, you gain 1 life."),
  spell("Third", "Whenever you gain life, draw a card."),
];
assert.ok(relayStories(loop).some((s) => s.names.join("/") === "Start/Second/Third"));
assert.equal(
  profile(spell("Disjoint", "Whenever you draw a card, scry 1.\n{T}: You gain 1 life.")).relays.length,
  0,
);
assert.equal(
  profile(spell("Opponent", "Whenever an opponent draws a card, you gain 1 life.")).relays.length,
  0,
);
const routeCards = ["Agate Instigator", "Zinnia, Valley's Voice", "Siege-Gang Commander"].map((name) =>
  card(name),
);
assert.equal(stories(routeCards, [], null)[0].names.length, 3);
assert.equal(stories(routeCards.slice(1), [], null).length, 0);
import { deckLinks } from "../src/lib/semantic-visualization/deck-links";
import { playLineCopy } from "../src/lib/semantic-visualization/relationship-tour";
const lotho = spell(
  "Lotho, Corrupt Shirriff",
  "Whenever a player casts their second spell each turn, you lose 1 life and create a Treasure token.",
);
const station = spell(
  "Grinding Station",
  "{T}, Sacrifice an artifact: Target player mills three cards.\nWhenever an artifact enters, you may untap this artifact.",
);
const tokenLinks = deckLinks([lotho, station]);
assert.ok(tokenLinks.some((link) => link.from === lotho.name && link.to === station.name));
assert.equal(
  playLineCopy(
    { names: [lotho.name, station.name], title: "Artifact tokens can pay an artifact sacrifice cost", steps: [], caveat: "", source: "Interaction" },
    [lotho, station],
  ),
  "Lotho, Corrupt Shirriff makes Treasure tokens. Sacrifice one to Grinding Station to mill three cards. An artifact entering also untaps Grinding Station.",
);
assert.ok(!stories([lotho, station], tokenLinks, null).some((story) => story.steps.some((step) => /Find the relevant action|Check the timing and restrictions/.test(step))));
console.log("Paired hands, tactical preservation, conditional chains and deck-specific plays passed");

import { blueprint } from "../src/lib/professor-deck-editor/blueprint";
const designFor = (types: string, oracleText: string) =>
  blueprint([card("Leader", { typeLine: "Legendary Creature — " + types, oracleText, isCommander: true })]);
for (const [kind, text] of [
  ["Elf", "Tap ten untapped Elves you control: Each opponent loses 10 life."],
  ["Dragon", "Whenever another nontoken Dragon you control enters, create a token."],
  ["Goblin", "Create X 1/1 red Goblin creature tokens, where X is the number of Goblins you control."],
  ["Angel", "Each other Angel you control enters with an additional +1/+1 counter on it."],
]) {
  const b = designFor(kind, text);
  assert.equal(b.family, kind);
  assert.ok(b.goals[0].test(card("Member", { typeLine: "Creature — " + kind + " Scout" })));
  assert.ok(!b.goals[0].test(card("Off type", { typeLine: "Creature — Wizard" })));
}
const colorless = designFor(
  "Eldrazi",
  'Colorless spells you cast from your hand with mana value 7 or greater have "Cascade, cascade."',
);
assert.equal(
  colorless.compatible(
    spell("Signet", "{T}: Add one mana of any color in your commander's color identity."),
    [],
  ),
  false,
);
assert.equal(colorless.compatible(spell("Rock", "{T}: Add {C}."), []), true);
assert.equal(
  colorless.compatible(
    spell("Jasper", "{T}: Add one mana of any color. Activate only if you control a Dragon."),
    [],
  ),
  false,
);
const suit = designFor("Fox", "Whenever an Aura you control enters, draw a card.");
assert.equal(
  suit.compatible(
    spell("Blink", "Exile target creature you control, then return that card to the battlefield."),
    ["W"],
  ),
  false,
);
assert.equal(suit.compatible(spell("Jet", "Black spells you cast cost {1} less to cast."), ["W"]), false);
assert.ok(
  designFor(
    "Bird",
    "Exile any number of other nonland permanents you own and control. Return those cards to the battlefield.",
  ).blink,
);
console.log("Commander build packages and incompatible mana tests passed");

import { pairedAccess, accessReport } from "../src/lib/semantic-visualization/access";
import { matchSupply } from "../src/lib/deck-synthesis/professor-supply-matching";
const sets = [0, 1, 2, 3, 3, 0, 1, 0];
for (const lead of [0, 1, 2, 3])
  for (let k = 0; k <= sets.length; k++) {
    let total = 0,
      hits = 0;
    for (let mask = 0; mask < 1 << sets.length; mask++) {
      const hand = sets.filter((_, i) => mask & (1 << i));
      if (hand.length !== k) continue;
      total++;
      hand.push(lead);
      if (hand.some((v, i) => v & 1 && hand.some((w, j) => i !== j && w & 2))) hits++;
    }
    assert.ok(Math.abs(hits / total - pairedAccess(8, k, 4, 3, 2, !!(lead & 1), !!(lead & 2))) < 1e-9);
  }
const slots = (id: string, ids: string[]) => ({ requirementId: id, requestedCount: 1, oracleIds: ids });
assert.equal(
  matchSupply([slots("a", ["x", "y"]), slots("b", ["x", "z"]), slots("c", ["x", "z"])]).matched,
  3,
);
assert.equal(matchSupply([slots("a", ["x"]), slots("b", ["x"]), slots("c", ["y", "z"])]).matched, 2);
const dragonPair = [
  card("Miirym, Sentinel Wyrm", {
    isCommander: true,
    typeLine: "Legendary Creature — Dragon Spirit",
    oracleText: "Whenever another nontoken Dragon you control enters, create a token that's a copy of it.",
  }),
  card("Twinflame Tyrant", { typeLine: "Creature — Dragon" }),
];
assert.equal(accessReport(dragonPair, 99).find((x) => x.signal === "entry of dragon")?.ten, 10.1);
assert.equal(stories(dragonPair, [], null)[0].source, "Forge replay");
console.log("Exact event pairs, commander access, singleton matching and game evidence passed");

import { landSupply } from "../src/lib/semantic-visualization/access";
const bonus = landSupply("You may play two additional lands on each of your turns.", 39)!;
assert.equal(bonus.need, 5);
assert.ok(bonus.plusTwo > bonus.ten);
console.log("Land supply", bonus.ten, bonus.plusTwo);

import { deckIntent } from "../src/lib/professor-deck-editor/deck-intent";
import { finish, matchup, answerEntryMath } from "../src/lib/professor-deck-editor/matchup";
for (const [prompt, expected] of [
  ["sell it", "sell"],
  ["buy it", "buy"],
  ["trade in my deck", "sell"],
  ["score this", "score"],
  ["improve it", "improve"],
  ["how do I win?", "matchup"],
  ["What does this card do?", "ask"],
  ["don't sell my deck", "ask"],
  ["buy or sell?", "ask"],
])
  assert.equal(deckIntent(prompt), expected);
assert.equal(deckIntent("Don't buy it", "buy"), "ask");
assert.equal(deckIntent("What is the best opening?", "unrecognized"), "ask");
const engine = ["Krenko, Mob Boss", "Purphoros, God of the Forge", "Impact Tremors"];
assert.match(
  answerEntryMath(
    engine,
    "How many goblin entries deal 40 damage to each opponent with Impact Tremors and Purphoros together?",
  )!,
  /14 entries deal 42/,
);
assert.equal(answerEntryMath(["Impact Tremors"], "how many tokens with purphoros?"), undefined);
assert.match(
  finish(
    engine.map((name) => card(name)),
    40,
    3,
  )[0].text,
  /3 activations make 21/,
);
const vsWipe = matchup(
  [
    card("Basic", { quantity: 97, land: true }),
    spell("Soft", "Counter target spell if it's blue."),
    spell("Hard", "Counter target spell."),
  ],
  "Sweepers",
  4,
);
assert.equal(vsWipe.prob, 11.1);
assert.equal(vsWipe.restricted.length, 1);
assert.equal(vsWipe.second, 0);
console.log("Question routing, lethal damage, conditional response filtering passed");


import { winningLines, oneCardFinishes } from "../src/lib/semantic-visualization/finishes";
import { routeAccess } from "../src/lib/semantic-visualization/route-access";
const captain = "Ishai, Ojutai Dragonspeaker";
const pair = [card(captain, {isCommander: true}),card("Silence")];
assert.equal(winningLines(pair,["Other"]).length,0);
assert.equal(winningLines(pair,[captain]).length,1);
assert.equal(oneCardFinishes(pair.slice(0,1),[captain]).get("Silence")?.commander,captain);
const kikiShell = ["Kiki-Jiki, Mirror Breaker", "Impact Tremors", "Burnished Hart", "Purphoros, God of the Forge"].map(name=>card(name));
assert.match(oneCardFinishes(kikiShell,[]).get("Agate Instigator")!.title,/payoff/);
assert(!winningLines(kikiShell).some(s=>s.names.includes("Agate Instigator")));
const pieces = ["Hornet Queen", "Fynn, the Fangbearer", "Finale of Devastation", "Forest"].map(name=>card(name));
const variants=winningLines(pieces);
assert.equal(variants.length,2);
// One line is a strict subset of the other. Of four three-card subsets, two contain both required pieces.
assert.equal(routeAccess(pieces,variants,3),0.5);
assert.equal(routeAccess(pieces,variants,1),0);
assert.equal(routeAccess(pieces,variants,5),null);
assert.equal(routeAccess(pieces,[],3),0);
const overlap=[{...variants[0],names:["Forest","Fynn, the Fangbearer"]},{...variants[0],names:["Forest","Hornet Queen"]}];
assert.equal(routeAccess(pieces,overlap,3),0.75);
console.log("Commander requirements, one-card completions and overlapping draw probabilities passed");

import { dragonOutcomes, branches, fallbackPlays } from "../src/lib/semantic-visualization/relationship-tour";
assert.deepEqual(dragonOutcomes(4,9).map(x=>x.effect),["46 damage","46 damage","24 damage","+4 Treasure","Draw up to 4"]);
assert.equal(dragonOutcomes(4,8)[1].effect,"42 damage");
assert.equal(dragonOutcomes(1,9)[0].effect,"10 damage");
assert.equal(fallbackPlays(variants,"Hornet Queen").length,0);
assert.equal(fallbackPlays(variants,"Finale of Devastation").length,1);
assert.deepEqual(branches(pieces,[],"Not in deck"),[]);
console.log("Dragon entry counts, disruption and fallback routing passed");

import {tokenFacts,tokenEntryReason} from "../src/lib/semantic-visualization/token-facts";
import {mechanicFeatures} from "../src/lib/semantic-visualization/mechanic-features";
import {interactionLayout} from "../src/lib/semantic-visualization/interaction-layout";
const swarm=tokenFacts("Create three 2/2 blue Drake creature tokens with flying.");
assert(tokenEntryReason(swarm,"whenever a drake you control enters, draw a card."));
assert(!tokenEntryReason(swarm,"whenever a nontoken drake you control enters, draw a card."));
assert(!tokenEntryReason(swarm,"whenever a creature you control with power 4 or greater enters, draw a card."));
assert.notDeepEqual(mechanicFeatures("{T}: Add {C}{C}.").mana, mechanicFeatures("{T}: Add {W}.").mana);
const proof=[{from:"A",to:"B",strength:.95,reason:"Test"}];
const mini=["A","B","C"].map(name=>card(name));
const geometry=interactionLayout(mini,proof,[]);
assert.equal(geometry.isolated,1);
assert.equal(geometry.edges.length,1);
assert.deepEqual(geometry,interactionLayout([...mini].reverse(),proof,[]));
console.log("Token restrictions, mana output and stable deck layout passed");

import { summarizeBracket } from "../src/components/professor/deck-editor/bracket-summary";
import {recoveryAdvice} from "../src/lib/professor-deck-editor/workshop";
import "../src/lib/deck-rating/v1/plan-score-v1.selftest";
const state = {count:100, current:true, legal:true, alert:false, failed:false};
assert.equal(summarizeBracket({...state,count:99}).number,null);
assert.equal(summarizeBracket({...state,current:false}).title,"Updating…");
assert.equal(summarizeBracket({...state,failed:true}).title,"Unavailable");
assert.equal(summarizeBracket({...state,alert:true}).number,null);
const fixture = {assignedBracket:4,assignedBracketName:"High-Power",determiningSignals:[{label:"Game Changers",evidence:[{name:"Test"}]}]} as unknown as NonNullable<Parameters<typeof summarizeBracket>[0]["bracket"]>;
assert.equal(summarizeBracket({...state,bracket:fixture}).number,4);
assert.equal(summarizeBracket({...state,bracket:fixture,provisional:true}).label,"Provisional bracket");
assert.equal(summarizeBracket({...state,bracket:fixture,count:101}).number,null);
assert.equal(diagnose([card("Forest")],1,[]).floor,2);
const green=cards.map(c=>c.land?{...c,produces:["G"]}:{...c,manaCost:"{G}"});
const good=diagnose(green,3,[]),bad=diagnose(green.map(c=>({...c,produces:["C"]})),3,[]);
assert.ok(good.score!>bad.score!);
assert.equal(bad.colorWarning,"Check colors");
assert.match(recoveryAdvice(green,"How do I win after a board wipe?")!,/Tatyova/);
assert.match(recoveryAdvice(green,"How do I recover after an exile wipe?")!,/exile wipe/);
assert.equal(recoveryAdvice(green,"Add a board wipe"),null);
console.log("Bracket state, color sources, and wipe recovery passed");

assert.ok(!diagnose([card("Blink test",{roles:["reanimation","blink_flicker"],oracleText:"Exile a creature, then return it to the battlefield."})],3,[]).groups.find(g=>g.job==="Recovery")?.total);

// An opening play must keep the commander’s actual trigger, not just the topic.
{
const early=card("Early",{mv:2,oracleText:"Reach\nDeathtouch"})
const spell=card("Bite",{mv:2,typeLine:"Instant",oracleText:"Each opponent gets a poison counter."})
const poison=playLines([card("Leader",{isCommander:true,oracleText:"Whenever a creature you control with deathtouch deals combat damage to a player, that player gets two poison counters."}),...Array.from({length:6},(_,n)=>({...early,name:"E"+n}))])
assert.ok(poison.risks(early,spell).some(l=>l.key==="earlyDeathtouch"))
assert.equal(poison.risks(early,{...early,name:"Other"}).length,0)
const copy=playLines([card("Mirror",{isCommander:true,oracleText:"Create a token that's a copy of target nonlegendary creature you control."})])
for(const name of ["Ragavan, Nimble Pilferer","Krenko, Mob Boss"])assert.match(copy.unsupported(card(name,{typeLine:"Legendary Creature — Goblin"})),/cannot be the target/)
assert.equal(copy.unsupported(card("Agate Instigator")),"")
const halo=card("Halo Fountain",{oracleText:"{W}{W}{W}{W}{W}, {T}, Untap fifteen tapped creatures you control: You win the game."})
assert.match(playLines([card("Tokens",{oracleText:"Create fifteen 1/1 white Soldier creature tokens with vigilance."})]).unsupported(halo),/Vigilance/)
assert.match(playLines([card("Airship",{oracleText:"Crew 3"})]).caution(halo),/Airship/)
const life=playLines([card("Seer",{isCommander:true,oracleText:"X is the total amount of life your opponents lost this turn."})])
assert.ok(life.risks(card("Pinger",{mv:1,oracleText:"{T}: This creature deals 1 damage to each player."}),spell).some(l=>l.key==="tablePing"))
assert.ok(life.risks(card("Finisher",{oracleText:"Creatures you control gain flying and get +X/+X until end of turn, where X is the number of creatures you control."}),spell).some(l=>l.key==="teamFinish"))
assert.ok(life.risks(card("Guardian",{oracleText:"When this creature enters, any number of other target creatures you control phase out."}),spell).some(l=>l.key==="shield"))
assert.ok(life.risks(card("Artist",{oracleText:"Whenever a creature dies, each opponent loses 1 life."}),spell).some(l=>l.key==="drain"))
console.log("Early attackers, nonlegendary copy targets, tap prerequisites, board protection and finishers passed")
}

