import assert from "node:assert/strict";
import {
  basicTargetPressure,
  requestedFetchCount,
  commanderDemands,
  engineEvidence,
  jointEngineAccess,
  landFunction,
  lostEngineInput,
  multipleEntries,
  signalCard,
} from "../src/lib/deck-synthesis/professor-engine-evidence";
import { evaluateConstructorSupplyGateMandatoryV11 } from "../src/lib/deck-synthesis/professor-sol-directed-supply-gate-v1-1";
import { applySolDirectedCriticSwapsV111 } from "../src/lib/deck-synthesis/professor-sol-directed-critic-v1-1-1";
import { repairSolDirectedDeckSingletonViolationsV111 } from "../src/lib/deck-synthesis/professor-sol-directed-deck-singleton-repair-v1-1-1";
import { repairSolDirectedConstructedDeckCountsV111 } from "../src/lib/deck-synthesis/professor-sol-directed-deck-count-repair-v1-1-1";
import type { RetrievalContractV11, RetrievalResultV11 } from "../src/lib/deck-synthesis/professor-sol-directed-types-v1-1";

const card = (name:string, oracleText:string, typeLine="Creature", printedPower?:number) =>
  ({name, oracleText, typeLine, printedPower});
const checks: Array<[string, ReturnType<typeof card>, ReturnType<typeof card>]> = [
  ["Whenever you cast an artifact spell, draw a card.",
    card("Printed", "", "Artifact Creature — Construct"), card("Treasure maker","Create two Treasure tokens.", "Instant")],
  ["Whenever you cast a historic spell, draw a card.",
    card("Saga", "", "Enchantment — Saga"), card("Story", "", "Enchantment")],
  ["Whenever you cast an Aura, Equipment, or Vehicle spell, draw a card.",
    card("Ship", "", "Artifact — Vehicle"), card("Shipyard","Create a 3/3 Vehicle token.", "Sorcery")],
  ["Whenever another nontoken Dragon you control enters, create a token that's a copy of it.",
    card("Changeling", "Changeling", "Creature — Shapeshifter"), card("Dragon Egg", "Create a Dragon creature token.", "Creature — Egg")],
  ["Whenever a Dwarf you control becomes tapped, create a Treasure token.",
    card("Dwarf", "", "Creature — Dwarf Artificer"), card("Engineer", "", "Creature — Artificer")],
  ["If a creature attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.",
    card("Attacker", "Whenever this creature attacks, draw a card."), card("Visitor", "When this creature enters, draw a card.")],
  ["If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.",
    card("Drainer","Whenever another creature dies, each opponent loses 1 life."),card("Outlet","Sacrifice a creature: Draw a card.")],
  ["Whenever you play a card from exile, create a Treasure token.",
    card("Impulse","Exile the top card of your library. You may play that card this turn."),card("Removal","Exile target creature.")],
  ["Whenever you sacrifice a permanent, draw a card.",
    card("Altar","Sacrifice a creature: Add {C}.", "Artifact"),card("Removal","Destroy target creature.", "Instant")],
  ["If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.",
    card("Squirrel Nest","{T}: Create a 1/1 green Squirrel creature token."),card("Gift","Target opponent creates a Treasure token.")],
  ["Whenever you cast or copy an instant or sorcery spell, draw a card.",
    card("Bolt","","Instant"),card("Trigger","Whenever you cast a spell, draw a card.","Artifact")],
];
for(const [text,good,bad] of checks) {
  const commander=card("Leader",text);
  const [test]=commanderDemands(commander);
  assert(test?.accepts(good),text);
  assert(!test.accepts(bad),text);
  assert.match(lostEngineInput(commander,[good],good,bad,false)??"",/LOSES_LAST_EVENT_SOURCE/,text);
}
const leader=card("Count engine","Landfall — Whenever a land you control enters, any number of target players each mill X cards, where X is twice the number of Crabs, Lobsters, Nautiluses, Starfish, and/or Trilobites you control.");
const land=card("Search","{T}, Sacrifice this land: Search your library for a Forest or Island card, put it onto the battlefield, then shuffle.","Land");
const claim=card("Bulk","Search your library for up to two Forest cards, put them onto the battlefield, then shuffle.","Sorcery");
const growth=card("Ramp","Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.","Sorcery");
const bounce=card("Bounce","This land enters tapped.\nWhen this land enters, return a land you control to its owner's hand.","Land");
const cards=[leader,land,bounce,claim,growth,
  card("Plant","Create a 0/1 green Plant creature token.","Creature — Druid",3),
  card("Sacrifice","Sacrifice a creature: Target player mills cards equal to the sacrificed creature's power.","Artifact"),
  card("Crab","","Creature — Crab",0),card("Lobster","","Creature — Lobster",2),
  card("Starfish","","Creature — Starfish"),card("Fossil","","Creature — Trilobite"),
  card("Nautilus","","Creature — Nautilus"),card("Changeling","Changeling","Creature — Shapeshifter")];
