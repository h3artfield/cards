import assert from "node:assert/strict";
import {millProfile,resolveMill,pilotProfile} from "../src/lib/professor-deck-editor/professor-pilot";
import type {Piece} from "../src/lib/professor-deck-editor/workshop";
import {budgetInstructions,emptyBudget,readBudget,tallyBudget} from "../src/lib/deck-synthesis/professor-budget";
import {bracketReplacement,mentionsRemoved,pruneDraft} from "../src/lib/deck-synthesis/professor-review-integrity";
import {buildProofChainV111} from "../src/lib/deck-synthesis/professor-sol-directed-build-proof-v1-1-1";
import {repairArchitectSlotCountsV11} from "../src/lib/deck-synthesis/professor-sol-directed-architect-ingestion-v1-1";
import {rehydrateSolDirectedBuildResultV1} from "../src/lib/deck-synthesis/professor-sol-directed-build-result-rehydrate-v1";
import {selfMillOnly} from '../src/lib/deck-synthesis/professor-review-integrity';
import {combatError,checkClose,type ClosePlan} from "../src/lib/deck-synthesis/professor-close-check";
import {checkVerdictCardGroundingV1} from "../src/lib/deck-synthesis/professor-sol-directed-verdict-card-grounding-v1";
const names=["Overwhelming Stampede","Stampede"];
const checkRef=(line:string)=>checkVerdictCardGroundingV1({verdict:{winConditionAssessment:line},deckCardNames:[names[0]],isRealCardName:n=>names.includes(n)}).grounded;
assert.ok(checkRef("Cast Overwhelming Stampede. Leave five mana for Stampede."));
assert.equal(checkRef("Cast Stampede."),false);
assert.equal(checkRef("Cast Overwhelming Stampede and Stampede."),false);
const combatState:ClosePlan={metric:"damage",setup:"",window:"",starting:[40,40,40],waves:[{turn:6,label:"Swing",effects:[{
   source:"Rock",kind:"attack",amount:4,available:1,scope:"single",distribution:[1,0,0],since:2,animatedTurn:5,animatedBy:"Animator"}]}]};
