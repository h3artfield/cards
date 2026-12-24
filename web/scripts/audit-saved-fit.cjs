/* eslint-disable @typescript-eslint/no-require-imports */
// node scripts/audit-saved-fit.cjs                  # local test corpus
// node --env-file=.env.local scripts/audit-saved-fit.cjs --read-lodge
// Append --fit-report for individual previews, --vision for image coverage,
// or --recommend for the independent recommendation checks. --preview-spelling
// simulates accepting unique suggested corrections only in the audit process.
// Explicit read-only Firestore + artifact retrieval. Keep all lists, names and
// identifiers in memory. The output is aggregate counts, never account records.
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const mod = require("node:module");
const assert = require("node:assert/strict");
const base = path.resolve(__dirname, "..");
process.chdir(base);
const orig = mod._resolveFilename;
mod._resolveFilename = function(name, ...args){
  return orig.call(this,name.startsWith("@/")?path.join(base,"src",name.slice(2)):name,...args);
};
require.extensions[".ts"] = (m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true},
}).outputText,f);
const admin = require.resolve("../src/lib/firebase/admin");
require.cache[admin] = { loaded:true, exports:{
  getAdminFirestore:()=>null, getAdminStorage:()=>null, isAdminConfigured:()=>false, ensureFirebaseAdmin:()=>false,
}};
const online = process.argv.includes("--read-lodge");
const fast = process.argv.includes("--scores-only");
const totals = {source:online?"Game Lodge · read-only":"offline", fast, attempted:0, duplicateLists:0, incomplete:0, unknown:0, failure:0, scored:0};
const rows = [];
async function readLodge(){
  if(!online)throw Error("Pass --read-lodge explicitly to read the saved lists");
  const {initializeApp,deleteApp,cert}=require("firebase-admin/app");
  const credentials=JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_KEY,"base64").toString());
  assert.equal(credentials.project_id,"trading-card-buyback-dev");
  const app=initializeApp({credential:cert(credentials)});
  const db=require("firebase-admin/firestore").getFirestore(app);
  try{
    const view=(s)=>db.collection(s).where("storeSlug","==","the-game-lodge");
    const [editable,saved]=await Promise.all([
      view("customerEditableDecks").select("buildId","commander","partner","cards","bracket","fitBrief","fitSuggestion").get(),
      view("customerSavedDecks").select("buildId","bracket").get()
    ]);
    const decks=editable.docs.map(s=>s.data());
    const represented=new Set(decks.map(d=>d.buildId).filter(Boolean));
    const bucket=require("firebase-admin/storage").getStorage(app).bucket(process.env.MTG_RAG_BUCKET||process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET||credentials.project_id+".firebasestorage.app");
    Object.assign(totals,{editable:editable.size,saved:saved.size,linked:0,artifacts:0,missingArtifacts:0});
    for(const item of saved.docs){
      const {buildId,bracket}=item.data();
      if(represented.has(buildId)){totals.linked++;continue;}
      if(!buildId||!/^[a-zA-Z0-9_-]+$/.test(buildId)){totals.missingArtifacts++;continue;}
      try{
        const [buffer]=await bucket.file("deck-build-runs/"+buildId+"/canonicalized-deck.json").download();
        const list=JSON.parse(buffer.toString());
        decks.push({bracket,commander:list.commander,partner:list.partner,
          cards:[...list.nonlands,...list.lands].map(c=>({...c,board:"mainboard",copies:c.copies??1}))});
        totals.artifacts++;
      }catch{totals.missingArtifacts++;}
    }
    console.log("Deck records",totals);
    const {repairDeckIdentities}=require("../src/lib/professor-deck-editor/repair-identities-server");
    const spelling=process.argv.includes("--preview-spelling");
    const summaries=decks.map(raw=>repairDeckIdentities(raw,spelling));
    console.log("Identity checks",histogram(summaries.flatMap(s=>s.changes.map(c=>c.kind))),{spellingPreview:spelling});
    const source=summaries.map(s=>s.deck);
    if(process.argv.includes("--manifest"))await require("./lib/saved-fit-art.cjs").manifest(source);
    return source;
  }finally{await db.terminate();await deleteApp(app);}
}
// December oracle text, no customer/AI calls from Workshop or the catalog.
async function setup(){
  const gold=require("./lib/load-golden-catalog-index");
  const {normalizeOracleName}=require("../src/lib/deck-builder/golden-catalog/normalize-name");
  const {normalizeCardName}=require("../src/lib/collection/owned-index");
  const names=new Map();
  gold.loadGoldenCatalogIndex=async()=>{
    const byOracleId=new Map(),byNormalizedName=new Map(),byOracleTextHash=new Map();
    const bulk=require("node:zlib").gunzipSync(fs.readFileSync(".cache/local-playtests/oracle-dec16.jsonl.gz")).toString();
    const face=f=>({name:f.name,power:f.power,toughness:f.toughness,manaCost:f.mana_cost,typeLine:f.type_line,oracleText:f.oracle_text,colors:f.colors});
    for(const line of bulk.trim().split("\n")){
      const r=JSON.parse(line);
      if(!r.oracle_id||["token","art_series","double_faced_token","emblem","reversible_card"].includes(r.layout))continue;
      const c={...face(r),canonicalName:r.name,oracleId:r.oracle_id,oracleText:r.oracle_text||"",manaValue:r.cmc,producedMana:r.produced_mana??[],colorIdentity:r.color_identity??[],layout:r.layout,legalities:r.legalities,keywords:r.keywords,cardFaces:r.card_faces?.map(face)??[],normalizedName:normalizeOracleName(r.name),colors:r.colors??[]};
      byOracleId.set(c.oracleId,c);
      byNormalizedName.set(c.normalizedName,[...(byNormalizedName.get(c.normalizedName)||[]),c]);
      const n=normalizeCardName(c.canonicalName);
      names.set(n,names.has(n)?null:c);
    }
    return {byOracleId,byNormalizedName,byOracleTextHash,cardCount:byOracleId.size,catalogVersion:"2026-12-16",loadedAt:new Date().toISOString()};
  };
  const cat=await require("./lib/load-deck-resolution-catalog").loadDeckResolutionCatalog();
  const get=c=>{
    if(!c?.name)return null;
    const hit=cat.byOracleId.get(c.oracleId)||gold.lookupGoldenByName(cat,c.name)||names.get(normalizeCardName(c.name));
    return {name:hit?.canonicalName??c.name,oracleId:hit?.oracleId??null,colorIdentity:hit?.colorIdentity??[],copies:c.copies??1,board:c.board??"mainboard",cardKey:hit?.oracleId??c.name,markerIds:[],printing:c.printing};
  };
  const {workshopEvidence}=require("../src/lib/professor-deck-editor/workshop-server");
  return async raw=>{
    const deck={commander:get(raw.commander),partner:get(raw.partner),cards:(raw.cards??[]).filter(c=>c.board==="mainboard").map(get),revision:1,markers:[],fitBrief:raw.fitBrief,fitSuggestion:raw.fitSuggestion,bracket:raw.bracket};
    const target=raw.fitBrief?.table??raw.bracket;
    const data=await workshopEvidence(deck,cat);
    return {...data,target,deck,preference:raw.fitBrief};
  };
}
const {diagnose,planChanges}=require("../src/lib/professor-deck-editor/workshop");
const {themesFor,fitLens,selectedSets,discoveryQueue}=require("../src/lib/professor-deck-editor/deck-fit");
const {assessFit}=require("../src/lib/professor-deck-editor/fit-assessment");
const {printChoices,choicePrinting,fitCoachEvidence}=require("../src/lib/professor-deck-editor/fit-coach");
const {exactPrint}=require("../src/lib/professor-deck-editor/deck-fit");
const paper=new Map();
const paperFile=".cache/scryfall-bulk/default_cards-2026-11-03T10-06-59-001+00-00.jsonl.gz";
const seaFile=".cache/fit-sea-printings.json";
const sea=fs.existsSync(seaFile)?JSON.parse(fs.readFileSync(seaFile)):null;
async function loadPaper(){
  const input=fs.createReadStream(paperFile).pipe(require("node:zlib").createGunzip());
  for await(const line of require("node:readline").createInterface({input})){
    const c=JSON.parse(line);
    if(!c.oracle_id||c.lang!=="en"||c.digital||!c.games?.includes("paper")||c.layout==="reversible_card")continue;
    const face=c.card_faces?.[0];
    const image=c.image_uris?.normal||face?.image_uris?.normal;
    const illustration=c.illustration_id||face?.illustration_id;
    const artist=c.artist||face?.artist;
    if(!image||!illustration||!artist)continue;
    const hit={id:c.id,name:c.name,oracleId:c.oracle_id,number:c.collector_number,set:c.set.toUpperCase(),
      setName:c.set_name,language:c.lang,artist,image,illustration,art:false,edition:true};
    if(!paper.has(hit.oracleId))paper.set(hit.oracleId,[]);
    paper.get(hit.oracleId).push(hit);
  }
}