const report=engineEvidence(cards,["G","U"],false);
assert.equal(report.printedInputs[0].printedCandidates,6);
assert.deepEqual(report.landEngine?.fetches,["Search"]);
assert.deepEqual(report.landEngine?.bounce,["Bounce"]);
assert.deepEqual(report.landEngine?.multipleEntries,["Bulk"]);
assert.deepEqual(report.powerCosts?.zeroTokens,["Plant"]);
assert.deepEqual(report.powerCosts?.zeroPower,["Crab"]);
const directions=engineEvidence([leader,card("Mine","Whenever a land you control enters, you may mill two cards."),
  card("Yours","Target opponent mills two cards."),card("Table","Each opponent mills two cards."),
  card("Animate","Each noncreature artifact you control becomes a 4/4 artifact creature until end of turn."),
  card("Victory","At the beginning of your end step, if you control ten lands, target opponent loses the game.")],[],false);
assert.deepEqual(directions.millDirection?.own,["Mine"]);
assert.deepEqual(directions.millDirection?.oneTarget,["Yours"]);
assert.deepEqual(directions.millDirection?.eachOpponent,["Table"]);
assert.deepEqual(directions.millDirection?.chosenPlayers,[leader.name]);
assert.deepEqual(directions.animateArtifacts?.cards,["Animate"]);
assert.equal(jointEngineAccess(36,13,11)?.oneOrMoreInputsPct,39.71);
assert.equal(jointEngineAccess(36,13,11)?.twoOrMoreInputsPct,18.84);
assert.equal(jointEngineAccess(36,13,0)?.oneOrMoreInputsPct,0);
assert.equal(jointEngineAccess(36,13,36)?.oneOrMoreInputsPct,jointEngineAccess(36,13)?.oneOrMoreInputsPct);
assert.equal(jointEngineAccess(36,13,37),undefined);
assert.equal(directions.printedGameEndRules?.[0].name,"Victory");
assert(signalCard(leader).uses.has("landfall"));
assert(!signalCard(card("Combat","Whenever this creature attacks, draw a card.")).uses.has("landfall"));
assert(!landFunction("Search your library for a basic land card, put it into your hand.",["G"]).fetch);
assert(!landFunction("{T}: Add one mana of any color.",["G"]).fetch);
assert.equal(requestedFetchCount({architecture:[{role:"Untapped or fetchable Azorius dual lands",count:14}]},36),0);
assert.equal(requestedFetchCount({architecture:[{role:"Fetchlands and fetch-like landfall triggers",count:9}]},36),9);
assert.equal(requestedFetchCount({architecture:[{role:"Fetchlands and landfall enablers",count:10},{role:"Basic lands and basic-fetch targets",count:8}]},36),10);
const sources=[{name:"Basic",isBasic:true,category:"basic"},{name:"Search",isBasic:false,category:"fetch"}];
const pressure=(copies:number)=> basicTargetPressure([{name:"Basic",copies},{name:"Search",copies:1}],sources,new Map([["Search",growth]]));
assert.equal(pressure(0).deficit,1);
assert.equal(pressure(1).deficit,0);
const typedNames=["Search","Second","Dual","Plains"];
const typed=basicTargetPressure(
  typedNames.map(name=>({name,copies:1})),
  typedNames.map((name,i)=>({name,isBasic:name==="Plains",category:i<2?"fetch":"other"})),
  new Map([["Search",land],["Second",land],["Dual",card("Dual","","Land — Island Forest")]])
);
assert.equal(typed.maxDistinctFirstTargets,1);
assert.equal(typed.deficit,1);
assert.deepEqual(typed.noPrintedTarget,[]);
assert(landFunction(land.oracleText,["B"]).offColor);
assert(!multipleEntries(growth.oracleText));
assert.equal(lostEngineInput(leader,cards,claim,growth,false),"LOSES_SCARCE_MULTI_LAND_ENTRY");
assert.equal(lostEngineInput(leader,cards,claim,claim,false),undefined);

