/* The battle plan and the Professor's study of the commander.
   Rank sizes start from what this commander's decks on EDHREC actually run; the four sliders move them from there.
   Every study line is read from the card's own data or from those decks, never written by hand. */
const PLAN_STATS=POOL.stats&&POOL.stats.types?POOL.stats:null;
const BRACKET_NAMES=["Exhibition","Core","Upgraded","Optimized","cEDH"];
const BUDGETS=[0.25,0.5,1,2,5,10,25,null];
const NUMW=["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"];
const TENS=["","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
const numWord=n=>n<20?NUMW[n]:TENS[Math.floor(n/10)]+(n%10?"-"+NUMW[n%10]:"");
const cap1=s=>s?s.charAt(0).toUpperCase()+s.slice(1):s;
const listWords=a=>a.length<2?a.join(""):a.slice(0,-1).join(", ")+" and "+a[a.length-1];
const money=v=>v==null?"no limit":"$"+(v<1?v.toFixed(2):String(v));
const escRe=s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");

/* ---------- rank sizes ---------- */
const EDH_LANDS=PLAN_STATS&&PLAN_STATS.types.land>=25&&PLAN_STATS.types.land<=42?Math.round(PLAN_STATS.types.land):36;
/* Summed inclusion is how many cards of each job a typical deck for this commander runs (EDHREC lists the popular ones). */
const RANK_AVG=R.map((g,i)=>C.reduce((a,c)=>a+(c.r===i?(c.incl||0):0),0));
(function(){
  const sum=RANK_AVG.reduce((a,b)=>a+b,0),n0=99-EDH_LANDS,tplSum=R.reduce((a,g)=>a+g.tpl,0)||1;
  // Half what these decks run, half the template, and never under 60% of the template for the jobs every deck needs.
  R.forEach((g,i)=>{const tpl=g.tpl*n0/tplSum;g.base=sum>=20?.5*RANK_AVG[i]*n0/sum+.5*tpl:tpl;
    if(/^(ramp|draw|removal)$/.test(g.key))g.base=Math.max(g.base,.6*tpl);});
})();
const tempoOf=S=>(S.tempo-2)/2, relyOf=S=>(S.rely-2)/2;
function multipliers(S){
  const T=tempoOf(S),Rl=relyOf(S),b=S.bracket,theme=(1-.35*Rl)*(1-.12*T);
  return {ramp:(1+.1*T)*[1,1,1,1.15,1.35][b-1],draw:1+.25*T+.15*Rl,removal:1+.25*T+.1*Rl,wipe:Math.max(0,1+T),
    counter:Math.max(0,1+.7*T),protection:Math.max(.25,1-.6*Rl-.15*T),tutor:[0,.5,1,1.6,2.5][b-1]*(1-.2*Rl),
    recursion:1+.2*T,finisher:Math.max(.3,1-.5*T),engine:theme,payoff:theme};
}
function landsFor(S){
  const T=tempoOf(S),Rl=relyOf(S),ceil=BUDGETS[S.budget];
  const n=EDH_LANDS+[2,1,0,-2,-5][S.bracket-1]+Math.round(T*3)+(Rl<0&&CMD.mv>=4?1:0)+(ceil!=null&&ceil<=1?1:0);
  return Math.max(28,Math.min(40,n));
}
/* availOf(i): how many cards rank i can actually offer under these settings, counting what is already picked. */
function planFor(S,availOf){
  const lands=landsFor(S),N=99-lands,m=multipliers(S);
  const want=R.map(g=>Math.max(0,g.base*(m[g.key]==null?1:m[g.key]))),sumWant=want.reduce((a,b)=>a+b,0)||1;
  // A support rank can take up some slack, but not balloon; the theme ranks take whatever is left.
  const theme=g=>g.key==="engine"||g.key==="payoff";
  const cap=R.map((g,i)=>theme(g)?availOf(i):Math.min(availOf(i),Math.ceil(want[i]*N/sumWant*1.5)+1));
  // Scale to the open slots; a rank that cannot offer enough is capped and the others share what it leaves.
  const t=want.slice(),fixed=R.map(()=>false);
  for(let pass=0;pass<8;pass++){
    const room=N-t.reduce((a,v,i)=>a+(fixed[i]?v:0),0),w=want.reduce((a,v,i)=>a+(fixed[i]?0:v),0);
    if(w<=0)break;let again=false;
    R.forEach((g,i)=>{if(fixed[i])return;t[i]=want[i]*room/w;if(t[i]>cap[i]){t[i]=cap[i];fixed[i]=true;again=true;}});
    if(!again)break;
  }
  const out=t.map(Math.floor);let left=Math.min(N,Math.round(t.reduce((a,b)=>a+b,0)))-out.reduce((a,b)=>a+b,0);
  t.map((v,i)=>[v-out[i],i]).sort((a,b)=>b[0]-a[0]).forEach(([,i])=>{if(left>0&&out[i]<cap[i]){out[i]++;left--;}});
  return {t:out,lands,short:N-out.reduce((a,b)=>a+b,0),capped:R.map((g,i)=>availOf(i)<want[i]*N/sumWant)};
}

/* ---------- what the Professor says about a plan ---------- */
const JOB={ramp:"ramp",draw:"card draw",removal:"removal",wipe:"board wipes",counter:"counterspells",protection:"protection",
  tutor:"tutors",recursion:"recursion",finisher:"finishers",engine:"engine pieces",payoff:"payoffs"};
const SHORT={...JOB,draw:"draw"};
/* "one tutor", "two removal spells": a count with a noun that agrees. */
const NOUN={ramp:["ramp card","ramp cards"],draw:["draw card","draw cards"],removal:["removal spell","removal spells"],wipe:["board wipe","board wipes"],
  counter:["counterspell","counterspells"],protection:["protection card","protection cards"],tutor:["tutor","tutors"],recursion:["recursion card","recursion cards"],
  finisher:["finisher","finishers"],engine:["engine piece","engine pieces"],payoff:["payoff","payoffs"]};
const counted=(key,n)=>numWord(n)+" "+(NOUN[key]||[key,key])[n===1?0:1];
function planReason(key,before,after,P){
  const up=after[key]>before[key];
  if(key==="tempo")return up?"a controlling deck answers threats and wins the long game":"an aggressive deck spends its slots on threats and a lower curve";
  if(key==="rely")return up?"more general draw and removal keep the deck working when "+CMDN+" is gone":"more of the deck feeds "+CMDN+", and more protection keeps it alive";
  if(key==="bracket"){const b=after.bracket;
    if(b===1)return "bracket 1 decks skip Game Changers, so I plan no tutors";
    if(b===2)return "bracket 2 means no Game Changers and only a tutor or two";
    if(b===5)return "cEDH runs every tutor and fast mana it can, on fewer lands";
    if(b===4)return up?"bracket 4 lifts the limits, so more tutors and fast mana, on fewer lands":"bracket 4 still runs tutors and fast mana";
    return up?"bracket 3 allows tutors and up to three Game Changers":"bracket 3 keeps tutors modest and Game Changers to three";}
  const ceil=BUDGETS[after.budget],short=R.map((g,i)=>({g,n:P.t[i]})).filter(x=>P.capped[R.indexOf(x.g)]).sort((a,b)=>a.n-b.n);
  if(P.short>0)return "at "+money(ceil)+" a card I can only find enough for "+(99-P.lands-P.short)+" of the "+(99-P.lands)+" spell slots, so ask me for more cheap cards";
  if(short.length)return "at "+money(ceil)+" a card I have "+(short[0].n?"only ":"")+listWords(short.slice(0,2).map(x=>x.n?counted(x.g.key,x.n):"no "+NOUN[x.g.key][1]))+" to offer";
  return ceil==null?"with no price limit every card is on offer":"at "+money(ceil)+" a card I only offer cards under that price";
}
/* One line: what changed on the map and why. Picked cards never leave; a rank over its new size says so. */
function planDiff(before,after,Pb,Pa,key,standingOf){
  const ch=R.map((g,i)=>({g,i,a:Pb.t[i],b:Pa.t[i]})).filter(x=>x.a!==x.b).sort((p,q)=>Math.abs(q.b-q.a)-Math.abs(p.b-p.a));
  const bits=ch.slice(0,3).map(x=>x.b===0?"no "+JOB[x.g.key]:x.a===0?JOB[x.g.key]+" join with "+x.b:JOB[x.g.key]+" "+x.a+" → "+x.b);
  if(Pb.lands!==Pa.lands)bits.push("lands "+Pb.lands+" → "+Pa.lands);
  const why=planReason(key,before,after,Pa);
  let line=bits.length?cap1(listWords(bits))+": "+why+".":cap1(why)+". The ranks keep their size.";
  const over=R.map((g,i)=>({g,n:standingOf(i)-Pa.t[i]})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n)[0];
  if(over)line+=" Your "+(NOUN[over.g.key]||[over.g.n,over.g.n.toLowerCase()])[1]+" stay, "+over.n+" over the plan.";
  return line;
}
const ARTIFACT_TOKENS=/^(Treasure|Food|Clue|Blood|Map|Powerstone|Gold|Incubator|Junk|Shard)$/;
const IRREG={Elf:"Elves",Dwarf:"Dwarves",Wolf:"Wolves",Werewolf:"Werewolves",Fungus:"Fungi",Ox:"Oxen",Mouse:"Mice",Sphinx:"Sphinxes",Fox:"Foxes",Octopus:"Octopuses"};
function pluralName(n){const w=n.split(" "),last=w.pop();
  const p=IRREG[last]||(/[^aeiou]y$/.test(last)?last.slice(0,-1)+"ies":/(s|x|ch|sh)$/.test(last)?last+"es":last+"s");return w.concat(p).join(" ");}
function singularName(n){const k=Object.keys(IRREG).find(s=>IRREG[s]===n);return k||n.replace(/ies$/,"y").replace(/(ch|sh|x)es$/,"$1").replace(/s$/,"");}
/* "create a 2/2 blue Drake creature token with flying" -> {name:"Drake", one:true, flying:true}. Token names are the capitalised words. */
function tokenIn(text){
  const m=text.match(/[Cc]reate (a|an|one|two|three|four|five|six|X|x|that many|[a-z]+) (?:tapped )?(?:[\dX*]+\/[\dX*]+ )?(?:(?:white|blue|black|red|green|colorless|snow|legendary|and) )*((?:[A-Z][a-z'-]+ )+)(?:artifact |enchantment |creature )*tokens?(?: with ([a-z, ]+?))?(?=[.,;]| and | that | for | where| with|$)/);
  if(!m)return null;
  const each=text.match(/where X is the number of ([A-Z]?[a-z]+(?: [a-z]+)*?) you control/);
  return {name:m[2].trim(),one:/^(a|an|one)$/i.test(m[1]),count:m[1].toLowerCase(),flying:/flying/.test(m[3]||""),each:m[1]==="X"&&each?singularName(each[1]):null};
}
function winLine(P){
  // Only a token the commander keeps making counts as the win: not one it makes once as it enters.
  const maker=(CMD.text||"").split("\n").find(p=>tokenIn(p)&&!/^When\b.*?\benters\b/.test(p));
  const tok=maker?tokenIn(maker):null,tribe=(CMD.hooks||[]).find(h=>h.startsWith("tribe:")),hooks=CMD.hooks||[];
  const fin=R.findIndex(g=>g.key==="finisher"),nf=fin>=0?P.t[fin]:0;
  const closers=nf===1?" One finisher ends it.":nf>1?" "+cap1(counted("finisher",nf))+" end it.":"";
  if(tok&&!ARTIFACT_TOKENS.test(tok.name))return "We win with "+pluralName(tok.name)+(tok.flying?" in the air.":", going wide.")+closers;
  if(tribe)return "We win with a wave of "+(HOOKLABEL[tribe]||tribe.slice(6))+"."+closers;
  if(hooks.includes("spells"))return "We win off the spells we cast."+closers;
  if(hooks.includes("artifacts"))return "We win off a table full of artifacts."+closers;
  if(hooks.includes("counters"))return "We win by growing our creatures with +1/+1 counters."+closers;
  if(hooks.includes("tokens"))return "We win by going wide with tokens."+closers;
  if(hooks.includes("combat"))return "We win in combat, with "+CMDN+" leading the charge."+closers;
  if(hooks.includes("graveyard"))return "We win by working the graveyard."+closers;
  const eng=R.findIndex(g=>g.key==="engine");
  return "We win on "+CMDN+"'s engine: "+counted("engine",P.t[eng]||0)+" to build it."+closers;
}
/* "Ten counterspells, eleven draw, thirty-four lands. We win with Drakes in the air." */
function planSentence(P){
  const sup=R.map((g,i)=>({g,t:P.t[i],lift:P.t[i]/Math.max(1,g.tpl)})).filter(x=>x.t>0&&x.g.key!=="engine"&&x.g.key!=="payoff");
  // The biggest support rank, and whichever one this plan grew most; if none grew, the next biggest.
  const bySize=sup.slice().sort((a,b)=>b.t-a.t),big=bySize[0],grown=sup.filter(x=>x!==big&&x.lift>1.15).sort((a,b)=>b.lift-a.lift)[0];
  const parts=[grown||bySize[1],big].filter(Boolean).map(x=>x.t===1?counted(x.g.key,1):numWord(x.t)+" "+SHORT[x.g.key]);
  return cap1(parts.concat(numWord(P.lands)+" lands").join(", "))+". "+winLine(P);
}

/* ---------- the study ---------- */
/* Where each part sits on a plain modern frame, as fractions of the card (left, top, right, bottom). */
const CARD_BOX={card:[.035,.03,.965,.97],name:[.07,.04,.93,.1],type:[.07,.556,.93,.614],text:[.075,.622,.925,.888],pt:[.77,.885,.94,.948],art:[.075,.108,.925,.552]};
const STUDY_TEXT=(CMD.study&&CMD.study.text)||CMD.text||"";
const PARAS=STUDY_TEXT.split("\n").filter(p=>p.trim());
const plainPara=p=>p.replace(/\([^)]*\)/g,"").replace(/\s+/g," ").trim();
const isKeywordPara=p=>{const s=plainPara(p).replace(/\{[^}]*\}/g,"").trim();return !!s&&!/[.:]/.test(s)&&s.split(",").every(x=>x.trim().split(/\s+/).length<=3);};
function costBox(){const n=Math.max(1,(CMD.cost.match(/\{[^}]+\}/g)||[]).length),w=n*.056+.02;return [Math.max(.45,.93-w),.045,.935,.1];}
/* The rules text is spread over the text box by length, the way the printed card sets it. */
function paraBox(k){
  const fl=(CMD.study&&CMD.study.flavor)||"",lines=PARAS.map(p=>Math.max(1,Math.ceil(p.length/42))),gap=.35;
  const total=lines.reduce((a,b)=>a+b,0)+gap*(PARAS.length-1)+(fl?Math.ceil(fl.length/46)+gap+.3:0);
  const [x0,y0,x1,y1]=CARD_BOX.text,full=7.2,per=(y1-y0)/Math.max(full,total),top=y0+((y1-y0)-total*per)/2;
  let y=top;for(let i=0;i<k;i++)y+=(lines[i]+gap)*per;
  return [x0,Math.max(y0,y-.008),x1,Math.min(y1,y+lines[k]*per+.008)];
}
const we=s=>s.replace(/\byou control\b/g,"we control").replace(/\byour\b/g,"our").replace(/\byou\b/g,"we");
/* An effect clause in plain words: {verb:"draws a card", base:"draw a card"}, or null when it does not fit a known shape. */
function effectOf(e){
  e=e.replace(/^(?:you may|then) /i,"").replace(/\.$/,"");let m;
  const tok=/^create /i.test(e)?tokenIn(e):null;
  const an=n=>(/^[AEIOU]/.test(n)?"an ":"a ")+n;
  if(tok){const what=tok.each?an(tok.name)+" for each "+tok.each+" we control":tok.one?an(tok.name):(/^(two|three|four|five|six)$/.test(tok.count)?tok.count+" ":"")+pluralName(tok.name);
    return {verb:"makes "+what,base:"make "+what,token:what};}
  if(m=e.match(/^draw (a|one|two|three|x|that many) cards?/i)){const n=/^(a|one)$/i.test(m[1])?"a card":m[1].toLowerCase()+" cards";return {verb:"draws "+n,base:"draw "+n};}
  if(m=e.match(/^put (a|one|two|three|x|that many) \+1\/\+1 counters? on (.+)$/i))return {verb:"puts +1/+1 counters on "+we(m[2]),base:"put +1/+1 counters on "+we(m[2])};
  if(m=e.match(/^(?:~|it) deals (\d+|x) damage to (each opponent|any target|target [a-z ]+|each [a-z ]+)$/i))return {verb:"deals "+m[1]+" damage to "+we(m[2]),base:"deal "+m[1]+" damage to "+we(m[2])};
  if(m=e.match(/^each opponent loses (\d+|x) life/i))return {verb:"drains each opponent for "+m[1],base:"drain each opponent for "+m[1]};
  if(m=e.match(/^(?:you )?gain (\d+|x) life$/i))return {verb:"gains "+m[1]+" life",base:"gain "+m[1]+" life"};
  if(/^proliferate$/i.test(e))return {verb:"proliferates",base:"proliferate"};
  if(m=e.match(/^scry (\d+)$/i))return {verb:"scries "+m[1],base:"scry "+m[1]};
  if(m=e.match(/^return (.+?) from (?:your|a) graveyard to (?:the battlefield|your hand)/i))return {verb:"brings back "+we(m[1]),base:"bring back "+we(m[1])};
  if(/^copy (?:that|target) (?:instant or sorcery )?spell/i.test(e))return {verb:"copies the spell",base:"copy the spell"};
  if(/^add \{/i.test(e))return {verb:"adds mana",base:"add mana"};
  if(m=e.match(/^search your library for (an? [A-Za-z]+(?: [a-z]+)? card)/i))return {verb:"searches our library for "+m[1],base:"search our library for "+m[1]};
  if(/^reveal the top card of your library and put (?:that card|it) into your hand/i.test(e))return {verb:"puts our top card into our hand",base:"put our top card into our hand"};
  return null;
}
/* When the first clause names no known effect, a return from the graveyard anywhere in the ability still says what it does. */
function reanimates(rest){
  if(!/graveyard/i.test(rest)||!/return (?:it|that card|target [^.]+?) (?:from your graveyard )?to the battlefield/i.test(rest))return null;
  const what=/creature card/i.test(rest)?"a creature card":"a card";
  return {verb:"brings "+what+" back from our graveyard",base:"bring "+what+" back from our graveyard"};
}
/* One rules paragraph in a short plain line, or the sentence itself in quotes when it fits no known shape. */
function abilityLine(p){
  // "Eminence — …" and other ability words name the ability; the rules follow the dash.
  const raw=plainPara(p).replace(/^[A-Z][A-Za-z' ]{2,24} — /,""),eminence=/command zone or on the battlefield/i.test(raw);
  const first1=CMDN.split(" ")[0],names=[escRe(CMD.name),"\\b"+escRe(CMDN)+"\\b","\\bthis creature\\b"].concat(first1.length>3&&first1!=="The"?["\\b"+escRe(first1)+"\\b"]:[]);
  const s=raw.replace(new RegExp(names.join("|"),"gi"),"~"),first=(s.match(/^.+?\.(?=\s|$)/)||[s])[0];let m,e;
  // "if ~ is in the command zone…" becomes "even from the command zone"; another short condition is kept as it is.
  const cond=x=>{const c=x.match(/^if ([^,]{1,28}), /i);return c&&!/command zone/i.test(c[1])?", if "+we(c[1].replace(/~/g,"it")):eminence?", even from the command zone":"";};
  const bare=x=>x.replace(/^if [^,]+, /i,"");
  const rest=x=>s.slice(s.indexOf(x));
  if(m=first.match(/^Whenever you cast (?:an? |your first )?(.+?) spells?(?: [^,]*)?, (.+?)\.?$/i)){
    const e2=effectOf(bare(m[2]));
    if(e2){const what=m[1].replace(/^an? /,"").replace(/^another /,"other "),every=/ or /.test(what)?what:what+" spell";
      return (e2.token?"Makes "+e2.token:cap1(e2.verb))+" for every "+every+cond(m[2])+".";}}
  if(m=first.match(/^(When|Whenever) (.+?) (attacks?|deals combat damage to a player|enters(?: the battlefield)?(?: under your control)?|dies|die|enter|attack|blocks?), (.+?)\.?$/i)){
    if(e=effectOf(bare(m[4]))||reanimates(rest(m[4]))){
      const who=m[2]==="~"?"it":we(m[2]),verb=m[3].replace(/ the battlefield| under your control/g,"").replace("deals combat damage to a player","hits a player");
      return cap1(e.verb)+" "+m[1].toLowerCase()+" "+who+" "+verb+cond(m[4])+".";}}
  if(m=first.match(/^At the beginning of (your|each) (upkeep|end step|combat on your turn|precombat main phase|draw step), (.+?)\.?$/i)){
    if(e=effectOf(bare(m[3]))||reanimates(rest(m[3]))){
      const step=m[2].replace(" on your turn","").replace("precombat main phase","main phase");
      return cap1(e.verb)+(m[1].toLowerCase()==="your"?" at the start of our "+step:" every "+step)+cond(m[3])+".";}}
  if(m=first.match(/^If (.+?) causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/i))
    return "Abilities triggered by "+we(m[1])+" trigger twice.";
  if(m=first.match(/^(?:As long as [^,]+, )?(other )?(.+?) spells you cast cost \{(\d+)\} less to cast\.?$/i))
    return "Makes our "+(m[1]?"other ":"")+m[2]+" spells cost "+numWord(+m[3])+" less"+(eminence?", even from the command zone":"")+".";
  if(m=first.match(/^(Other )?(.+?) you control get (\+\d+\/\+\d+)(?: and have ([a-z ,]+))?\.?$/i)){
    const who=/^creatures?$/i.test(m[2])?"creatures":pluralName(m[2].replace(/ creatures?$/i,""));
    return "Gives our "+(m[1]?"other ":"")+who+" "+m[3]+(m[4]?" and "+m[4]:"")+".";}
  if(m=first.match(/^(Other )?(.+?) you control have ([a-z ,]+)\.?$/i))
    return "Gives our "+(m[1]?"other ":"")+m[2].toLowerCase()+" "+m[3]+".";
  if(m=first.match(/^~ enters with (.+?) on it\.?$/))return "Enters with "+m[1]+".";
  if((m=first.match(/^([^:"]{1,80}): (.+?)\.?$/))&&(e=effectOf(m[2]))){
    // "{1}, Sacrifice a creature" -> "pay one mana and sacrifice a creature"
    const parts=m[1].split(/,\s*/).map(p=>{
      if(/^\{T\}$/.test(p))return "tap";
      if(/^(\{[^}]+\})+$/.test(p)){const n=(p.match(/\{[^}]+\}/g)||[]).reduce((a,x)=>a+(/^\{\d+\}$/.test(x)?+x.slice(1,-1):1),0);return "pay "+numWord(n)+" mana";}
      return /^\{|^[+−-]\d/.test(p)?null:we(p.charAt(0).toLowerCase()+p.slice(1));});
    if(parts.every(Boolean))return parts.length===1&&parts[0]==="tap"?"Taps to "+e.base+".":"Can "+listWords(parts)+" to "+e.base+".";
  }
  const quote=(raw.match(/^.+?\.(?=\s|$)/)||[raw])[0];
  return quote.length<=140?"“"+quote+"”":null;
}
const KW={flying:"flies over most blockers",vigilance:"attacks without tapping",trample:"tramples over blockers",haste:"can attack the turn it arrives",
  lifelink:"gains us life as it deals damage",deathtouch:"kills any creature it damages",hexproof:"can't be targeted by opponents",indestructible:"can't be destroyed",
  ward:"taxes anything that targets it",menace:"needs two blockers","first strike":"strikes first in combat","double strike":"deals combat damage twice",
  reach:"blocks fliers",flash:"can be cast at instant speed",partner:"can share the command zone with another partner",defender:"can't attack",
  "commander ninjutsu":"can enter from the command zone tapped and attacking",ninjutsu:"can swap in for an unblocked attacker"};
/* Each line: {t, box, prio}. Lower prio is dropped first when the study runs long. */
function studyLines(){
  const out=[],add=(t,box,prio)=>{if(t)out.push({t,box,prio});};
  // What the card does, paragraph by paragraph.
  let abilities=0;
  PARAS.forEach((p,k)=>{
    if(isKeywordPara(p)){
      const kws=plainPara(p).replace(/\{[^}]*\}/g,"").split(",").map(w=>w.trim().toLowerCase()).filter(w=>KW[w]).slice(0,2);
      if(kws.length&&!out.some(l=>l.kw))out.push({t:cap1(listWords(kws))+": it "+listWords(kws.map(w=>KW[w]))+".",box:paraBox(k),prio:3,kw:1});
      return;
    }
    // What the card does comes first: a plain-words reading outranks a quote, the first ability the second.
    if(abilities<2){const l=abilityLine(p);if(l){const quoted=l.charAt(0)==="“";add(l,paraBox(k),abilities?(quoted?3:7.5):(quoted?7:10));abilities++;}}
  });
  // The cost, the colours, the body.
  const mv=CMD.mv,word=numWord(mv);
  if(CMD.cost)add(mv>=6?"Costs "+word+", so ramp comes first.":mv>=4?"Costs "+word+", so we need early plays.":mv===3?"Costs three, so it comes down early and is cheap to recast.":"Costs only "+word+", so it arrives early and is cheap to recast.",costBox(),8);
  const avg=k=>{const i=R.findIndex(g=>g.key===k);return i>=0?RANK_AVG[i]:0;};
  const has=k=>R.some(g=>g.key===k),colours=cap1(IDENTITY_WORDS);
  const cLine=!IDENTITY?"Colourless: only colourless cards, so artifacts do most of the work."
    :IDENTITY.length===5?"All five colours: every card is open to us, if the mana can cast it."
    :IDENTITY==="U"?(avg("counter")>=avg("removal")?"Mono-blue: counterspells are our removal.":"Mono-blue: little can destroy a threat, so we bounce and counter instead.")
    :!IDENTITY.includes("U")?"No blue, so no counterspells: removal has to answer every threat."
    :avg("counter")>=3?"Blue gives us counterspells: "+CMDN+" decks run about "+numWord(Math.round(avg("counter")))+"."
    :colours+": we can "+listWords(["counter spells"].concat(has("recursion")?["bring cards back from the graveyard"]:[]))+".";
  add(cLine,costBox(),7.2);
  if(CMD.pt&&/^\d+\/\d+$/.test(CMD.pt)&&!/enters with|\+1\/\+1 counters? on (?:it|~)/i.test(CMD.text)){const [p,t]=CMD.pt.split("/").map(Number);
    if(t>0&&t<=2&&mv>=3)add("A "+CMD.pt+" for "+word+": it dies to almost anything, so protection matters.",CARD_BOX.pt,5);
    else if(p>=6)add("A "+CMD.pt+": big enough to win fights on its own.",CARD_BOX.pt,5);}
  const tribe=(CMD.hooks||[]).find(h=>h.startsWith("tribe:"));
  if(tribe)add("A "+tribe.slice(6)+" that cares about "+(HOOKLABEL[tribe]||tribe.slice(6))+", so the deck wants as many as it can hold.",CARD_BOX.type,2);
  // What real decks with this commander run.
  if(PLAN_STATS&&PLAN_STATS.decks>0){
    const ty=PLAN_STATS.types,kinds=["creature","instant","sorcery","artifact","enchantment","planeswalker"].filter(k=>ty[k]>=1).sort((a,b)=>ty[b]-ty[a]).slice(0,2);
    const name={creature:"creatures",instant:"instants",sorcery:"sorceries",artifact:"artifacts",enchantment:"enchantments",planeswalker:"planeswalkers"};
    add(PLAN_STATS.decks.toLocaleString("en-US")+" "+CMDN+" decks on EDHREC average "+listWords([Math.round(ty.land)+" lands"].concat(kinds.map(k=>Math.round(ty[k])+" "+name[k])))+".",CARD_BOX.name,6);
    const cv=PLAN_STATS.curve||{},n=Object.values(cv).reduce((a,b)=>a+b,0),low=(cv["1"]||0)+(cv["2"]||0)+(cv["0"]||0);
    if(n>=20){const meanMv=Object.entries(cv).reduce((a,[k,v])=>a+(+k)*v,0)/n;
      add(low/n>=.5?"More than half the spells in those decks cost two or less.":"Their spells average "+meanMv.toFixed(1)+" mana, so the deck can go big.",CARD_BOX.art,1);}
  }
  // About eight seconds: drop the least telling lines until it fits, then keep the card's own order.
  const dur=l=>Math.max(1500,Math.min(2500,900+l.t.length*24));
  const keep=out.slice();
  while(keep.length>3&&keep.reduce((a,l)=>a+dur(l),0)>8600){const low=keep.reduce((a,l)=>l.prio<a.prio?l:a,keep[0]);keep.splice(keep.indexOf(low),1);}
  return keep.map(l=>({t:l.t,box:l.box,ms:dur(l)}));
}
