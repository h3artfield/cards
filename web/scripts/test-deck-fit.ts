import assert from "node:assert/strict";
import {sortShelfDecks,defaultShelfView} from "../src/lib/professor-deck-editor/deck-shelf-view";
import {selectedSets,themeSupports,deckFit,parseBrief,discoveryQueue,fitLens,themesFor,type Brief} from "../src/lib/professor-deck-editor/deck-fit";
import {diagnose,planChanges,type Piece} from "../src/lib/professor-deck-editor/workshop";

const card=(name:string, subtype:string, patch:Partial<Piece>={}):Piece=>({
  key:name, name, oracleId:name, typeLine:"Creature — "+subtype, oracleText:"",
  quantity:1, mv:2, land:false, roles:[], isCommander:false, ...patch
});
const chief=card("Leader","Cat",{isCommander:true,oracleText:"Other Mice get +1/+1."});
const mouse=card("Tiny","Mouse",{quantity:4});
const bird=card("Sky","Bird",{oracleText:"Flying"});
const rock=card("Stone","",{typeLine:"Artifact"});
const cards=[chief,mouse,bird,rock,card("Many","Shapeshifter",{oracleText:"Changeling"}),
  card("Island","",{quantity:36,land:true,typeLine:"Basic Land — Island"})];
const brief:Brief={mode:"type",terms:"Mice"};
assert.equal(themesFor(cards).initial.terms,"Mouse");
const lens=fitLens(cards,brief);
assert.equal(lens.read(cards).score,null);
const whole=[...cards.slice(0,-1),{...cards.at(-1)!,quantity:92}];
assert.equal(deckFit(whole).score,null); // an inferred goal is just a suggestion
const measured=diagnose(whole,3,null);
assert.equal(deckFit(whole,brief,undefined,measured).direct,4);
assert.ok((deckFit(whole,brief,undefined,measured).score??0)>0); // partial theme credit even without a proven finish
assert.equal(deckFit(whole,brief).total,100);
assert.equal(deckFit(whole,brief).adjacent,2); // commander mentions mice and Changeling
assert.equal(deckFit([...whole,bird],brief,undefined,measured).score,null);
assert.equal(deckFit(whole.map(c=>c===chief?{...c,isCommander:false}:c),brief,undefined,measured).score,null);
assert.equal(deckFit(whole.map(c=>c===bird?{...c,unknown:true}:c),brief,undefined,measured).score,null);
const link={from:"Stone",to:"Tiny",reason:"A test relation"};
assert.deepEqual(themeSupports(whole,lens,[link,link,{...link,from:"Tiny",to:"Stone"}]).map(g=>[g.card.name,g.count]),[["Stone",1]]);
const sets=new Map(whole.map(c=>[c.name,["Island","Tiny"].includes(c.name)?"AAA":"BBB"]));
const combined={...brief,sets:"aaa"};
assert.equal(deckFit(whole,combined,sets,measured).direct,96); // lands count and no double counting
sets.delete("Island");
assert.equal(deckFit(whole,combined,sets,measured).score,null);
assert.equal(deckFit(whole,combined,sets).unresolved,92);
assert.equal(parseBrief('{"mode":"edition","terms":"","sets":"<bad>"}'),null);
assert.equal(parseBrief('{"mode":"edition","terms":"","sets":"ltr, ltc"}')?.sets,"LTR, LTC");
const testShelf=[null,4,26].map(score=>({fit:{score}})) as unknown as Parameters<typeof sortShelfDecks>[0];
assert.deepEqual(sortShelfDecks(testShelf,{...defaultShelfView,sort:"fit"},new Map()).map(d=>d.fit?.score),[26,4,null]);
assert.equal(lens.read([...cards,card("Missing","",{unknown:true})]).score,null);
assert.equal(fitLens(cards,{mode:"text",terms:"fly"}).grade(bird),0);
assert.equal(fitLens(cards,{mode:"text",terms:"flying"}).grade(bird),1);
assert.equal(fitLens(cards,{mode:"type",terms:"Dragons"}).grade(card("Fire","Dragon")),1);
assert.equal(fitLens(cards,{mode:"text",terms:" , "}).read(cards).score,null);
const pick=(out:Piece,add:Piece,weight=100)=>({out,add,weight,reason:"test"});
const plans=[pick(chief,card("New","Mouse")),pick(bird,mouse),pick(rock,card("Off","Dog")),
  pick(bird,card("Equal","Cat")),pick(bird,card("On","Mouse"),1),pick(mouse,card("Cut","Mouse"))];
