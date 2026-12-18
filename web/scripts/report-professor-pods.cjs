process.chdir(require("path").resolve(__dirname,".."));const fs=require("node:fs");
const dest='.cache/professor-pods';fs.mkdirSync(dest,{recursive:true});
const ids=['17-draft','00-full','03-full','04-full','05-full','21-draft','06-test'];
const titles=['Miirym','Krenko I','Krenko II','Brago','Azusa','Giada','Krenko test'];
const notes=['Card-first list. The dangerous turn began before attacks. Disrupt Utvara Hellkite before attackers are declared or remove Scourge before the token triggers resolve. A blocker cannot prevent that damage.','Full build. Goblin sacrifice and combat are separate finishes. Wait for blocks before deciding which attacker to turn into a point of damage.','Full build. Haste and mana access improved in the opening simulation. Keep the life math honest. Impact Tremors plus Purphoros deals three damage per new creature to each opponent. Fourteen entries deal 42.','Full build. Resolve blink effects on useful permanents. Earlier logs showed one empty Brago trigger, then another that reused a land search and destroyed Gold Myr. Test a trigger multiplier in a flex slot before removing an actual blink source.','Full build. Extra land permissions compete for lands in hand. At 39 lands only 34.6% of ten-card samples naturally contain five. At 41 lands that becomes 39.9%. Evaluate draw and recursion before adding another permission.','Card-first list. Flying blockers matter. Keep instant removal for the Angel that changes the damage race instead of assuming a ground army can defend.','Two-card experiment based on Krenko II. The two substitutes were tested with matched seats and seeds. No wins in three usable games. Neither substitution has demonstrated a win advantage.'];
const decks=ids.map((id,i)=>({name:titles[i],note:notes[i],wins:0,games:0,link:i<5?id.slice(0,2):null,list:fs.readFileSync(i===6?'.cache/experiments/06-test.txt':id.endsWith("full")?'.cache/full/'+id+'.txt':'.cache/builds/'+id.slice(0,2)+'-after.txt','utf8')}));
const games=[];
for(const label of ['new0','new1','new2','new3','pair0','pair1','pair2','pair3','alt0','alt1']){
const run="pod-"+label,src=".cache/forge-professor/"+run;
const s=JSON.parse(fs.readFileSync(src+"/summary.json","utf8"));
fs.mkdirSync(dest+'/'+run,{recursive:true});for(const f of ['games.log','summary.json','run.json'])fs.copyFileSync(src+'/'+f,dest+'/'+run+'/'+f);
for(const seat of s.decks)fs.copyFileSync(src+'/Forge/decks/commander/'+seat.deck+'.dck',dest+'/'+run+'/'+seat.deck+'.dck');
for(const g of s.games){
 const valid=g.status==="won";
 const counts={};
 if(valid){for(const seat of g.seatData){const d=decks[ids.indexOf(seat.id)];d.games++;if(seat.id===g.winner){d.wins++;for(const c of seat.triggers)counts[c]=(counts[c]||0)+1}}}
 const top=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];
 games.push({run:label,i:g.index,valid,result:valid?titles[ids.indexOf(g.winner)]:g.status,turns:g.individualTurns,top:top?top[0]+" × "+top[1]:"—"});
}}
console.log(decks.map(d=>[d.name,d.games,d.wins]),games.filter(g=>g.valid).length);
const out=fs.readFileSync('scripts/professor-study-template.html','utf8').replace("TRACE_IMAGE",fs.readFileSync('.cache/trace.jpg').toString('base64')).replace('STUDY_DATA',()=>JSON.stringify({games,decks}).replaceAll('<','\\u003c'));
fs.mkdirSync(".cache/card-studio/public",{recursive:true});
for(const f of ['../docs/professor-match-report.html','.cache/card-studio/public/report.html',dest+'/report.html'])fs.writeFileSync(f,out);