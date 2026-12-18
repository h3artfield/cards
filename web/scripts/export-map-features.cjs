process.chdir(require("path").resolve(__dirname, ".."));
const fs = require("fs"),
  ts = require("typescript"),
  m = require("module"),
  res = m._resolveFilename,
  path = require("path");
m._resolveFilename = function (n, ...a) {
  return res.call(this, n.startsWith("@/") ? path.join(process.cwd(), "src", n.slice(2)) : n, ...a);
};
require.extensions[".ts"] = (mod, f) =>
  mod._compile(
    ts.transpileModule(fs.readFileSync(f, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText,
    f,
  );


process.env.PROFESSOR_ATLAS_BUILD="1";
const {profile}=require("../src/lib/semantic-visualization/compositions");
const {tokenFacts}=require("../src/lib/semantic-visualization/token-facts");
const {loadSemanticMapPoints}=require("../src/lib/semantic-visualization/artifact-loader");
const {gunzipSync}=require("node:zlib");
const rows = new Map();
for(const line of gunzipSync(fs.readFileSync(process.argv[2])).toString().trim().split(/\r?\n/)){
 const c=JSON.parse(line);
 if(!c.oracle_id || ["token","art_series","emblem","double_faced_token","reversible_card"].includes(c.layout))continue;
 rows.set(c.oracle_id,c);
}
const dir=".cache/atlas-build";
fs.mkdirSync(dir,{recursive:true});
const out=fs.createWriteStream(dir+"/points.jsonl");
const raw=JSON.parse(gunzipSync(fs.readFileSync("data/milestones/catalog-shadow/catalog-semantic-visualization-v1-points.json.gz")));
const coords=new Map(raw.map(p=>[p.oracleId,[p.x,p.y,p.z]]));
for(const p of loadSemanticMapPoints()){
 const c=rows.get(p.oracleId);
 const oracleText=c?.oracle_text??c?.card_faces?.map(f=>f.oracle_text??"").join("\n//\n")??"";
 const facts=profile({...p,oracleText});
 const groups={...require('../src/lib/semantic-visualization/mechanic-features').mechanicFeatures(oracleText),
   role:p.derivedRoles, action:p.topActions, ability:p.abilityTypes,zone:p.zones,
   type:p.types, tribe:p.subtypes, key:c?.keywords??[], makes:[...facts.makes], uses:[...facts.uses],
   relay:facts.relays.map(r=>r.input+"->"+r.output),tokens:tokenFacts(oracleText).map(t=>t.type),
   mv:[String(Math.min(8,p.manaValue))],color:p.colorIdentity
 };
 const clean=oracleText.replace(/\([^()]*\)/g,"").toLowerCase().replaceAll(p.name.toLowerCase(),"self").replaceAll(p.name.toLowerCase().split(",")[0],"self");
 out.write(JSON.stringify({id:p.oracleId,groups,clean,xyz:coords.get(p.oracleId)??[p.x,p.y,p.z],legal:c?.legalities?.commander==="legal"&&c?.games.includes("paper")})+"\n");
}
out.end();
