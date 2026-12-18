// Offline assertions from unscripted play. No model calls or customer data.
import assert from "node:assert/strict";
import {roleAudit,printedRoleMembers} from "../src/lib/professor-deck-editor/role-audit";
import {sacrificeLadder} from "../src/lib/professor-deck-editor/verify-advice";
import {nextSuggestions,withTurn} from "../src/lib/professor-deck-editor/conversation-memory";
import {checkTools,spendingCeiling} from "../src/lib/professor-deck-editor/assistant-tools";
import {resultContext,readResultContext,estimateResults,exactCart,resultPicks,verifySavedSlots,type ResultMemory} from "../src/lib/professor-deck-editor/result-memory";
import {twoTurnMana} from "../src/lib/professor-deck-editor/early-mana";
import {activatedCosts,castingTiming} from "../src/lib/professor-deck-editor/coach-facts";
import {catalogLeads,manaAndRemoval} from "../src/lib/professor-deck-editor/catalog-leads";
import {matchingOffers,scopeBridgeTargets,planCart,type BridgeRow} from "../src/lib/professor-deck-editor/deck-bridge";
import type {ThemeCard} from "../src/lib/professor-deck-editor/retheme";

const listing=(id:string,printing:string,finish="foil",maxQuantity=1,unitPrice=2)=>({
  inventoryItemId:id,name:"Stone",scryfallId:printing,finish,condition:"NM",quantity:0,maxQuantity,unitPrice
});
const a=listing("1","a"),b=listing("2","b"),c=listing("3","a","nonfoil"),d=listing("4","a");
assert.deepEqual(matchingOffers([a,b,c],2),[]);
assert.deepEqual(matchingOffers([a,b,c,d],2),[a,d]);
const pair=listing("5","c","foil",2,3);
assert.deepEqual(matchingOffers([a,b,c,pair],2),[pair]);
assert.deepEqual(matchingOffers([{...a,finish:undefined},{...d,finish:undefined}],2),[]);
const row={offers:[a,b,c],owned:1,card:{name:"Stone",quantity:1},held:[]} as BridgeRow;
assert.equal(planCart(scopeBridgeTargets([row],{quantity:2,samePrinting:true})).count,0);
assert.equal(planCart(scopeBridgeTargets([row],{quantity:2,samePrinting:true,missing:true}),true).count,1);
const changes=[{remove:"Old A",add:"Stone"},{remove:"Old B",add:"Signet"}];
assert.deepEqual(nextSuggestions(changes,[changes[0]]),changes);
const pool=changes.map(({add:name})=>({name,ci:[]} as unknown as ThemeCard));
const requestPair=checkTools([{type:"hold",cards:["Stone"],quantity:2}],null,pool,[],null,false,undefined,"two MATCHING printings or no deal");
assert.equal(requestPair[0].samePrinting,true);
const option=(name:string,ci:string[],mv:number,text:string)=>({name,ci,mv,text,types:"Enchantment"} as ThemeCard);
const onEntry="Whenever another creature you control enters, this enchantment deals 1 damage to each opponent.";
const leads=[option("Already in",["R"],2,onEntry),option("Red",["R"],4,onEntry),
  option("Too pricey",["R"],5,onEntry),option("Off color",["U"],2,onEntry),
  option("Separate",["R"],2,"Whenever a creature you control enters, gain 1 life. Whenever a creature dies, each opponent loses 1 life.")];
const ev=catalogLeads("Suggest enchantments under five mana to punish creatures entering",leads,["Already in"],["R"]);
assert.deepEqual(ev?.map(c=>c[0]),["Red"]);
assert.deepEqual(manaAndRemoval([...leads,option("Treasure",["R"],3,"Whenever this creature attacks, create a Treasure token.")]),["Treasure"]);
const order=(name:string)=>checkTools([{type:"hold",cards:[name],missing:true}],null,pool,[],199,false,
  undefined,"the second one under 2 bucks",undefined,null,changes);
