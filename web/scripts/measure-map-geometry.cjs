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


const {interactionLayout}=require("../src/lib/semantic-visualization/interaction-layout");
const {deckLinks}=require("../src/lib/semantic-visualization/deck-links");
const {gunzipSync}=require("zlib");
const old=new Map(JSON.parse(gunzipSync(fs.readFileSync("data/milestones/catalog-shadow/catalog-semantic-visualization-v1-points.json.gz"))).map(p=>[p.name,p]));
const g=JSON.parse(gunzipSync(fs.readFileSync(".cache/atlas-build/refined.gz")));
const modern=new Map(g.ids.map((id,i)=>[id,g.coords[i]]));
const decks=JSON.parse(fs.readFileSync(".cache/local-playtests/lists.json"));
const {evidencePairs}=require("../src/lib/semantic-visualization/pair-evidence");
const {associations}=require("../src/lib/semantic-visualization/associations-server");
const audit={all:[],masked:[],unseen:[]};
for(const d of decks){
 const links=deckLinks(d.cards);
 const rel=new Map();
 for(const l of links){
   const id=[l.from,l.to].sort().join("|");
   if(!rel.has(id))rel.set(id,[]);
   rel.get(id).push(l)
 }
 // Remove entire unordered pairs for a separate test. No route templates,
 // public co-occurrences or deck labels enter the layout.
 const hidden=new Set([...rel.keys()].filter((k,i)=>i%5===2));
 const subset=[...rel].filter(([k])=>!hidden.has(k)).flatMap(([,items])=>items);
 const signals=evidencePairs(d.cards,associations(d.cards.map(c=>c.name)));
 const weights=new Map();
 for(const pair of signals){
   const k=[pair.from,pair.to].sort().join("|");
   weights.set(k,Math.max(weights.get(k)??0,pair.score));
 }
 const original=interactionLayout(d.cards,links,[]);
 const held=interactionLayout(d.cards,subset,[]);
 for(const [kind,graph] of [["all",original],["masked",held],["unseen",held]]){
  const points=graph.points.filter(p=>p.degree&&old.has(p.name)&&modern.has(old.get(p.name).oracleId));
  const score=[];
  for(const a of points){
    const neighbors=points.filter(p=>p!==a&&(kind!=="unseen"||!subset.some(l=>l.from===a.name&&l.to===p.name||l.to===a.name&&l.from===p.name)));
    if(neighbors.length<6)continue;
    const valid=neighbors.filter(b=>(kind==="all"?rel:hidden).has([a.name,b.name].sort().join("|")));
    if(!valid.length)continue;
    const row=[5/neighbors.length];
    for(const map of [p=>old.get(p.name),p=>{const [x,y,z]=modern.get(old.get(p.name).oracleId);return {x,y,z}},p=>p]){
      const v=map(a);
      const nn=neighbors.map(b=>{const u=map(b);return [b,(v.x-u.x)**2+(v.y-u.y)**2+(v.z-u.z)**2]}).sort((a,b)=>a[1]-b[1]).slice(0,5);
      row.push(nn.filter(([b])=>valid.includes(b)).length/valid.length)
    }
    // Expected score across tied candidates, independent of array ordering.
    const values=neighbors.map(p=>weights.get([p.name,a.name].sort().join("|"))??0);
    const cutoff=[...values].sort((a,b)=>b-a)[4];
    const part=(5-values.filter(v=>v>cutoff).length)/values.filter(v=>v===cutoff).length;
    row.push(valid.reduce((s,b)=>{const v=weights.get([b.name,a.name].sort().join("|"))??0;return s+(v>cutoff?1:v===cutoff?part:0)},0)/valid.length);
    score.push(row)
  }
  if(score.length)audit[kind].push({id:d.id,n:score.length,mean:score[0].map((_,i)=>score.reduce((s,a)=>s+a[i],0)/score.length)});
 }
}
for(const [kind,rows] of Object.entries(audit)){
 console.log(kind,rows.length,"decks",rows.reduce((s,r)=>s+r.n,0),"queries. Per deck mean of random / legacy / new atlas / interaction 3D / independent signal rank",rows[0].mean.map((_,i)=>+(rows.reduce((s,r)=>s+r.mean[i],0)/rows.length).toFixed(4)),rows.filter(r=>r.mean[3]>r.mean[2]).length,"above atlas")
}
fs.writeFileSync(".cache/local-playtests/geometry-test.json",JSON.stringify(audit,null,2));
