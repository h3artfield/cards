/* eslint-disable @typescript-eslint/no-require-imports */
// From web: node scripts/test-fit-leader.cjs. No account, database or model calls.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, file) => module._compile(
  ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true},
  }).outputText, file);
global.fetch = async () => { throw Error("Unexpected network access"); };
const {applyDeckEditOpsV1} = require("../src/lib/professor-deck-editor/ops-v1");
const {deckCardKeyV1} = require("../src/lib/professor-deck-editor/types-v1");
const {leaderArt} = require("../src/lib/professor-deck-editor/fit-vision");

const id = "11111111-1111-1111-1111-111111111111";
const other = "22222222-2222-2222-2222-222222222222";
const oracleId = "33333333-3333-3333-3333-333333333333";
const crop = "https://cards.scryfall.io/art_crop/front/1/1/" + id + ".jpg?1234";
const printing = {scryfallId:id,setCode:"SEA",collectorNumber:"14",language:"en",imageNormal:crop};
const alternate = {...printing,scryfallId:other,collectorNumber:"28",imageNormal:crop.replace(id,other)};
const commander = {oracleId,name:"Day // Night",colorIdentity:["U"],printing};
const partner = {oracleId:"mate",name:"Mate",colorIdentity:["G"]};
const spell = {oracleId:"ship",name:"Rowboat",board:"mainboard",copies:1};
const theme = {title:"Fleets",terms:"Ship",mode:"text",art:"ship",table:3,selectedOnly:true};
const deck = {revision:1,commander,partner,cards:[{...spell,cardKey:deckCardKeyV1(spell)}],
  fitSuggestion:{mode:"art",art:"sun"},fitBrief:{...theme,style:"Golden light"}};
const reprint = (row, selected) => ({op:"setPrinting",cardKey:deckCardKeyV1(row),printing:selected});
const edit = (op, source = deck) => {
  const result = applyDeckEditOpsV1({deck:source,ops:[op],now:"2026-01-01T00:00:00Z"});
  assert.deepEqual(result.rejected,[]);
  return result.deck;
};
for (const operation of [
  reprint(commander,alternate), reprint(commander,null), reprint(partner,alternate),
  {op:"setCommander",name:"Captain",oracleId:"captain",colorIdentity:["U","G"]},
]) {
  const next = edit(operation);
  assert.equal(next.fitSuggestion,undefined);
  assert.deepEqual(next.fitBrief,theme);
}
for (const operation of [reprint(spell,alternate),reprint(commander,{...printing,fitArt:{tags:"ship",level:"detail"}})]) {
  const next = edit(operation);
  assert.deepEqual(next.fitBrief,deck.fitBrief);
  assert.deepEqual(next.fitSuggestion,deck.fitSuggestion);
}
assert.equal(deck.fitBrief.style,"Golden light");
assert.equal(edit(reprint(commander,alternate),{...deck,fitBrief:null}).fitBrief,null);

const publicRow = {id,oracle_id:oracleId,name:commander.name,collector_number:"14",set:"sea",games:["paper"],
  card_faces:[{name:"Day",image_uris:{art_crop:crop}},{name:"Night",image_uris:{art_crop:crop.replace("front","back")}}]};
const read = (leader={},row={}) => leaderArt({name:commander.name,id,oracleId,set:"SEA",number:"14",...leader},
  async url => {
    assert.equal(url,"https://api.scryfall.com/cards/"+id);
    return Response.json({...publicRow,...row});
  });
async function test() {
  assert.equal((await read()).image,crop);
  assert.equal((await read({name:"Day"})).image,crop);
  for (const patch of [{name:"Night"},{oracleId:other},{set:"WAV"},{number:"14a"}])
    await assert.rejects(read(patch),/verify/);
  for (const patch of [{id:other},{digital:true},{games:["arena"]},
    {card_faces:[],image_uris:{art_crop:crop.replace("front","back")}},
    {card_faces:[],image_uris:{art_crop:crop.replace(id,other)+"&ref="+id}}])
    await assert.rejects(read({},patch),/verify/);
  console.log("PASS leader changes retire stale art, preserve chosen criteria, and verify the front face of the exact paper edition.");
}
test().catch(e=>{console.error(e);process.exitCode=1});