assert.equal(order("Signet")[0].maxSubtotal,1.99);
assert.throws(()=>order("Stone"));
assert.equal(spendingCeiling("under two bucks"),199);
assert.equal(spendingCeiling("I can spend 5 total"),500);
assert.equal(spendingCeiling("offer is now the full $1.58"),158);
assert.equal(spendingCeiling("within a twenty"),2000);
const dollars=checkTools([{type:"hold",cards:["Stone"],quantity:1,maxSubtotal:19.99}],null,pool,[],2000,false,undefined,"within a twenty");
assert.equal(dollars[0].maxSubtotal,20);
const [single]=checkTools([{type:"inspect",name:"Stone",missing:true,quantity:1}],null,pool,[],null,false);
assert.deepEqual(single,{type:"inspect",cards:["Stone"],scope:"named",missing:true,quantity:1});
assert.throws(()=>checkTools([{type:"cart",name:"Stone"}],null,pool,[],null,false));
assert.throws(()=>checkTools([{type:"inspect",name:"Unavailable"}],null,pool,[],null,false));
const repeated=checkTools([{type:"inspect",cards:["Stone","Signet"],from:"binder",quantity:1,missing:true},
  {type:"inspect",cards:["Signet"]}],null,pool,[],null,false);
assert.deepEqual(repeated.flatMap(t=>t.cards),["Stone","Signet"]);
const rows=["Alpha","Bravo","Charlie"].map((name,i)=>({name,id:"id"+i,inventoryItemId:"offer"+i,price:[1.61,1.92,3.71][i],
    set:"EX",number:String(i+1),available:3,onlineQty:3,finish:"nonfoil"}));
const display:ResultMemory={source:"shop",shown:3,rows,remembered:[1]};
const saved=withTurn({results:display,messages:[]},"nice, save the first as my favorite","Saved").saved!;
assert.equal(saved.rows[0].inventoryItemId,"offer0");
const tools=(raw:unknown)=>checkTools(raw,null,[],[],null,false,readResultContext(resultContext(display)),"",readResultContext(resultContext(saved)));
const distribution={type:"resultEstimate",cards:["1","2","3"],quantities:[1,1,"rest"],totalCopies:8,maxSubtotal:11};
assert.deepEqual(tools([distribution])[0].resultQuantities,[1,1,6]);
assert.throws(()=>tools([{...distribution,quantities:[8,8,8]}]));
assert.throws(()=>tools([{...distribution,quantities:[1,"rest","rest"]}]));
assert.throws(()=>tools([{...distribution,totalCopies:2}]));
assert.throws(()=>tools([{...distribution,totalCopies:102}]));
const combined=tools(["resultEstimate","resultHold"].flatMap(type=>[{type,from:"saved",cards:[1],maxSubtotal:5},{type,cards:[3]}]));
assert.equal(combined.length,1);
const [hold]=combined;
assert.equal(hold.type,"resultHold");
verifySavedSlots(display,saved,hold);
assert.throws(()=>verifySavedSlots(display,{...saved,rows:[{...rows[0],price:2}]},hold));
assert.throws(()=>exactCart(resultPicks(display,hold),rows,[],hold),/0\.32 over/);
const [estimate]=tools([{type:"resultEstimate",cards:[1,2],quantity:2,maxSubtotal:6}]);
assert.equal(estimateResults(resultPicks(display,estimate),rows,estimate).delta,1.06);
assert.throws(()=>exactCart(resultPicks(display,estimate),rows,[],estimate),/estimate only/);

