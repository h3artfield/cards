/* eslint-disable @typescript-eslint/no-require-imports */
// Local replay of the build-stage land pool + tuner only. No API keys, model
// calls or saved list writes. Use existing catalog and offline deck fixtures.
const assert = require("node:assert/strict");
const {setup}=require("./audit-saved-fit.cjs");
const {manaChange}=require("../src/lib/professor-deck-editor/mana-health");
const {tuneBuildMana,pairedManaTrial}=require("../src/lib/deck-synthesis/professor-build-mana");
const {runSolDirectedRetrievalV11}=require("../src/lib/deck-synthesis/professor-sol-directed-retrieval-v1-1");
const {loadDeckResolutionCatalog}=require("./lib/load-deck-resolution-catalog");
const lists=require("../.cache/local-playtests/lists.json");

async function main(){
  await setup();
  const catalog=await loadDeckResolutionCatalog();
  const prices=new Map();
  const file=require("node:fs").readFileSync(".cache/local-playtests/oracle-dec16.jsonl.gz");
  for(const line of require("node:zlib").gunzipSync(file).toString().trim().split("\n")){
    const item=JSON.parse(line);
    const usd=Number(item.prices?.usd??item.prices?.usd_foil);
    if(usd>0 && item.games?.includes("paper") && !item.digital)prices.set(item.name,Math.round(usd*100));
  }
  const totals={attempted:0,ready:0,tuned:0,swaps:0,tested:0,dips:0,meanDelta:0,counts:{}};
  const pools=new Map();
  for(const {cards,target} of lists){
    totals.attempted++;
    const leaders=cards.filter(c=>c.isCommander).map(c=>({...c,colorIdentity:catalog.byOracleId.get(c.oracleId)?.colorIdentity??[]}));
    const [commander,partner]=leaders;
    if(!commander)continue;
    const identity=[...new Set(leaders.flatMap(c=>c.colorIdentity))];
    const deck={commander,partner,nonlands:cards.filter(c=>!c.isCommander&&!c.land).flatMap(c=>Array(c.quantity).fill(c)),
      lands:cards.filter(c=>c.land&&!c.isCommander).map(c=>({name:c.name,copies:c.quantity}))};
    deck.landCount=deck.lands.reduce((n,c)=>n+c.copies,0);
    const total=deck.landCount+deck.nonlands.length+leaders.length;
    if(total!==100)continue;
    const cache=identity.join("")+"-"+target;
    if(!pools.has(cache)){
      const retrieval=runSolDirectedRetrievalV11({catalog,commander:{...commander,colorIdentity:identity},
        requestedBracket:target,contract:{cardRequirements:[],landPlan:{},comboAndPowerGuardrails:{},strategicThesis:"",landSlotsRequired:deck.landCount}});
      pools.set(cache,retrieval.landPool);
    }
    const landPool=pools.get(cache);
    const original=JSON.stringify(deck);
    const accepts=trial=>trial.lands.reduce((n,c)=>n+c.copies,0)===deck.landCount;
    const args={deck,catalog,landPool,accepts,budget:{remaining:Infinity,cents:name=>prices.get(name)}};
    const result=tuneBuildMana(args);
    assert.equal(original,JSON.stringify(deck));
    if(!result.before.reliable)continue;
    totals.ready++;
    if(!result.changes.length)continue;
    assert.ok(accepts(result.deck));
    assert.ok(result.after.score>result.before.score);
    assert.ok(result.after.ramp>=result.before.ramp);
    assert.ok(result.after.tapped<=result.before.tapped);
    assert.ok(result.after.deadFetches<=result.before.deadFetches);
    assert.ok(!manaChange(result.before,result.after).risk);
    for(const s of result.swaps){
      assert.ok(!["Rainbow Vale","Tarnished Citadel","Blazemire Verge","Grove of the Burnwillows"].includes(s.add));
      const added=landPool.entries.find(e=>e.name===s.add);
      assert.ok(added && catalog.paperByOracleId.get(added.oracleId)?.paperEligible);
      assert.ok(catalog.byOracleId.get(added.oracleId).colorIdentity.every(color=>identity.includes(color)));
      assert.ok(result.deck.lands.find(l=>l.name===s.add).copies<=added.maxCopies);
      totals.counts[s.add]=(totals.counts[s.add]??0)+1;
    }
    if(!totals.tuned){
      assert.equal(tuneBuildMana({...args,accepts:()=>false}).changes.length,0);
      assert.equal(tuneBuildMana({...args,preferences:"Keep my lands"}).changes.length,0);
      assert.equal(tuneBuildMana({...args,prohibitedOracleIds:landPool.entries.map(e=>e.oracleId)}).changes.length,0);
      assert.equal(tuneBuildMana({...args,budget:{remaining:0,cents:()=>undefined}}).changes.length,0);
      const flat=tuneBuildMana({...args,budget:{remaining:0,cents:args.budget.cents}});
      assert.ok(flat.swaps.reduce((sum,s)=>sum+prices.get(s.add)-prices.get(s.cut),0)<=0);
      const locks=JSON.stringify(deck.lands.map(c=>c.name));
      assert.equal(tuneBuildMana({...args,preferences:locks}).changes.length,0);
    }
    totals.tuned++;
    totals.swaps+=result.swaps.length;
    const paired=pairedManaTrial(deck,catalog,result.swaps,2500,39187);
    if(paired.before.commander!=null){
      const delta=paired.after.commander-paired.before.commander;
      totals.tested++;
      totals.meanDelta+=delta;
      if(delta<-.5){
        totals.dips++;
        console.log(JSON.stringify({commander:commander.name,delta,changes:result.changes}));
      }
    }
  }
  if(totals.tested)totals.meanDelta=Number((totals.meanDelta/totals.tested).toFixed(2));
  console.log(JSON.stringify(totals));
  assert.ok(totals.tuned>0);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
