/* eslint-disable @typescript-eslint/no-require-imports */
// node scripts/test-professor-swap-safety.cjs [--saved]
// All tests run in memory with the account and cloud adapters disabled.
const assert=require("node:assert/strict");
require("./audit-saved-fit.cjs");
const {diagnose,jobsOf,planChanges}=require("../src/lib/professor-deck-editor/workshop");
const {discoveryQueue,themesFor}=require("../src/lib/professor-deck-editor/deck-fit");
const {hasRecoveryTarget,losesOpeningPlay,repeatableSelection,combatReuseNote}=require("../src/lib/professor-deck-editor/swap-guards");
const piece=(name,mv,typeLine,oracleText,extra={})=>({
  name,key:name,oracleId:name,mv,typeLine,oracleText,roles:[],quantity:1,land:false,isCommander:false,...extra,
});
const selector=piece("Library selector",1,"Artifact","{1}: Look at the top three cards of your library, then put them back in any order.\n{T}: Draw a card, then put this artifact on top of its owner's library.",{roles:["card_draw"]});
const dragon=piece("Attack payoff",5,"Creature — Dragon","Flying\nWhenever this creature attacks, mill four cards. You may cast an instant or sorcery spell from your graveyard with mana value 4 or less without paying its mana cost.",{manaCost:"{4}{U}"});
const spell=piece("Spell",2,"Instant","Draw two cards.");
const big=piece("Late spell",6,"Sorcery","Draw four cards.");
const saga=piece("Narrow recovery",2,"Creature — Human","{T}: Return target Saga card with mana value X from your graveyard to the battlefield.");
const leader=piece("Leader",6,"Legendary Creature — Dragon","Whenever another nontoken Dragon you control enters, create a token that's a copy of it, except the token isn't legendary.",{isCommander:true});
const land=piece("Island",0,"Basic Land — Island","{T}: Add {U}.",{land:true,quantity:38,produces:["U"]});
const bodies=Array.from({length:59},(_,i)=>piece("Dragon "+i,5,"Creature — Dragon","Flying"));
const cards=[leader,selector,spell,land,...bodies];
const data={cards,pool:[dragon,big,saga],pairs:[],revision:1};
assert.equal(repeatableSelection(selector),true);
assert(!jobsOf(selector).includes("Draw"));
assert(!jobsOf(dragon).includes("Recovery"));
assert(!jobsOf(piece("Watcher",2,"Creature","Whenever you cast a spell from your graveyard, draw a card.")).includes("Recovery"));
assert(jobsOf(piece("Regrowth",2,"Sorcery","Return target card from your graveyard to your hand.")).includes("Recovery"));
assert(!hasRecoveryTarget(saga,cards));
assert(hasRecoveryTarget(saga,[...cards,piece("Story",3,"Enchantment — Saga","")]));
assert(!hasRecoveryTarget(dragon,[big]));
assert.match(combatReuseNote(dragon,[spell,big]),/1 library card matches/);
assert(losesOpeningPlay(selector,dragon,3));
assert(losesOpeningPlay(selector,spell,3));
assert(!losesOpeningPlay(selector,{...selector,name:"Another selector"},3));
const goals=["Connections","Balance","Recovery","Draw","Ramp","Answers","Protection"];
for(const goal of goals){
  const plans=planChanges(data,3,goal,[],"");
  assert(!plans.some(p=>p.out===selector));
  assert(!plans.some(p=>p.add===saga));
}
const stale={out:{...selector,oracleText:"",mv:6},add:dragon,weight:100,reason:"Old suggestion"};
assert.deepEqual(discoveryQueue(cards,[stale],themesFor(cards).initial,[],undefined,3,[]),[]);
assert.equal(diagnose(cards.map(c=>c===selector?dragon:c),3,[]).groups.find(g=>g.job==="Recovery").total,0);
const explicit=planChanges({...data,pool:[dragon]},3,"Connections",[],selector.name);
assert.match(explicit[0].reason,/repeatable early card selection/);
assert.match(explicit[0].reason,/rises from 1 to 5/);
assert.match(explicit[0].reason,/requires an attack/);
console.log("PASS role-targeted and stale swaps, early selection, legal recovery targets and focused trade-offs");

if(process.argv.includes("--saved")){
  const raw=require("../.cache/local-playtests/lists.json");
  const results={lists:raw.length,roleOffers:0,queued:0,withQueue:0,jumps:0,earlyLoss:0};
  for(const deck of raw){
    const proposals=[];
    for(const goal of goals){
      const plans=planChanges(deck,deck.target,goal,[],"");
      if(goal==="Balance"||goal==="Connections")proposals.push(...plans);
      for(const {out,add} of plans)if(out){
        results.roleOffers++;
        if(!add.land&&out.mv!=null&&out.mv<=2&&add.mv>out.mv+2)results.jumps++;
        if(repeatableSelection(out)&&!repeatableSelection(add))results.earlyLoss++;
      }
    }
    const queue=discoveryQueue(deck.cards,proposals,themesFor(deck.cards).initial,[],undefined,deck.target,deck.pairs);
    results.queued+=queue.length;
    results.withQueue+=Number(!!queue.length);
    for(const {out,add} of queue)assert(!losesOpeningPlay(out,add,deck.target));
  }
  console.log(results);
  assert.equal(results.jumps,0);
  assert.equal(results.earlyLoss,0);
}