// Exhaustively enumerate every 9-card subset of a 15-card test library,
// independently of the combinations formula used by the coach.
for(const [lands,one,two] of [[0,1,2],[1,1,0],[1,0,1],[5,1,3],[10,0,5],[4,0,0]]){
  let total=0,hits=0;
  for(let hand=0;hand<1<<15;hand++){
    let n=0,l=0,cheap=0,pair=0;
    for(let i=0;i<15;i++)if(hand&(1<<i)){
      n++;if(i<lands)l++;else if(i<lands+one)cheap++;else if(i<lands+one+two)pair++;
    }
    if(n===9){total++;if((l>=1&&cheap)||(l>=2&&pair))hits++;}
  }
  assert(Math.abs(twoTurnMana(15,lands,one,two)-hits/total)<1e-10);
}
const roleCard=(name:string,text:string,mv=1,ci=["G"])=>({name,id:name,text,mv,ci,types:"Creature",cost:"{G}"} as ThemeCard);
const candidates=[
  roleCard("Draw","Whenever this creature attacks, draw a card.",3),
  roleCard("Token","Create a token with deathtouch."),roleCard("Grant","Target creature gains deathtouch."),
  roleCard("Black","Deathtouch",1,["B"]),roleCard("Large","Deathtouch",2),
  roleCard("First","Reach, vigilance, deathtouch"),roleCard("Second","Deathtouch (Reminder text.)"),
  roleCard("Existing","Deathtouch"),roleCard("Other","Deathtouch as long as you control another creature.")
];
const q="Swap in two more one-drop deathtouchers";
const existing=["Existing","Draw"];
const choices=roleAudit(q,candidates,existing,["G"]);
assert.deepEqual(choices?.candidates?.map(c=>c[0]),["First","Second"]);
assert.ok(choices?.creatures?.find(c=>c[0]==="Draw")?.includes("draw"));
assert.equal(roleAudit(q,candidates,existing,["G"],[{type:"swap",cards:["Existing","First"]}])?.netTitles,0);
assert.equal(roleAudit(q,candidates,existing,["G"],[{type:"swap",cards:["Draw","First"]}])?.netTitles,1);
const recovery=roleCard("Recovery","When this creature enters, return target card from your graveyard to your hand.",4);
const recovery2=roleCard("Recovery2","When this creature enters, you may return target card from your graveyard to your hand.",3);
const net=roleAudit(q,[...candidates,recovery,recovery2],["Existing","Recovery","Recovery2"],["G"],[
  {type:"swap",cards:["Recovery","First"]},{type:"swap",cards:["Recovery2","Second"]}
]);
assert.deepEqual(net?.after,{titles:3,atRequestedCost:3});
assert.equal(net?.netTitles,2);
assert.deepEqual(net?.losses,[{label:"graveyard recovery",before:2,after:0,removed:["Recovery","Recovery2"]}]);
assert.match(net?.summary??"",/graveyard recovery · 2 → 0/);
assert.equal(roleAudit("Keep my reach creatures intact. Change only the second swap.",candidates,existing,["G"]),undefined);
const follow=roleAudit("Change swap two, preserve reach. "+q,candidates,existing,["G"]);
assert.equal(follow?.role,"creature with printed deathtouch");
const audited=printedRoleMembers("Count printed deathtouchers",candidates,["Existing","Grant","Other"],[
  {remove:"Existing",add:"Second"}
]);
assert.deepEqual(audited?.rows.map(r=>[r[0],r[4],r[5]]),[["Second",false,true],["Existing",true,false]]);
const tutor=roleCard("Crafter","{T}, Sacrifice an artifact: Search your library for an artifact card with mana value equal to 1 plus the sacrificed artifact's mana value, then shuffle. Activate only as a sorcery.");
const engine={...roleCard("Engine","When this artifact enters or is put into a graveyard from the battlefield, draw a card.",2),types:"Artifact"};
const ladder=sacrificeLadder([tutor],[engine,...candidates,{...engine,name:"Other artifact",types:"Artifact Creature",mv:3}]);
assert.deepEqual(ladder?.tiers,[[2,["Engine"]],[3,["Other artifact"]]]);
assert.match(ladder!.timing,/main phase/);
assert.deepEqual(ladder?.triggers.Engine,[engine.text]);
assert.equal(sacrificeLadder([engine],[engine]),undefined);
const fixture=[{name:"A",types:"Enchantment",text:"{T}: Draw a card."},{name:"B",types:"Instant",text:""}];
assert.deepEqual(activatedCosts(fixture),{A:["{T}"]});
assert.deepEqual(castingTiming(fixture).instantOrFlash,["B"]);
console.log("PASS ordered changes, duplicate inspections, extra copies, price math, cross-list saved printing, ability costs, timing and exhaustive early draw odds");