const facts=[{name:"Rock",typeLine:"Artifact"},{name:"Animator",oracleText:"Each noncreature artifact you control becomes a 4/4 artifact creature until end of turn."}];
assert.match(combatError(combatState,facts)!,/expired/);
const attacker=combatState.waves[0].effects[0];
attacker.animatedTurn=6;
assert.equal(combatError(combatState,facts),undefined);
attacker.since=6;
assert.match(combatError(combatState,facts)!,/haste/);
attacker.usedForMana=true;
assert.match(combatError(combatState,facts)!,/tapped/);
assert.equal(selfMillOnly("Whenever a land you control enters, you may mill two cards."),true);
assert.equal(selfMillOnly("Target opponent mills three cards."),false);
const combat:ClosePlan={metric:"damage",setup:"Unblocked",window:"Removal",starting:[40,40,40],waves:[1,2].map(i=>({label:"Combat "+i,effects:[
  {source:"Artifacts",amount:5,available:8,distribution:[3,3,2],scope:"single"},
  {source:"Anthem",amount:9,available:1,distribution:[0,0,1],scope:"single"}
]}))};
assert.deepEqual(checkClose(combat,["Artifacts","Anthem"])?.remaining,[10,10,2]);
assert.equal(checkClose(combat,["Artifacts"]),undefined);
combat.waves[0].effects[0].distribution=[3.4,3.2,1.4];
assert.equal(checkClose(combat,["Artifacts","Anthem"]),undefined);
combat.waves[0].effects[0].distribution=[3,3,3];
assert.equal(checkClose(combat,["Artifacts","Anthem"]),undefined);
assert.ok(mentionsRemoved("Use Bruvac’s replacement effect",["Bruvac the Grandiloquent"]));
const piece=(name:string,typeLine:string,oracleText:string,lead=false):Piece=>({name,typeLine,oracleText,quantity:1,mv:3,key:name,oracleId:name,isCommander:lead,land:false,roles:[]});
const cards=[
 piece("Leader","Legendary Creature — Crab Druid","Landfall — Whenever a land you control enters, any number of target players each mill X cards, where X is twice the number of Crabs, Lobsters, Nautiluses, Starfish, and/or Trilobites you control.",true),
 piece("Wide","Creature — Crab","Landfall — Whenever a land you control enters, each opponent mills three cards."),
 piece("Single","Creature — Crab","Landfall — Whenever a land you control enters, target player mills three cards."),
 piece("Changeling","Creature — Shapeshifter","Changeling"),
 piece("Plant","Creature — Plant","")
];
import {rulesExample} from "../src/lib/deck-synthesis/professor-rules-example";
const beasts=rulesExample([
 {name:"Leader",oracleText:"You may play two additional lands on each of your turns."},
 {name:"Conditional",oracleText:"Whenever a land you control enters, create a 5/5 green Beast creature token. If you control six or more lands, draw a card instead."},
 {name:"Maker",oracleText:"Whenever a land you control enters, create a 4/4 green Beast creature token."}
])!;
assert.deepEqual(checkClose(beasts,["Maker"])?.remaining,[28,40,40]);
const attackers=rulesExample([
  {name:"Leader",oracleText:"If a creature attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time."},
  {name:"Boost",oracleText:"Whenever a creature you control attacks, it gets +1/+0 until end of turn for each other attacking creature that shares a creature type with it."},
  {name:"Tokens",typeLine:"Instant",manaCost:"{X}{W}",oracleText:"Create X 1/1 white Warrior creature tokens."}
])!;
assert.deepEqual(checkClose(attackers,["Tokens"])?.remaining,[0,40,40]);
assert.equal(combatError(attackers,[{name:"Tokens"}]),undefined);
const board=rulesExample([...cards,{name:"Field",typeLine:"Land",oracleText:"{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle."},{name:"Island",typeLine:"Basic Land — Island"}])!;
assert.equal(board.waves.length,2);
assert.deepEqual(checkClose(board,cards.map(c=>c.name))?.remaining,[56,62,62]);
const m=millProfile(cards)!;
assert.deepEqual(m.bodies,["Leader","Wide","Single","Changeling"]);
assert.deepEqual(resolveMill(m,new Set(["Leader","Wide","Single"]),5,0,[80,80,80]).remaining,[20,35,35]);
assert.deepEqual(resolveMill(m,new Set(["Wide","Single"]),5,0,[80,80,80]).remaining,[50,65,65]);
assert.equal(resolveMill(m,new Set(["Leader","Wide","Single"]),10,0,[80,80,80]).remaining.every(x=>x===0),true);
assert.equal(millProfile([piece("Self","Creature","When this enters, mill four cards.",true)]),null);
assert.ok(pilotProfile(cards).engine);
assert.equal(pilotProfile(cards).requirements[0].total,3);
const doubled=millProfile([...cards,piece("Replace","Creature","If an opponent would mill one or more cards, they mill twice that many cards instead.")])!;
assert.deepEqual(resolveMill(doubled,new Set(["Leader","Wide","Single","Replace"]),4,1,[80,80,80]).remaining,[0,0,0]);
assert.equal(pilotProfile([piece("Other","Artifact — Vehicle","Draw two cards, then discard a card.",true)]).engine,null);
const budget=readBudget(budgetInstructions({...emptyBudget,Lands:{min:"3",max:"3.5"},Total:{min:"",max:"5"},missing:true}));
const items=[{name:"Basic",land:true,count:5,owned:2,usd:1.20},{name:"Commander",land:false,count:1,usd:1.40}];
const result=tallyBudget(budget,items,"date");
assert.deepEqual(result.amounts,{Lands:360,Nonlands:140,Total:500});
assert.deepEqual(result.excess,["Lands"]);
assert.equal(readBudget(["Keep the whole deck under $60."]).limits.Total?.max,5999);
assert.deepEqual(tallyBudget(budget,[{name:"Unpriced",count:1,land:true}],"date").unknown,["Unpriced"]);
assert.throws(()=>budgetInstructions({...emptyBudget,Lands:{min:"20",max:"10"}}));
assert.throws(()=>budgetInstructions({...emptyBudget,Total:{min:"",max:"50"},Nonlands:{min:"90",max:""}}));
const before={primaryArchitectRequirement:"role",primaryRole:"Mill doubler",secondaryRoles:["tribal body"],structuralNecessity:"REQUIRED",name:"Lost, the Old",oracleId:"lost"};
const slot=bracketReplacement(before as any,{oracleId:"keep",name:"Keep",typeLine:"Instant",oracleText:"Draw a card."} as any);
assert.equal(slot.primaryRole,"Instant");assert.deepEqual(slot.secondaryRoles,[]);
assert.ok(mentionsRemoved("Use Lost’s next trigger",["Lost, the Old"]));
const deck=pruneDraft({commander:{name:"Leader",oracleId:"A"},nonlands:[slot],landCount:1,lands:[{name:"Island",copies:1}],expectedPlayPattern:"Use Lost. Then draw.",primaryWinPaths:["Lost can win"],secondaryWinPaths:[],structuralNecessities:[],replaceableFlex:[]} as any,["Lost, the Old"]);
assert.equal(deck.expectedPlayPattern,"Then draw.");assert.deepEqual(deck.primaryWinPaths,[]);
const verdict={grade:"B",classification:"OPTIONAL_REFINEMENT",reasoningSummary:"Updated."};
const make=(reviewed:any)=>buildProofChainV111({buildInput:{},architectRaw:null,retrievalContract:null,candidateDictionary:null,constructorInput:null,constructorRaw:null,canonicalizedDeck:deck,validation:null,headProfessorInputDeck:reviewed,headProfessorResponse:verdict});
const old={...deck,nonlands:[before]};
assert.equal(make(old).headProfessorDeckMatch,false);
const repaired=repairArchitectSlotCountsV11({landPlan:{target:36},constructionBudget:{landSlots:36,nonlandSlots:63},cardRequirements:[{id:"x_command_zone_engine",count:1},{id:"land_fuel",count:63}]});
assert.equal(repaired.plan.cardRequirements?.length,1);
async function run(){
 for(const reviewed of [old,deck]){
  const artifacts:Record<string,unknown>={"canonicalized-deck.json":deck,"head-professor-response.json":verdict,"head-professor-prompt.json":{user:JSON.stringify({commander:deck.commander,constructedDeck:reviewed})}};
  const out=await rehydrateSolDirectedBuildResultV1({job:{proofChain:make(deck),userInputs:{}} as any,readArtifact:async name=>artifacts[name]??null});
  assert.equal(out!.result.reviewPending,reviewed===old);
  const changed=await rehydrateSolDirectedBuildResultV1({job:{proofChain:make(deck),userInputs:{bracket:4}} as any,readArtifact:async name=>artifacts[name]??null});
  assert.equal(changed!.result.reviewPending,true);
  assert.equal(out!.result.headProfessor?.grade,reviewed===old?undefined:"B");
 }
 console.log("PASS · live list integrity, role replacement, mill output and budget boundaries");
}
run().catch(e=>{console.error(e);process.exitCode=1});
