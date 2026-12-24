// Offline. Run with node scripts/audit-saved-fit.cjs --selftest
import assert from "node:assert/strict";
import { assessFit } from "../src/lib/professor-deck-editor/fit-assessment";
import { fitLens, type Brief } from "../src/lib/professor-deck-editor/deck-fit";
import { diagnose, type Piece, type Target } from "../src/lib/professor-deck-editor/workshop";

function build():Piece[] {
  return Array.from({length:100},(_,i)=>({
    name:"Piece "+i, key:"p"+i, oracleId:"o"+i, quantity:1,
    oracleText:i>=36&&i<46?"Draw a card.":i===46?"Draw a card. Counter target spell.":"",
    typeLine:i>=1&&i<=35?"Land":i===0||i>=60?"Creature — Pirate":"Instant",
    land:i>=1&&i<=35, isCommander:i===0, roles:[], mv:2,
  }));
}
const cards=build();
const brief:Brief={mode:"type",terms:"Pirate"};
function check(cards:Piece[],target:Target,brief:Brief,sets?:Map<string,string>){
  const lens=fitLens(cards,brief,sets);
  return assessFit(cards,lens,diagnose(cards,target,[]),true).summary;
}
const exhibition=check(cards,1,brief);
const clash=check(cards,3,brief);
assert.equal(exhibition.score,41);
assert.equal(exhibition.coreSlots,100);
assert.equal(clash.theme,exhibition.theme);
// 35 lands, ten draw slots, then a dual spell allocated to interaction.
assert.equal(clash.coreSlots,54);
const reordered=check([...cards].reverse(),3,brief);
assert.deepEqual(reordered,clash);
const tenExtraDraw=cards.map((c,i)=>i>=47&&i<57?{...c,oracleText:"Draw a card."}:c);
assert.equal(check(tenExtraDraw,3,brief).coreSlots,54);
assert.equal(check(cards,3,{mode:"text",terms:"Hippopotamus"}).score,0);
const strict:Brief={mode:"edition",terms:"",sets:"SEA",selectedOnly:true};
const prints=new Map(cards.map((c,i)=>[c.name,i>=60?"SEA":"NOT"]));
const printOnly=check(cards,3,strict,prints);
assert.equal(printOnly.coreSlots,100);
assert.equal(printOnly.themePoints,40);
assert.equal(printOnly.play,clash.play);
assert.equal(printOnly.supportCredit,0);
for(const bracket of [1,2,3,4,5] as const){
  const base=check(cards,bracket,brief);
  const themed=new Map<string,string>();
  let previous=base.score!;
  for(const row of cards){
    themed.set(row.name,"SEA");
    const next=check(cards,bracket,{...brief,sets:"SEA",selectedOnly:true},themed);
    assert.equal(next.play,base.play);
    assert.ok(next.score!>=previous&&next.score!<=100);
    previous=next.score!;
  }
}
const nearlyEmpty=[cards[0],{...cards[1],quantity:98},cards[89]];
assert.ok(check(nearlyEmpty,3,brief).score!<100);
assert.equal(check(cards.slice(1),3,brief).score,null);
assert.equal(check(cards.slice(0,-1),3,brief).score,null);
// A single direct home for a generic staple cannot recruit half the list.
const sparse=cards.map((c,i)=>i===0?c:{...c,typeLine:c.land?"Land":"Creature — Ape"});
const links=sparse.slice(40).map(c=>({from:c.name,to:sparse[0].name,reason:"Specific connection",strength:1}));
const sparseFit=assessFit(sparse,fitLens(sparse,brief),{...diagnose(sparse,3,[]),links},true);
assert.ok(sparseFit.summary.themePoints<=2+1e-6);
const lead=(oracleText:string)=>({...cards[0],oracleText,typeLine:"Legendary Enchantment Creature — God"});
const spell=(typeLine:string,oracleText:string,manaCost:string)=>({...cards[1],land:false,typeLine,oracleText,manaCost});
const devotion=lead("As long as your devotion to blue is less than five, this isn't a creature.");
const shrine=spell("Enchantment","","{1}{U}{U}");
const hybrid={...shrine,manaCost:"{U/B}{U}"};
const faith=fitLens([devotion,shrine,hybrid],{mode:"plan",terms:""});
assert.equal(faith.grade(shrine),1);
assert.equal(faith.grade({...shrine,typeLine:"Instant"}),0);
assert.equal(faith.grade({...shrine,manaCost:"{B}{B}"}),0);
const tapper=lead("You may tap or untap target permanent.");
const ability=spell("Artifact","{T}: Draw a card.","{3}");
const tapLens=fitLens([tapper,ability,{...ability,name:"B"}],{mode:"plan",terms:""});
assert.equal(tapLens.grade(ability),1);
assert.equal(tapLens.grade({...ability,land:true,typeLine:"Land",oracleText:"{T}: Add {U}."}),0);
const forge=lead("Search your library for an artifact card.");
const fabrication=fitLens([forge,ability,{...ability,name:"B"}],{mode:"plan",terms:""});
assert.equal(fabrication.grade(ability),1);
assert.equal(fabrication.grade(spell("Instant","Destroy target artifact.","{1}{R}")),0);
console.log("Fit calibration passed for role overlap, strict editions, neutral infrastructure, order stability and 500 incremental print selections.");