// A nominally assigned role survives a Critic repair. A fake substitution must
// not preserve the count by inheriting the tag from an actual engine piece.
const repairArgs=(addition:string)=>{
  const facts=cards.slice(7).concat(growth).map(c=>({...c,oracleId:c.name,commanderLegal:true,isLand:false,
    colorIdentity:[],manaValue:2,semanticFunctions:[],semanticOracle:null,primaryArchitectRequirement:"qualifying_bodies"}));
  return {
    deck:{commander:{...leader,colorIdentity:[]},lands:[],landCount:0,nonlands:facts.slice(0,2),
      primaryWinPaths:[],secondaryWinPaths:[],structuralNecessities:[],replaceableFlex:[]},
    candidateDictionary:Object.fromEntries(facts.map(f=>[f.name,f])),
    swaps:[{cut:"Crab",add:addition,reason:"repair"}],
    decision:{bracket:3,review:false,repair:true}
  } as unknown as Parameters<typeof applySolDirectedCriticSwapsV111>[0];
};
assert.match(applySolDirectedCriticSwapsV111(repairArgs("Ramp")).rejectedSwaps[0].reason,/BREAKS_COUNTED_INPUT/);
assert.equal(applySolDirectedCriticSwapsV111(repairArgs("Changeling")).appliedSwaps.length,1);
const duplicate=repairArgs("Ramp");
const row={...duplicate.deck.nonlands[0],primaryArchitectRequirement:"creature_recovery"};
duplicate.deck.nonlands=[row,row];
const recovery={...duplicate.candidateDictionary.Crab,retrievedFor:["creature_recovery"],typeLine:"Artifact"};
const repair=repairSolDirectedDeckSingletonViolationsV111({
  deck:duplicate.deck,
  candidateDictionary:{
    ...duplicate.candidateDictionary,
    A:{...recovery,name:"AAA",oracleId:"A",oracleText:"Return target Eldrazi creature card from your graveyard to your hand."},
    B:{...recovery,name:"Recover",oracleId:"B",oracleText:"Return target creature card from your graveyard to the battlefield."}
  },
  contract:{landSlotsRequired:0,nonlandSlotsRequired:2} as RetrievalContractV11,
  landPool:{entries:[]} as unknown as RetrievalResultV11["landPool"]
});
assert.deepEqual(repair.deck.nonlands.map(c=>c.name),["Crab","Recover"]);
const extraSearches = ["Fetch1","Fetch2"].map(name=>({name,category:"fetch",copies:1}));
const corrected=repairSolDirectedConstructedDeckCountsV111({
  deck:{...duplicate.deck,lands:[{name:"Island",copies:2},...extraSearches]},
  contract:{landSlotsRequired:3,nonlandSlotsRequired:2,landPlan:{architecture:[{role:"fetch",count:1}]}} as unknown as RetrievalContractV11,
  landPool:{entries:extraSearches} as unknown as RetrievalResultV11["landPool"]
});
assert.deepEqual(corrected.deck.lands.map(l=>[l.name,l.copies]),[["Island",2],["Fetch1",1]]);

const contract = {landSlotsRequired:36,nonlandSlotsRequired:63,landPlan:{architecture:[{role:"fetch",count:3}]}} as unknown as RetrievalContractV11;
const supply=(capacity:number)=>evaluateConstructorSupplyGateMandatoryV11({contract,retrieval:{
  requirementPools:[],uniqueNonlandCount:190,landPool:{targetCount:36,entries:[{category:"basic",maxCopies:capacity}]}
} as unknown as RetrievalResultV11});
assert(!supply(35).pass);
assert(supply(36).pass);
assert(supply(36).reasons.some(x=>x.startsWith("Fetch shortfall")));
console.log("PASS 11 commander event filters, scarce input protection, Landfall search, zero-power outlets and supply checks");