assert.deepEqual(discoveryQueue(cards,plans,brief,[]).map(p=>p.add.name),["On","Equal"]);
assert.deepEqual(discoveryQueue(cards,plans,brief,["Sky"]),[]);
const many=[1,2,3,4].map(n=>pick(bird,card("New"+n,"Mouse")));
assert.equal(discoveryQueue(cards,many,brief,[]).length,2);
const selection=card("Filter","",{mv:1,typeLine:"Artifact",oracleText:"{1}: Look at the top three cards of your library."});
const spell=card("Draw","",{typeLine:"Sorcery",mv:1,oracleText:"Draw a card.",roles:["draw"]});
const snow=card("Frost","Mouse",{oracleText:"{S}: Draw a card.",mv:2,roles:["draw"]});
const compare=(out:Piece,add:Piece,land="Basic Land — Island")=>planChanges({
  cards:[chief,out,card("Land","",{typeLine:land,quantity:98,land:true})],
  pool:[add],pairs:[],revision:0
},3,"Balance",[],"");
assert.equal(compare(selection,spell).length,0);
assert.equal(compare(bird,snow).length,0);
assert.ok(compare(bird,snow,"Basic Snow Land — Island").length>0);
console.log("Deck Fit and swap queue checks passed");
import {countedKinds,countingMatch} from "../src/lib/semantic-visualization/creature-language";
import {assessFit} from "../src/lib/professor-deck-editor/fit-assessment";
import {applyDeckEditOpsV1} from "../src/lib/professor-deck-editor/ops-v1";
import {parseDeckEditOpsV1} from "../src/lib/professor-deck-editor/parse-ops-v1";
import type {EditableDeckV1} from "../src/lib/professor-deck-editor/types-v1";
const captain=card("Captain","Crab Druid",{isCommander:true,oracleText:"Landfall — Whenever a land you control enters, any number of target players each mill X cards, where X is twice the number of Crabs, Lobsters, Nautiluses, Starfish, and/or Trilobites you control."});
const sea=themesFor([captain]).initial;
assert.equal(sea.art,"sea-creature");
const kinds=countedKinds(captain.oracleText);
assert.deepEqual(kinds,["Crab","Lobster","Nautilus","Starfish","Trilobite"]);
const shark=card("Fins","Shark");
const wild=card("Wild","Shapeshifter",{oracleText:"Changeling"});
const mix=card("Hybrid","Crab Shark");
const water=[captain,shark,wild,mix,rock,{...cards.at(-1)!,quantity:95}];
const ocean=fitLens(water,{...sea,selectedOnly:true});
assert.equal(ocean.grade(shark),1);
assert.equal(ocean.grade(wild),0);
assert.equal(countingMatch(shark.typeLine,"",kinds),"");
assert.equal(countingMatch(wild.typeLine,wild.oracleText,kinds),"Changeling");
assert.equal(countingMatch(mix.typeLine,"",kinds),"Crab");
assert.equal(countingMatch("Kindred Instant — Crab","",kinds),"");
const at=(target:1|2|3|4|5)=>assessFit(water,ocean,diagnose(water,target,[]),true);
assert.equal(at(1).summary.score,50);
assert.equal(at(1).summary.score,at(1).summary.theme);
assert.equal(at(1).table.interaction,"");
assert.equal(at(1).table.line,"");
assert.equal(diagnose(water,1,[]).floor,1);
assert.equal(at(3).table.profile.name,"Clash");
assert.match(at(3).table.line,/mills 6 per target.*13 land entries/);
assert.ok(at(3).rows.find(r=>r.card.name==="Wild")!.specific.some(l=>l.partner==="Captain"));
assert.equal(at(3).rows.find(r=>r.card.name==="Fins")!.specific.length,0);
assert.equal(at(2).gaps.some(g=>g.job==="Answers"),false);
assert.equal(at(3).gaps.find(g=>g.job==="Interaction")?.target,6);
assert.equal(at(5).table.profile.name,"Unlimited");
assert.equal(at(4).table.profile.support,at(3).table.profile.support);
const artHit={name:rock.name,oracleId:rock.oracleId,id:"print-1",set:"SEA",number:"7",setName:"Ocean",language:"en",image:"https://cards.scryfall.io/test.jpg",art:true,edition:false};
const printIndex={hits:[artHit],partial:false};
const initialDeck={commander:captain,cards:[{name:rock.name,cardKey:rock.key,board:"mainboard"}],revision:0} as unknown as EditableDeckV1;
const initialPrints=selectedSets(initialDeck,printIndex);
assert.equal(fitLens(water,sea,initialPrints).grade(rock),0);
assert.equal(fitLens(water,sea,initialPrints).read(water).unresolved,1);
assert.equal(fitLens(water,{...sea,selectedOnly:true},initialPrints).read(water).unresolved,0);
const printing={scryfallId:artHit.id,setCode:artHit.set,collectorNumber:"7",imageNormal:artHit.image,language:"en"};
function applyPrint(deck:EditableDeckV1,level:string,key=rock.key){
  const ops=parseDeckEditOpsV1([{op:"setFitBrief",brief:sea},{op:"setPrinting",cardKey:key,printing:{...printing,fitArt:{tags:sea.art,level}}}]);
  assert.ok(ops.ok);
  const changed=applyDeckEditOpsV1({deck,ops:ops.ops,now:"2026-12-17"});
  assert.deepEqual(changed.rejected,[]);
  return changed.deck;
}
const featured=applyPrint(initialDeck,"subject");
const detail=applyPrint(featured,"detail");
const absent=applyPrint(detail,"absent");
const printed=(deck:EditableDeckV1)=>fitLens(water,sea,selectedSets(deck,printIndex));
assert.equal(printed(featured).grade(rock),1);
assert.equal(printed(detail).grade(rock),.5);
assert.equal(printed(absent).grade(rock),0);
assert.equal(applyPrint(initialDeck,"subject","o:Captain").commander?.printing?.fitArt?.level,"subject");
assert.equal(fitLens(water,sea,selectedSets(featured,{...printIndex,hits:[{...artHit,number:"8"}]})).grade(rock),0);
assert.equal(fitLens(water,sea,selectedSets(featured,{...printIndex,hits:[{...artHit,oracleId:"different"}]})).grade(rock),0);
const evaluated=[absent,detail,featured].map(d=>assessFit(water,printed(d),diagnose(water,3,[]),true).summary);
assert.equal(evaluated[0].play,evaluated[2].play);
assert.ok(evaluated[0].score!<evaluated[1].score!&&evaluated[1].score!<evaluated[2].score!);
console.log("Table intent, sea creatures, rules and exact printing checks passed");
const dual=card("Two jobs","",{typeLine:"Instant",oracleText:"Counter target spell. Target creature gains hexproof until end of turn."});
const defended=water.map(c=>c===rock?dual:c);
const defensive=assessFit(defended,ocean,diagnose(defended,3,[]),true);
assert.equal(defensive.table.interactive.length,1);
assert.equal(defensive.table.answers,1);
assert.equal(defensive.table.protection,1);
assert.equal(defensive.gaps.find(g=>g.job==="Interaction")?.total,1);
assert.equal(parseBrief(JSON.stringify({...sea,table:5}))?.table,5);
assert.equal(parseBrief(JSON.stringify({...sea,table:6})),null);
const eachCrab=card("Everyone","Crab",{oracleText:"Whenever a land you control enters, each opponent mills three cards."});
const oneCrab=card("Point","Crab",{oracleText:"Whenever a land you control enters, target player mills three cards."});
const exchange=card("Exchange","",{typeLine:"Sorcery",oracleText:"Sacrifice any number of lands. Search your library for up to that many land cards, put them onto the battlefield tapped, then shuffle."});
const mill=card("Burst","",{typeLine:"Sorcery",oracleText:"Each opponent mills fourteen cards."});
const engine=[captain,eachCrab,oneCrab,exchange,mill,water.at(-1)!];
const example=(list:Piece[])=>assessFit(list,ocean,diagnose(list,3,[]),true).table.sequence;
assert.match(example(engine),/36 \+ 18 \+ 6 = 60 cards.*leaves 1 each/);
assert.doesNotMatch(example(engine.filter(c=>c!==mill)),/Burst/);
const smaller=example(engine.filter(c=>c!==oneCrab));
assert.doesNotMatch(smaller,/Point/);
assert.match(smaller,/24 \+ 18 = 42 cards.*leaves 19 each/);
assert.equal(example(engine.filter(c=>c!==exchange)),"");
console.log("Distinct interaction and final-list mill scenarios passed");
import {createEditableDeckFromBuildV1} from "../src/lib/professor-deck-editor/from-build-v1";
const imported=createEditableDeckFromBuildV1({job:{userId:"offline",buildId:"example",commanderName:"Captain",bracket:3},result:{status:"COMPLETE",commander:captain,constructedDeck:{nonlands:[],lands:[]},architectPlan:{fitCheck:{mode:"type",terms:"Crab",art:"crab",title:"Tidal Mill"}}},now:"2026-12-23"} as unknown as Parameters<typeof createEditableDeckFromBuildV1>[0]);
assert.ok(imported.ok);
assert.equal(imported.deck.fitSuggestion?.terms,"Sea creatures");
assert.equal(imported.deck.fitBrief,undefined);
console.log("Build theme handoff passed");
import {findPatterns} from "../src/lib/professor-deck-editor/fit-patterns";
const smiths=[card("Smith","Dwarf Artificer",{oracleText:"Create a Treasure token.",quantity:4}),card("Miner","Dwarf",{oracleText:"Create two Treasure tokens."}),bird];
const rankedThemes=findPatterns(smiths,new Map([["Smith","A. Painter"],["Miner","A. Painter"]]));
for(const name of ["Dwarf","Treasure","Token creation","A. Painter"]){
  const found=rankedThemes.find(p=>p.name===name);
  assert.deepEqual(found?.cards,["Smith","Miner"]);
  assert.ok(parseBrief(JSON.stringify(found?.brief)));
}
assert.equal(parseBrief('{"mode":"performance","table":9}'),null);
assert.equal(fitLens(water,{mode:"performance",terms:""}).read(water).score,null);
const illustrator={mode:"artist",terms:"A. Painter"} as const;
assert.equal(fitLens(smiths,illustrator,Object.assign(new Map(),{artists:new Map([["Smith","A. Painter"]])})).grade(smiths[0]),0);
assert.equal(fitLens(smiths,illustrator,Object.assign(new Map(),{chosen:new Map([["Smith",{artist:"A. Painter"}]])})).grade(smiths[0]),1);
console.log("Distinct theme ranking, illustrator evidence and performance mode passed");
