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


const {profile}=require("../src/lib/semantic-visualization/compositions");
const {inferredRoles}=require("../src/lib/semantic-visualization/card-clouds");
const {gunzipSync}=require("node:zlib");
const input=process.argv[2];
if(!input)throw Error("Pass the path of a Scryfall oracle_cards JSONL gzip snapshot");
const base=JSON.parse(gunzipSync(fs.readFileSync("data/milestones/catalog-shadow/catalog-semantic-visualization-v1-points.json.gz")));
const known=new Map(base.map(p=>[p.oracleId,p]));
const commanders=[],labels=[],docs=[],df=new Map();
const rows=gunzipSync(fs.readFileSync(input)).toString().trim().split(/\r?\n/);
for(const line of rows){
  const c=JSON.parse(line);
  if(!c.oracle_id||!c.games?.includes("paper")||["art_series","token","double_faced_token","emblem","reversible_card"].includes(c.layout))continue;
  const oracleText=c.oracle_text??c.card_faces?.map(f=>f.oracle_text??"").join("\n//\n")??"";
  const front=c.card_faces?.[0]??c;
  const printedType=front.type_line??"";
  const eligible=/Legendary/.test(printedType)&&(/\bCreature\b/.test(printedType)||(/\b(Vehicle|Spacecraft)\b/.test(printedType)&&front.power!=null&&front.toughness!=null))||/can be your commander/i.test(front.oracle_text??"");
  if(c.legalities?.commander==="legal"&&eligible)commanders.push(c.oracle_id);
  const card={name:c.name,typeLine:c.type_line??"",oracleText};
  const point=known.get(c.oracle_id),p=profile(card);
  const roles=inferredRoles(card);
  const extra=roles.filter(x=>!point?.derivedRoles.includes(x));
  if(point&&extra.length)labels.push([c.oracle_id,extra]);
  const parts=card.typeLine.split("//")[0].split("—");
  const types=parts[0].trim().split(/\s+/).filter(t=>!["Legendary","Snow","Basic","World"].includes(t));
  const subtypes=parts[1]?.trim().split(/\s+/)??[];
  const terms=[...new Set([...types.map(t=>"type "+t),...subtypes.map(t=>"sub "+t),...roles,...c.keywords.map(k=>"keyword "+k),...[...p.makes].map(t=>"makes "+t),...[...p.uses].map(t=>"uses "+t),"mv "+Math.min(8,c.cmc),...c.color_identity.map(t=>"color "+t)])];
  terms.forEach(t=>df.set(t,(df.get(t)??0)+1));
  docs.push({id:c.oracle_id,types,subtypes,terms,roles,point,raw:point?null:c,legal:c.legalities?.commander==="legal"});
}
const idx=new Map(),weights=new Map();
for(const [t,count] of df)weights.set(t,(1+Math.log(docs.length/count))**2*(/^(mv|color) /.test(t)?.25:1));
for(const d of docs){
  d.norm=Math.sqrt(d.terms.reduce((sum,t)=>sum+weights.get(t),0));
  if(d.point&&d.point.qualityStatus!=="quarantined")for(const t of d.terms){if(!idx.has(t))idx.set(t,[]);idx.get(t).push(d)}
}
const supplement=[];
for(const d of docs.filter(d=>!d.point)){
  const scores=new Map();
  for(const t of d.terms)for(const p of idx.get(t)||[])scores.set(p,(scores.get(p)??0)+weights.get(t));
  const near=[...scores].map(([p,s])=>[p,Math.min(1,s/(p.norm*d.norm))]).sort((a,b)=>b[1]-a[1]).slice(0,20);
  if(!near.length)throw Error(d.raw.name);
  const clusterId=near[0][0].point.clusterId;
  const anchors=near.filter(([p])=>p.point.clusterId===clusterId).slice(0,4);
  const coords={};
  for(const k of ["x","y","z","x2","y2"]){
    const jitter=(parseInt(d.id.replaceAll("-","").slice(Object.keys(coords).length*2).slice(0,2),16)/255-.5)*.15;
    coords[k]=+(anchors.reduce((s,[p,w])=>s+p.point[k]*w,0)/anchors.reduce((s,[,w])=>s+w,0)+jitter).toFixed(5);
  }
  const c=d.raw;
  const point={...coords,clusterId,name:c.name,oracleId:d.id,manaValue:c.cmc,manaCost:c.mana_cost,colorIdentity:c.color_identity,
    typeLine:c.type_line??"",types:d.types,subtypes:d.subtypes,layout:c.layout,power:c.power,toughness:c.toughness,
    commanderEligible:commanders.includes(c.oracle_id),
    derivedRoles:d.roles,normalizedName:c.name.toLowerCase().replace(/[^a-z0-9]/g,""),topActions:[],abilityTypes:[],zones:[],semanticOwners:[],
    qualityStatus:"needs_review",publishable:false,hasNeedsReview:true,structuralInvalid:false};
  supplement.push({point,neighbors:near.map(([p,w])=>({oracleId:p.id,distance:+(1-w).toFixed(5)}))});
}
const stats={commanders:commanders.length,paper:docs.length,commanderLegal:docs.filter(d=>d.legal).length,added:supplement.length,legalAdded:docs.filter(d=>d.legal&&!d.point).length,moreRoles:labels.length,uniques:new Set([...known.keys(),...supplement.map(x=>x.point.oracleId)]).size};
console.log(stats);
fs.writeFileSync("src/lib/semantic-visualization/catalog-delta.json",JSON.stringify({snapshot:path.basename(input),stats,commanders,labels,supplement}));
