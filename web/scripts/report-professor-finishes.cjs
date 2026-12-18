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


const { winningLines } = require("../src/lib/semantic-visualization/finishes");
const { stories } = require("../src/lib/semantic-visualization/route-finder");
const { deckLinks } = require("../src/lib/semantic-visualization/deck-links");
const { routeAccess } = require("../src/lib/semantic-visualization/route-access");
const { diagnose, planChanges } = require("../src/lib/professor-deck-editor/workshop");
const { finish, legacyFinish } = require("../src/lib/professor-deck-editor/matchup");
const assert = require("node:assert/strict");
const root = ".cache/local-playtests/";
const load = name => JSON.parse(fs.readFileSync(root + name + ".json","utf8"));
const before = load("lists"), after = load("after"), tests = ["a","b","c"].flatMap(load);
const {paired,stats} = load("forge/report");
const leaders = d => d.cards.filter(c=>c.isCommander).map(c=>c.name);
function routes(d) {
  const commander = leaders(d);
  assert.equal(d.cards.reduce((n,c)=>n+c.quantity,0),100);
  const lines = winningLines(d.cards,commander);
  assert(lines.length, "Missing finish for "+d.id);
  const plotted = stories(d.cards,deckLinks(d.cards),d.pairs,commander).filter(s=>s.source==="Win line");
  assert.deepEqual(lines, plotted);
  const all = finish(d.cards,40,3);
  const library = 100-commander.length;
  return lines.map(line=>{
    assert.equal(line.names.length,line.steps.length);
    assert(all.some(x=>x.title===line.title));
    let p=1, k=0;
    for(const name of line.names){
      const without=d.cards.filter(c=>c.name!==name);
      assert(!winningLines(without,commander).some(x=>x.title===line.title));
      if(!commander.includes(name)){
        assert.equal(d.cards.find(c=>c.name===name).quantity,1);
        p*=(13-k)/(library-k);
        k++;
      }
    }
    return {...line,p,k};
  });
}
function game(id,g) {
  if(!g) return null;
  assert.equal(g.state,"usable");
  const log=fs.readFileSync(root+"forge/"+g.log,"utf8").split(/\r?\n/);
  const events=log.filter(l=>l.startsWith("Add To Stack: ")&&l.includes("-D"+id+" "));
  const casts=events.filter(l=>l.includes("-D"+id+" cast ")).map(l=>l.split(" cast ")[1].split(" targeting [")[0]);
  const damage=log.filter(l=>l.startsWith("Damage: ")&&/to Ai\(|receives .*poison/.test(l)).slice(-3);
  const edits=g.changedCards.find(c=>c.id===id)?.mentioned||[];
  return {winner:g.winner, cause:g.losses.find(x=>x.id===id)?.cause,turn:g.turns,casts,damage,
    edits:[...new Set(edits.map(e=>e.action+" "+e.name))],log:g.log.replaceAll("\\","/")};
}
const rows=before.map(d=>{
  assert(!legacyFinish(d.cards,40,3).length);
  const id=d.id, other=after.find(x=>x.id===id), test=tests.find(x=>x.id===id);
  assert(test && other && other.cards.some(c=>c.name===test.add) && !other.cards.some(c=>c.name===test.out),id);
  const a=routes(d),b=routes(other);
  const lost=a.filter(l=>!b.some(r=>r.title===l.title));
  const pod=paired.find(p=>p.seats.includes(id));
  const match=pod.paired;
  if(match){
    assert.equal(match.before.seed,match.after.seed);
    assert.deepEqual(match.before.seats,match.after.seats);
  }
  const notes={ "20":"Original contains off-color Tekuthal. Only the revision repairs this. Treat the baseline game as diagnostic.",
    "02":"The November snapshot predates two cards. Both are listed as Commander legal in the December 16 Oracle update. The original test is still marked for review.",
    "44":"Also exchanged sixteen Wastes for eight Plains and eight Islands. This tests a package, not one card." };
  const protectedCards = new Set(a.flatMap(l=>l.names));
  const atRisk = [...new Set(d.plans.map(p=>p[0]).filter(n=>protectedCards.has(n)))];
  const updated = planChanges(d,d.target,"Balance",[],"");
  assert(!updated.some(p=>protectedCards.has(p.out?.name)), "Unsafe cut for "+id);
  const current = planChanges(d,d.target,"Connections",[],"").filter(p=>p.reason.includes("Completes “"));
  const completion = current.map(p=>({add:p.add.name,out:p.out?.name,reason:p.reason.split("”")[0].split("Completes “").at(-1)}));
  const bracket=[d,other].map(x=>{const review=diagnose(x.cards,d.target,x.pairs);return {target:d.target, floor:review.floor, cap:review.bracketReview.countFloor, flags:review.conflicts,missing:review.bracketReview.missing, gc:review.policy.gameChangers.length,fast:review.policy.fastMana.length}});
  return {id,bracket,atRisk,completion,access:[routeAccess(d.cards,a,13),routeAccess(other.cards,b,13)],leader:leaders(d).join(" + "),test,notes:notes[id],seats:pod.seats,seed:match?.before.seed,
    a,b,lost:lost.length,orig:game(id,match?.before),edit:game(id,match?.after)};
});
assert.equal(new Set(rows.map(r=>r.id)).size,47);
const data={rows,stats};
console.log({avoided:rows.filter(r=>r.atRisk.length).length,completions:rows.filter(r=>r.completion.length).length});
const html=fs.readFileSync("scripts/professor-finishes.template.html","utf8");
fs.writeFileSync(root+"report.html",html.replace("__RESULTS__",()=>JSON.stringify(data).replaceAll("<","\\u003c")));
console.log({lists:rows.length,lines:rows.reduce((n,r)=>n+r.a.length,0), unique:new Set(rows.flatMap(r=>r.a.map(l=>l.title))).size,
  lost:rows.filter(r=>r.lost).map(r=>r.id),games:stats.matchedPods*2, changedWinners:paired.filter(p=>p.paired&&p.paired.before.winner!==p.paired.after.winner).length,
  sawChange:rows.filter(r=>r.edit?.edits.length).map(r=>r.id), newRoutes:rows.filter(r=>r.b.some(l=>!r.a.some(x=>x.title===l.title))).map(r=>r.id)});