// Controlled edition challenge from public printing metadata. Pick the edition
// with the most alternatives to paper illustrations on this list. Test selecting
// a different illustration of the same rules card, and verify the Professor can
// identify it, preserve artist, and keep gameplay unchanged. No binder writes.
function editionTrial(cards,report,review){
  const options=cards.flatMap(c=>(paper.get(c.oracleId)??[]).filter(p=>p.name===c.name));
  const bySet=new Map();
  for(const p of options){
    if(!bySet.has(p.set))bySet.set(p.set,new Set());
    bySet.get(p.set).add(p.name);
  }
  const set=[...bySet].sort(([k,a],[l,b])=>b.size-a.size||k.localeCompare(l))[0]?.[0];
  if(!set)return null;
  const hits=options.filter(p=>p.set===set);
  const brief={mode:"edition",terms:"",sets:set,selectedOnly:true};
  const deck={cards:cards.map(c=>{
    const alternatives=hits.filter(p=>p.name===c.name);
    const initial=(paper.get(c.oracleId)??[]).find(p=>p.set!==set&&alternatives.every(a=>a.illustration!==p.illustration));
    return {board:"mainboard",name:c.name,printing:initial?choicePrinting(initial):undefined};
  })};
  const prints=selectedSets(deck,{hits,partial:false});
  const packet=fitCoachEvidence(cards,[],brief,prints,report);
  const selected=packet.printingChoices;
  if(!selected.length)return null;
  for(const suggestion of selected){
    const c=cards.find(x=>x.name===suggestion.name);
    const pick=printChoices(c,prints).find(p=>p.id===suggestion.id);
    assert.ok(pick);
    assert.equal(pick.oracleId,c.oracleId);
    assert.equal(pick.set,set);
    assert.equal(pick.number,suggestion.number);
    deck.cards.find(row=>row.name===c.name).printing=choicePrinting(pick);
  }
  const chosen=selectedSets(deck,{hits,partial:false});
  const lens=fitLens(cards,brief,chosen);
  for(const suggestion of selected){
    const c=cards.find(x=>x.name===suggestion.name);
    assert.equal(exactPrint(c,chosen)?.id,suggestion.id);
    assert.equal(chosen.chosen.get(c.name).artist,exactPrint(c,chosen).artist);
    assert.equal(lens.grade(c),1);
    assert.ok(!printChoices(c,chosen).some(p=>p.id===suggestion.id));
  }
  const after=assessFit(cards,lens,report,true).summary;
  assert.equal(after.play,review.summary.play);
  assert.equal(after.matched,selected.length);
  assert.equal(after.themePoints,selected.length);
  assert.ok(after.provisional>packet.provisional);
  return selected.length;
}
const seen=new Set(),recognized=new Set(),confirmed=new Set();
const histogram=(list)=>list.reduce((m,k)=>(m[k]=(m[k]??0)+1,m),{});
const count=xs=>xs.reduce((n,c)=>n+c.quantity,0);
function inspect(data){
  const {cards,pairs}=data;
  const target=[1,2,3,4,5].includes(data.target)?data.target:3;
  const reports=[1,2,3,4,5].map(t=>diagnose(cards,t,pairs));
  // With no player selections, assign no points for alternate printings.
  const brief=data.preference??{...themesFor(cards).initial,selectedOnly:true};
  const prints=data.deck?selectedSets(data.deck):undefined;
  const lens=fitLens(cards,brief,prints);
  const results=reports.map(d=>assessFit(cards,lens,d,true));
  const review=results[target-1];
  const identity=cards.map(c=>[c.isCommander,c.name,c.quantity].join("/")).sort().join("|");
  if(seen.has(identity))totals.duplicateLists++;
  seen.add(identity);
  if(count(cards)!==100||!cards.some(c=>c.isCommander)){
    totals.incomplete++;
    assert.equal(review.summary.provisional,null);
    return;
  }
  if(cards.some(c=>c.unknown)){
    totals.unknown++;
    if(process.argv.includes("--review"))console.log("Unresolved card",cards.filter(c=>c.unknown&&/^[\p{L}\p{M} ',\-/!.]{1,80}$/u.test(c.name)).map(c=>c.name));
    assert.equal(review.summary.provisional,null);
    return cards.filter(c=>c.unknown).map(c=>c.correction).filter(Boolean);
  }
  recognized.add(identity);
  const patterns=require("../src/lib/professor-deck-editor/fit-patterns").findPatterns(cards);
  for(const group of patterns){
    assert.equal(new Set(group.cards).size,group.cards.length);
    const check=fitLens(cards,group.brief);
    for(const name of group.cards)assert.equal(check.grade(cards.find(c=>c.name===name)),1,group.kind+" "+group.name);
  }
  totals.patterns=(totals.patterns??0)+patterns.length;
  totals.multiple=(totals.multiple??0)+Number(patterns.length>=2);
  totals.strategies=(totals.strategies??0)+Number(patterns.some(p=>p.kind==="Strategy"));
  const scores=results.map(r=>r.summary.provisional);
  const control=fitLens(cards,{mode:"type",terms:"Trilobites"});
  const alien=assessFit(cards,control,reports[target-1],true).summary.provisional;
  const r={mode:brief.mode,manual:!!data.preference,target,scores,alien,theme:review.summary.theme,play:review.summary.play,defaults:prints?.size??0,helps:review.helpers.length,flags:reports[target-1].conflicts.length};
  if(!lens.active)r.blank=true;
  if(review.summary.provisional!=null){totals.scored++;confirmed.add(identity)}
  if(process.argv.includes("--review")&&!data.preference&&cards.some(c=>c.isCommander&&!c.unknown))
    console.log("Proposed",cards.filter(c=>c.isCommander&&!c.unknown).map(c=>c.name).join(" + "),lens.label,scores.join("/"));
  if(!fast){
    r.prints=editionTrial(cards,reports[target-1],review);
    if(sea&&brief.art==="sea-creature"){
      const prints=selectedSets(data.deck??{cards:[]},sea);
      const art=fitCoachEvidence(cards,[],brief,prints,reports[target-1]);
      r.tagged=art.printingChoices.length;
      for(const candidate of art.printingChoices){
        const c=cards.find(x=>x.name===candidate.name);
        const hit=printChoices(c,prints).find(x=>x.id===candidate.id);
        assert.ok(hit.art&&hit.number===candidate.number&&hit.set===candidate.set&&hit.oracleId===c.oracleId);
      }
    }
    const grades=new Map([...cards,...data.pool].map(c=>[c,lens.grade(c)??0]));
    const choices=planChanges(data,target,"Connections",[],"",c=>grades.get(c)??0);
    const queue=discoveryQueue(cards,[...choices,...planChanges(data,target,"Connections",[],""),...planChanges(data,target,"Balance",[],"")],brief,review.fragile.map(g=>g.card.name),prints,target,pairs);
    r.offers=queue.length;
    const deltas=queue.slice(0,3).map(p=>{
      const after=cards.map(c=>c.key===p.out.key?p.add:c);
      const report=diagnose(after,target,pairs);
      const result=assessFit(after,lens,report,true);
      assert.equal(count(after),100);
      assert.ok(!cards.some(c=>c.name===p.add.name));
      const delta=result.summary.provisional==null||review.summary.provisional==null?null:result.summary.provisional-review.summary.provisional;
      if(process.argv.includes("--review")&&(delta<0||result.summary.play<review.summary.play))
        console.log("Trade-off",cards.find(c=>c.isCommander).name,p.out.name,"=>",p.add.name,delta,result.summary.play-review.summary.play);
      return {delta,play:result.summary.play-review.summary.play,newFlag:report.conflicts.some(f=>!reports[target-1].conflicts.includes(f)),add:p.add.name};
    });
    r.changes=deltas;
  }
  rows.push(r);
  if(process.argv.includes("--diagnose-local")&&!online)console.log(cards.find(c=>c.isCommander).name,lens.label,scores.join("/"),"alien",alien,"play",r.play,r.changes?.[0]);
}
async function main(){
  if(process.argv.includes("--verify-art")){
    global.fetch=async()=>{throw Error("Network disabled")};
    await require("./lib/check-saved-art.cjs").verifyArt();
    return;
  }
  if(process.argv.includes("--selftest")){
    require("./test-fit-calibration");
    require("./test-deck-fit");
    return;
  }
  const source=online?await readLodge():JSON.parse(fs.readFileSync(".cache/local-playtests/lists.json"));
  if(process.argv.includes("--manifest")){
    if(!online)throw Error("Pass --read-lodge for the saved-deck manifest");
    if(!process.argv.includes("--vision"))return;
  }
  global.fetch=async()=>{throw Error("Offline analysis")};
  const load=online?await setup():async x=>x;
  if(process.argv.includes("--fit-report")){
    if(!online)throw Error("Pass --read-lodge for live saved-deck references");
    await require("./lib/review-fit-scores.cjs").checkDecks(source,load);
    return;
  }
  if(process.argv.includes("--recommend")){
    if(!online)throw Error("Pass --read-lodge for live saved-deck references");
    await require("./lib/review-recommendations.cjs").checkDecks(source,load);
    return;
  }
  if(process.argv.includes("--vision")){
    if(!online)throw Error("Pass --read-lodge for live saved-deck references or --verify-art for local coverage");
    await require("./lib/check-visual-library.cjs").checkDecks(source,load);
    return;
  }
  if(!fast)await loadPaper();
  for(const item of source){
    totals.attempted++;
    try{
      const data=await load(item);
      const suggestions=inspect(data);
      if(suggestions?.length){
        totals.corrections=(totals.corrections??0)+suggestions.length;
        if(process.argv.includes("--review"))console.log("Correction proposals",suggestions.map(c=>c.name));
        // Simulate accepting suggestions in a fresh in-memory copy only.
        const patched={...item,cards:item.cards.map(c=>{
          const issue=data.cards.find(x=>x.unknown&&x.name===c.name&&x.correction);
          if(!issue)return c;
          return {...c,name:issue.correction.name,oracleId:issue.correction.oracleId,printing:null};
        })};
        const probe=await load(patched);
        const simulated=assessFit(probe.cards,fitLens(probe.cards,{...themesFor(probe.cards).initial,selectedOnly:true}),diagnose(probe.cards,data.target??3,probe.pairs),true);
        if(!probe.cards.some(c=>c.unknown)&&simulated.summary.provisional!=null)
          totals.wouldScoreAfterConfirmation=(totals.wouldScoreAfterConfirmation??0)+1;
      }
    }
    catch(e){totals.failure++;console.log("Error",String(e.name),e.stack?.split("\n").find(line=>line.includes("audit-saved-fit.cjs"))?.split(":").slice(-2).join(":"));}
    if(totals.attempted%10===0)console.log("Checked",totals.attempted);
  }
  const dist=vals=>{
    const v=vals.filter(Number.isFinite).sort((a,b)=>a-b);
    return {n:v.length,min:v[0],median:v[Math.floor(v.length/2)],max:v.at(-1)};
  };
  const changes=rows.flatMap(r=>r.changes??[]);
  Object.assign(totals,{
    targets:histogram(rows.map(r=>r.target)),criteria:histogram(rows.map(r=>r.mode)),
    manual:rows.filter(r=>r.manual).length,selectedPrintRows:rows.reduce((n,r)=>n+r.defaults,0),
    blank:rows.filter(r=>r.blank).length,flagged:rows.filter(r=>r.flags).length,
    exactEditionDecks:rows.filter(r=>r.prints).length,
    exactPrints:rows.reduce((n,r)=>n+(r.prints??0),0),
    taggedSeaOptions:rows.reduce((n,r)=>n+(r.tagged??0),0),
    bands:[0,1,2,3,4].map(i=>dist(rows.map(r=>r.scores[i]))),
    theme:dist(rows.map(r=>r.theme)),play:dist(rows.map(r=>r.play)),
    offTheme:dist(rows.map(r=>r.alien)),
    distinct:seen.size,distinctRecognized:recognized.size,distinctScored:confirmed.size,offers:rows.filter(r=>r.offers).length,
    testedSwaps:changes.length,betterFit:changes.filter(d=>d.delta>0).length,
    drops:changes.filter(d=>d.delta<0).length,betterPlay:changes.filter(d=>d.play>0).length,
    introducedFlags:changes.filter(d=>d.newFlag).length,playLoss:changes.filter(d=>d.play<0).length,
    firstDrop:rows.filter(r=>r.changes?.[0]?.delta<0).length,
    improved:rows.filter(r=>r.changes?.some(c=>c.delta>0)).length,
    mostRepeated:Math.max(0,...Object.values(histogram(rows.flatMap(r=>r.changes?.slice(0,1).map(c=>c.add)??[])))),
  });
  console.log(JSON.stringify(totals,null,2));
  fs.writeFileSync(".cache/fit-audit-"+(online?"lodge":"offline")+(fast?"-scores":"")+".json",JSON.stringify(totals,null,2)+"\n");
  if(totals.failure||totals.missingArtifacts)process.exitCode=1;
}
module.exports={readLodge,setup};
if(require.main===module)main().catch(e=>{console.error("Fit audit aborted",online?[e.name,e.code??"",e.stack?.match(/(\w[\w-]*\.[ct]?js|[\w-]+\.ts):\d+:\d+/)?.[0]]:e);process.exitCode=1;});
