/* eslint-disable @typescript-eslint/no-require-imports */
// Public local Oracle snapshot + the same retrieval and constructor bundle as a new build.
// No OpenAI, saved-deck access, Firestore or customer writes.
const assert=require("node:assert/strict");
const {setup}=require("./audit-saved-fit.cjs");
global.fetch=async()=>{throw Error("Network disabled")};
const {planFit,buildFitMatcher,deckFitEvidence,buildPower}=require("../src/lib/deck-synthesis/build-fit-server");
const {resolveCommanderBlueprintFromCatalogV417}=require("../src/lib/deck-synthesis/professor-commander-catalog-v4-17-v1");
const {runSolDirectedRetrievalV11}=require("../src/lib/deck-synthesis/professor-sol-directed-retrieval-v1-1");
const {buildConstructorInputBundleV11}=require("../src/lib/deck-synthesis/professor-sol-directed-constructor-input-v1-1");

const {normalizeSolDirectedBuildUserInputsV111}=require("../src/lib/deck-synthesis/professor-sol-directed-build-types-v1-1-1");
const fs=require("node:fs");
async function main(){
  const defaults={bracket:3,deckTheme:""};
  assert.equal(planFit({},defaults,"the number of Crabs and Starfish you control").brief.terms,"Sea creatures");
  assert.equal(planFit({},{...defaults,deckTheme:"Dwarves"}).brief.terms,"Dwarf");
  assert.equal(planFit({fitCheck:{mode:"performance",terms:""}},{...defaults,deckTheme:"Play to win"}).roleBonus,0);
  assert.equal(planFit({fitCheck:{mode:"type",terms:"Dragon"}},{...defaults,bracket:4}).roleBonus,0);
  assert.equal(planFit({fitCheck:{mode:"art",art:"fish"}},{...defaults,fitRequest:{mode:"artist",terms:"John Avon"}}).brief.terms,"John Avon");
  await setup();
  const catalog=await require("./lib/load-deck-resolution-catalog").loadDeckResolutionCatalog();
  const {contract}=JSON.parse(fs.readFileSync(".cache/homer-architect.json"));

  const results=[];
  for(const [name,theme,proposed] of [
    ["Homer, the Hermit","Sea creatures",{mode:"type",terms:"Starfish",art:"starfish"}],
    ["Miirym, Sentinel Wyrm","Dragon illustrations",{mode:"art",terms:"",art:"dragon"}],
    ["Magda, Brazen Outlaw","Drawn by John Avon",{mode:"artist",terms:"John Avon"}],
  ]){
    const commander=resolveCommanderBlueprintFromCatalogV417({catalog,commanderName:name});
    const cardRequirements=name.startsWith("Homer")?contract.cardRequirements:[
      ["ramp","early mana acceleration"],["draw","draw extra cards"],["interaction","destroy target artifact or creature"],["protection","protect creatures"],["threats","creatures that attack"]].map(([requirementId,primaryRole],i)=>({requirementId,primaryRole,requestedCount:[10,10,10,6,26][i],naturalLanguageRequirements:[primaryRole],preferredExamples:[]}));
    const retrievalContract=name.startsWith("Homer")?contract:{...contract,cardRequirements,nonlandSlotsRequired:62,landSlotsRequired:37,strategicThesis:theme,winLines:[],landPlan:{},comboAndPowerGuardrails:{},retrievalRules:[],earlyGamePlan:[],midGamePlan:[],lateGamePlan:[]};
    const base={catalog,commander,contract:retrievalContract,};
    for(const bracket of [1,2,3,4,5]){
      let prior;
      for(const fitPriority of ["performance","theme"]){
        const inputs=normalizeSolDirectedBuildUserInputsV111({commanderOracleId:commander.oracleId,playstyle:"balanced",commanderStyle:"support",deckTheme:theme,winPreference:"",fitPriority,bracket});
        const architectRawPlan={fitCheck:proposed};
        const policy=planFit(architectRawPlan,inputs);
        const matchFit=buildFitMatcher(policy);
        const retrieval=runSolDirectedRetrievalV11({...base,...buildPower(bracket),requestedBracket:bracket,matchFit});
        const ids=retrieval.uniqueNonlandOracleIds, all=ids.map(k=>retrieval.candidateDictionary[k]);
        const matches=all.filter(c=>c.fitPick);
        const prints=matches.filter(c=>c.fitPick.print);
        assert.ok(all.length>0);
        assert.ok(all.every(c=>c.commanderLegal&&!retrieval.prohibitedOracleIds.includes(c.oracleId)&&c.colorIdentity.every(color=>commander.colorIdentity.includes(color))));
        if(fitPriority==="performance"){
          assert.equal(matches.length,0);prior=new Set(ids);continue;
        }
        const bundle=buildConstructorInputBundleV11({commander,bracket,architectRawPlan,retrievalContract,retrieval,deckTheme:theme});
        const payload=JSON.parse(bundle.userPrompt);
        assert.equal(payload.architectRawPlan.fitPolicy.priority,"theme first");
        for(const card of prints)assert.ok(bundle.userPrompt.includes(card.fitPick.print));
        const final={commander,lands:[],nonlands:all.slice(0,5)};
        const evidence=deckFitEvidence(architectRawPlan,final,[commander,...all]);
        assert.ok(evidence.examples.every(e=>[commander,...final.nonlands].some(c=>c.name===e.name)));
        const row={name,bracket,eligible:ids.length,matches:matches.length,prints:prints.length,changed:ids.filter(k=>!prior.has(k)).length,example:prints[0]?.name,edition:prints[0]?.fitPick.print};
        if(bracket===5)assert.equal(row.changed,0);
        results.push(row);console.log(JSON.stringify(row));
      }
    }
  }
  fs.writeFileSync(".cache/build-fit-retrieval.json",JSON.stringify(results,null,2));
  assert.ok(results.some(r=>r.changed>0&&r.prints>0));
}
main().catch(e=>{console.error(e);process.exitCode=1});
