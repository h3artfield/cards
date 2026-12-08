
let deck=new Set(), order=[], focus=0, cname="", seed=0, auto=null, wasDone=false;
let paused=new Set(), sel=null, swapOut=null, whatIf=null, past=[], busy=false, soundOn=false;
const BASE_N=C.length;
let found=new Set(), forksDone=new Set(), fork=null, target=1, flying=false, shown=0, scoreTarget=0, hotT=0, lastAdded=null, lastAddedT=0;
/* setup: the sliders, before anything is on the map. study: the Professor reads the commander. plan: the ranks are drawn and he gives the plan. build: act 1 onward. */
let phase="build", planNow=null, mapDirty=false, begun=false;
const rv=R.map(()=>1);
const $=id=>document.getElementById(id);
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
const active=i=>deck.has(i)&&!paused.has(i);
const lit=()=>C.filter(c=>active(c.i));
const count=r=>C.filter(c=>c.r===r&&active(c.i)).length;
const standing=r=>order.filter(i=>C[i].r===r).length;
const done=()=>R.every((g,i)=>count(i)>=g.t);
const plural=(n,w)=>n+" "+w+(n===1?"":"s");
/* Two pieces link when they care about the same thing as the commander (tokens, counters, Elves…). */
const shared=(a,b)=>(a.hooks||[]).filter(h=>(b.hooks||[]).includes(h));
const linky=c=>!!(c&&c.hooks&&c.hooks.length);
const pairs=c=>o=>shared(c,o).length>0;
const hookWord=h=>HOOKLABEL[h]||String(h).replace(/^tribe:/,"")+"s";
function related(c){return linky(c)?C.filter(o=>active(o.i)&&o.i!==c.i&&pairs(c)(o)):[];}
/* A card also works with the Commander when it is what sets off the Commander's own triggers: an instant or sorcery for a
   spellslinger, a draw for a commander that triggers on draws, a creature for one that counts creatures, and so on. */
const CMD_TXT=String(CMD.text||"").toLowerCase();
const typeOf=c=>String(c.line||c.type||"");
const FEEDS=[
  [/whenever (?:you|a player) casts? (?:an? )?(?:instant|sorcery)|instant (?:and|or) sorcery spells? you cast|whenever you cast a noncreature/,
    c=>/instant|sorcery/i.test(typeOf(c))||(/noncreature/.test(CMD_TXT)&&!/creature|land/i.test(typeOf(c)))],
  [/whenever (?:you|a player) draws?/,c=>/\bdraws?\b/.test(txt(c))],
  [/whenever (?:a|another) (?:nontoken )?creature (?:you control )?(?:enters|dies)|creatures? you control (?:get|have)/,c=>/creature/i.test(typeOf(c))||/create[^.]*creature token/.test(txt(c))],
  [/whenever (?:one or more )?tokens?|for each token/,c=>/create[^.]*token/.test(txt(c))],
  [/whenever you gain life/,c=>/gains? [^.]{0,20}life|lifelink/.test(txt(c))],
  [/landfall|whenever a land (?:you control )?enters/,c=>/search your library for [^.]*land|play an additional land|lands? [^.]*onto the battlefield/.test(txt(c))],
  [/\+1\/\+1 counter/,c=>/\+1\/\+1 counter|proliferate/.test(txt(c))],
  [/whenever you cast an artifact|artifacts? you control/,c=>/artifact/i.test(typeOf(c))],
  [/whenever you cast an enchantment|enchantments? you control|constellation/,c=>/enchantment/i.test(typeOf(c))]
];
const CMD_FEEDS=FEEDS.filter(([re])=>re.test(CMD_TXT)).map(([,f])=>f);
const feedsCommander=c=>!!c&&c.i!==-1&&CMD_FEEDS.some(f=>f(c));
const linksCommander=c=>!!c&&c.i!==-1&&(shared(c,CMD).length>0||feedsCommander(c));
function linkWhy(a,b){
  if(a.i===-1||b.i===-1){const o=a.i===-1?b:a,s=shared(o,CMD);return s.length?CMDN+" and "+o.name+" both care about "+hookWord(s[0])+".":o.name+" sets off "+CMDN+"'s own ability.";}
  return a.name+" and "+b.name+" both care about "+hookWord(shared(a,b)[0])+".";
}
/* Combo pieces, kept up to date by combos.js from Commander Spellbook: names in the deck's complete combos, and the lines between them. */
let comboPieces=new Set(),comboLinks=[],sbReport=null,sbBusy=false,sbUnavailable=false;
const lineable=c=>linky(c)||feedsCommander(c);
const isComboPiece=c=>!!c&&comboPieces.has(String(c.name).toLowerCase());
function linkCount(L){let n=0;for(let a=0;a<L.length;a++){if(!linky(L[a]))continue;for(let b=a+1;b<L.length;b++)if(pairs(L[a])(L[b]))n++;}return n;}
function stats(){
  const L=lit(),links=linkCount(L);
  const full=R.filter((g,i)=>count(i)>=g.t).length, fnd=L.length*10+full*25, mul=1+Math.min(links,200)*0.01;
  const avg=L.length?L.reduce((a,c)=>a+c.mv,0)/L.length:0;
  const tutors=rankKey("tutor")>=0?count(rankKey("tutor")):0;
  let heat=L.filter(c=>c.gc).length*16+tutors*5; L.forEach(c=>{if(c.mv<=1&&rankKey("ramp")===c.r)heat+=3;if(rankKey("counter")===c.r)heat+=2;});
  return {L,fnd,mul,score:Math.round(fnd*mul),avg,heat:Math.min(100,heat)};
}
const zoneOf=h=>{const k=ZONES.findIndex(z=>h<z[1]);return k<0?3:k;};

/* ---- what the player asked for at setup ---- */
const CFG=window.WAR_TABLE_CONFIG||{};
const txt=c=>((c.text||"")+" "+(c.line||c.type||"")).toLowerCase();
const isSpell=c=>/instant|sorcery/i.test(c.line||c.type||"");
const inRank=(c,k)=>c.r===rankKey(k);
const STYLE_BOOST={
  "aggressive-proactive":c=>(c.mv<=3&&/creature/i.test(c.type)?2:0)+(/attacks?|haste|combat damage/.test(txt(c))?1:0),
  "value-midrange":c=>inRank(c,"draw")||inRank(c,"recursion")?2:0,
  "control-reactive":c=>inRank(c,"removal")||inRank(c,"counter")||inRank(c,"wipe")?2:0,
  "tempo-disruptive":c=>(isSpell(c)&&c.mv<=2?2:0)+(/to its owner's hand/.test(txt(c))?1:0),
  "engine-synergy":c=>c.tag==="y"?2:(c.syn||0)>0.2?1:0,
  "toolbox-adaptive":c=>inRank(c,"tutor")?2:/search your library/.test(txt(c))?1:0,
  "big-mana-battlecruiser":c=>c.mv>=6?2:inRank(c,"ramp")?1:0,
  "all-in-explosive":c=>inRank(c,"finisher")?2:/additional combat|double/.test(txt(c))?1:0,
  "defensive-pillow-fort":c=>inRank(c,"protection")||/can't attack you|prevent all/.test(txt(c))?2:0,
  "political-diplomatic":c=>/each player|\bvote|monarch/.test(txt(c))?2:0,
  "stax-taxes":c=>/costs? [^.]* more|don't untap|can't cast/.test(txt(c))?2:0,
  "chaotic-variance":c=>/random|flip a coin|roll a/.test(txt(c))?2:0
};
const WIN_BOOST={
  "combat-board":c=>inRank(c,"finisher")||/creatures you control get/.test(txt(c))?2:0,
  "prefer-combo":c=>inRank(c,"tutor")||/untap|infinite/.test(txt(c))?1:0,
  "alternative-wins":c=>/win the game/.test(txt(c))?3:0,
  "win-strongest":c=>c.tag==="s"?1:0,
  "avoid-combos":c=>/untap all|infinite/.test(txt(c))?-3:0
};
const CS_BOOST={
  "commander-centric":c=>c.tag==="y"||(c.syn||0)>=0.3?2:0,
  "independent":c=>c.tag==="s"?2:(c.syn||0)>=0.4?-1:0
};
const THEME_RANK={"ramp":"ramp","card-draw":"draw"};
/* The tempo and reliance sliders replace the old playstyle and commander-style choices; other playstyles still come from the advanced form. */
const PLAN_S=()=>(window.WT_PLAN&&window.WT_PLAN.S)||{bracket:3,tempo:2,rely:2,budget:7};
const SLIDER_STYLES=new Set(["aggressive-proactive","control-reactive"]);
function prefScore(c){
  let s=0;const t=txt(c),S=PLAN_S(),T=tempoOf(S),Rl=relyOf(S);
  (CFG.themes||[]).forEach(id=>{
    if(THEME_RE[id]&&THEME_RE[id].test(t))s+=3;
    if(id==="tribal-kindred"&&(c.hooks||[]).some(h=>h.startsWith("tribe:")))s+=3;
    if(THEME_RANK[id]&&inRank(c,THEME_RANK[id]))s+=3;
  });
  if(T<0)s+=-T*STYLE_BOOST["aggressive-proactive"](c);else if(T>0)s+=T*STYLE_BOOST["control-reactive"](c);
  if(Rl<0)s+=-Rl*CS_BOOST["commander-centric"](c);else if(Rl>0)s+=Rl*CS_BOOST.independent(c);
  if(STYLE_BOOST[CFG.style]&&!SLIDER_STYLES.has(CFG.style))s+=STYLE_BOOST[CFG.style](c);
  if(WIN_BOOST[CFG.win])s+=WIN_BOOST[CFG.win](c);
  return s;
}
/* What the Professor may offer: under the budget, and no Game Changers when building for bracket 1 or 2. */
function offerable(c){
  const S=PLAN_S(),ceil=BUDGETS[S.budget];
  return (ceil==null||c.usd==null||c.usd<=ceil)&&!(S.bracket<=2&&c.gc);
}
const availOf=r=>C.filter(c=>c.r===r&&(deck.has(c.i)||offerable(c))).length;
/* How a card fits the way this deck wins. Combat cards (extra combats, anthems, equipment, attack triggers) only fit a deck
   that fights with creatures; a spellslinger never gets offered them. */
const COMBAT_RE=/additional combat|extra combat|creatures you control get \+|double strike|whenever (?:a|another) creature you control (?:enters|attacks)|equipped creature|attacks? each combat|whenever [^.]* attacks/;
let boardMemo={key:"",v:false};
function boardPlan(){
  const L=lit(),key=L.length+":"+order.length;if(boardMemo.key===key)return boardMemo.v;
  let v;if(/instant or sorcery|noncreature spell|whenever you draw/.test(CMD_TXT))v=false;
  else if(/creatures?|tokens?|attack|combat/.test(CMD_TXT))v=true;
  else if(L.length<8)v=true;
  else v=L.filter(c=>/creature/i.test(typeOf(c))||/create[^.]*token/.test(txt(c))).length/L.length>=.35;
  boardMemo={key,v};return v;
}
function planFit(c){
  let s=0;if(linksCommander(c))s+=2;if(linky(c)&&related(c).length)s+=1;if((c.syn||0)>.15)s+=1;
  if(COMBAT_RE.test(txt(c))&&!boardPlan())s-=4;
  return s;
}
const onPlan=c=>planFit(c)>-3;

/* ---- reasons that come from this deck, never the card's rules text ---- */
const ROLE_PLAIN={ramp:"Gets your mana up early",draw:"Refills your hand",removal:"Answers one threat",wipe:"Resets the board when you fall behind",
  protection:"Keeps your board alive through removal",tutor:"Finds the piece you need",counter:"Stops a spell before it lands",
  recursion:"Gets back what you lost",engine:"Builds "+CMDN+"'s plan",payoff:"Pays off "+CMDN+"'s plan",finisher:"Ends the game"};
const rolePlain=c=>ROLE_PLAIN[R[c.r].key]||R[c.r].d;
function plateReason(c){
  const g=R[c.r],n=count(c.r),rel=related(c),pop=c.stat?" "+c.stat.split(" · ")[0]+".":"";
  if(rel.length>=2)return rolePlain(c)+", and works with the "+rel.length+" pieces here that care about "+hookWord(shared(c,rel[0])[0])+"."+pop;
  if(n<g.t)return rolePlain(c)+"."+pop;
  return rolePlain(c)+"."+pop;
}
/* A full rank can still be weak in a way the count hides; the meter and the Professor both read this. */
function rankNote(i){
  const g=R[i],L=lit().filter(c=>c.r===i),half=Math.ceil(g.t/2);
  if(L.length<g.t)return "";
  if(g.key==="draw"){const rep=L.filter(c=>!isSpell(c)).length;if(rep<half)return "only "+rep+" draw more than once";}
  if(g.key==="ramp"){const cheap=L.filter(c=>c.mv<=2).length;if(cheap<half)return "only "+cheap+" cost 2 or less";}
  if(g.key==="removal"){const fast=L.filter(c=>/instant/i.test(c.line||c.type)||/\bflash\b/i.test(c.text||"")).length;if(fast<half)return "only "+fast+" at instant speed";}
  return "";
}
/* How much a piece earns its slot: how often this commander's decks play it, its synergy, its links, and what the player asked for. */
const keepScore=c=>(c.incl||0)*3+(c.syn||0)*2+Math.min(related(c).length,10)*0.05+prefScore(c)*0.15;
/* When a rank is full, a new card takes the place of its weakest piece; a benched piece goes first. */
function weakestIn(r,except){
  return order.filter(k=>C[k].r===r&&k!==except).sort((a,b)=>(paused.has(b)-paused.has(a))||(autoScore(C[a])-autoScore(C[b]))||(C[b].mv-C[a].mv))[0];
}
function weakWhy(c){
  if(paused.has(c.i))return "it is benched";
  if(c.incl>0)return "only "+Math.round(c.incl*100)+"% of "+CMDN+" decks play it";
  return "it is not in "+CMDN+"'s usual lists";
}
function swapFor(c){return count(c.r)>=R[c.r].t?weakestIn(c.r,c.i):undefined;}
function offerNote(c){
  const cb=typeof comboFor==="function"?comboFor(c):null;
  if(cb)return "Completes a combo with "+cb.cards.filter(n=>n.toLowerCase()!==c.name.toLowerCase()).join(" + ")+": "+cb.produces.slice(0,2).join(", ").toLowerCase()+".";
  if(swapOut!=null&&deck.has(swapOut))return "Takes the place of "+C[swapOut].name+". "+plateReason(c);
  const out=swapFor(c);
  if(out!=null)return "Swaps out "+C[out].name+" ("+weakWhy(C[out])+"). "+plateReason(c);
  return plateReason(c);
}
/* The Professor says two sentences at most; anything more waits behind "Tell me more". The player's own question is echoed in full. */
const SENTENCE_BREAK=/(?<=[.!?]["”')]?)\s+(?=[A-Z"“(])/;
function say(lines){
  const box=$("say"),more=el("div","say-more");box.textContent="";more.hidden=true;let left=2;
  lines.forEach(l=>{if(!l)return;const cls=l.syn?"syn":l.q?"q":l.think?"think":"",text=String(l.t||l.q||l.think||l);
    if(l.q){box.appendChild(el("p",cls,text));return;}
    if(left<=0){more.appendChild(el("p",cls,text));return;}
    const parts=text.split(SENTENCE_BREAK);
    if(parts.length<=left){box.appendChild(el("p",cls,text));left-=parts.length;return;}
    box.appendChild(el("p",cls,parts.slice(0,left).join(" ")));more.appendChild(el("p",cls,parts.slice(left).join(" ")));left=0;});
  if(more.childNodes.length){const b=el("button","say-more-link","Tell me more");b.type="button";
    b.onclick=()=>{more.hidden=!more.hidden;b.textContent=more.hidden?"Tell me more":"Show less";};box.append(more,b);}
}
function stamp(text){const s=$("stamp");s.className="stamp";if(!text)return;s.textContent=text;void s.offsetWidth;s.className="stamp show";}
function banner(d){const b=$("banner");b.className="banner";b.textContent="";b.append(el("small","","Discovery"),el("b","",d.n),el("span","",d.line));void b.offsetWidth;b.className="banner show";}
const stockLine=c=>c&&c.stock?"In the case at the Lodge"+(c.stock.price!=null?", $"+Number(c.stock.price).toFixed(2):"")+".":"";
function readout(c,extra){const r=$("readout");r.textContent="";if(!c){r.textContent=extra||"Hover a card or a piece to read it here.";return;}
  r.append(el("b","",c.name),el("i","","MV "+c.mv+" · "+c.type+(c.i>=0?" · "+R[c.r].d+(paused.has(c.i)?" · paused":""):"")+(c.gc?" · Game Changer":"")),document.createTextNode(c.why));
  const extraLine=[c.stat,stockLine(c)].filter(Boolean).join(" · ");if(extraLine)r.append(el("i","stock",extraLine));}
function verdict(head,text){const v=$("verdict");v.textContent="";v.append(el("b","",head),document.createTextNode(text));if($("drWar").hidden)openDrawer("drWar");}

/* ---------------- 3D scene ---------------- */
const stage=$("stage"), tip=$("tip");
let renderer,scene,camera,handG,ray,ndc=new THREE.Vector2(9,9),ptr={x:0,y:0,inside:false};
const tpl={}, pieces=new Map(), tweens=[], sparks=[];
let candle=null, dust=null, look={x:0};
let hand=[], opening=[], insp=null, arcs=[], arcKey="", ghost=null, hoverHand=null, hoverPiece=null, hoverArc=null, hoverRank=-1, plinth=null, mapCtx, mapTex, stones=[], wall=null;
/* The Commander stands at the front of the table, the camp at the back. */
const CMDP=new THREE.Vector3(0,0,4.9), CAMP=new THREE.Vector3(0,0,-5.9);
const ease=k=>1-Math.pow(1-k,3), easeIO=k=>k<.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2;
const bounce=k=>{const n=7.5625,d=2.75;if(k<1/d)return n*k*k;if(k<2/d)return n*(k-=1.5/d)*k+.75;if(k<2.5/d)return n*(k-=2.25/d)*k+.9375;return n*(k-=2.625/d)*k+.984375;};
function tween(dur,fn,done,delay){if(still){fn(1);done&&done();return;}tweens.push({t0:performance.now()+(delay||0),dur,fn,done});}
/* Where the next card of area r lands: its slots fill from the ring outward, row by row. */
const nextSlot=r=>slotPos(r,standing(r));
function slotPos(r,k){const p=slotXZ(r,k);return new THREE.Vector3(p.x,0,p.z);}
const ringPos=r=>{const p=ringXZ(r);return new THREE.Vector3(p.x,0,p.z);};
function canvasTex(w,h,draw,flip){const c=document.createElement("canvas");c.width=w;c.height=h;draw(c.getContext("2d"),w,h);const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.anisotropy=4;if(flip===false)t.flipY=false;return t;}
function wrapText(x,text,px,py,maxW,lh){let line="";text.split(" ").forEach(w=>{const t=line?line+" "+w:w;if(x.measureText(t).width>maxW&&line){x.fillText(line,px,py);py+=lh;line=w;}else line=t;});if(line)x.fillText(line,px,py);}
function drawCard(x,W,H,c){
  x.fillStyle=FRAME[c.col];rr(x,0,0,W,H,26);x.fill();
  x.fillStyle="#efe6cf";rr(x,20,20,W-40,H-40,12);x.fill();
  x.fillStyle="#1c2433";let fs=38;x.font=fs+"px 'IM Fell English', Georgia, serif";while(x.measureText(c.name).width>W-130&&fs>22){fs-=2;x.font=fs+"px 'IM Fell English', Georgia, serif";}
  x.textBaseline="middle";x.fillText(c.name,36,62);
  if(!c.land){x.beginPath();x.arc(W-58,60,26,0,7);x.fill();x.fillStyle="#efe6cf";x.font="700 30px 'Alegreya Sans', sans-serif";x.textAlign="center";x.fillText(String(c.mv),W-58,62);x.textAlign="left";}
  const g=x.createRadialGradient(W*.35,150,10,W/2,230,330);g.addColorStop(0,"#27385a");g.addColorStop(1,"#0d1524");x.fillStyle=g;x.fillRect(36,100,W-72,270);
  let s=(c.i+7)*97+13;const rnd=()=>(s=(s*16807+7)%2147483647)/2147483647;const col=c.land?"#ebe2cc":R[c.r].c;
  x.fillStyle="#ebe2cc";for(let k=0;k<40;k++){x.globalAlpha=.25+rnd()*.5;x.fillRect(40+rnd()*(W-80),104+rnd()*262,2,2);}x.globalAlpha=1;
  const pts=[];for(let k=0;k<5;k++)pts.push([80+rnd()*(W-160),135+rnd()*200]);
  x.strokeStyle=col;x.lineWidth=2.5;x.setLineDash([8,7]);x.beginPath();pts.forEach((p,k)=>x[k?"lineTo":"moveTo"](p[0],p[1]));x.stroke();x.setLineDash([]);
  x.fillStyle=col;pts.forEach((p,k)=>{x.beginPath();if(k===2){const z=30;if(c.rel==="c"){x.moveTo(p[0],p[1]-z*1.4);x.lineTo(p[0]+z,p[1]);x.lineTo(p[0],p[1]+z*1.4);x.lineTo(p[0]-z,p[1]);}
    else if(c.rel==="r"){for(let q=0;q<8;q++){const a=q*Math.PI/4-Math.PI/2,rad=q%2?z*.55:z*1.6;x[q?"lineTo":"moveTo"](p[0]+Math.cos(a)*rad,p[1]+Math.sin(a)*rad);}}
    else x.arc(p[0],p[1],z,0,7);}else x.arc(p[0],p[1],9,0,7);x.fill();});
  x.fillStyle="#1c2433";x.font="700 25px 'Alegreya Sans', sans-serif";x.fillText(c.type,36,402);
  x.fillRect(36,424,W-72,2);
  x.font="27px 'Alegreya Sans', sans-serif";x.textBaseline="top";wrapText(x,c.why||"",36,442,W-72,34);
  x.fillStyle="#4a5670";x.font="700 19px 'Alegreya Sans', sans-serif";x.textBaseline="alphabetic";
  x.fillText((c.land?"LAND":c.i<0?"COMMANDER":R[c.r].d.toUpperCase()),36,H-40);
  if(!c.land){x.textAlign="right";x.fillText((linky(c)?hookWord(c.hooks[0]):"Support").toUpperCase(),W-36,H-40);x.textAlign="left";}
}
function rrPath(x,a,b,w,h,r){x.moveTo(a+r,b);x.arcTo(a+w,b,a+w,b+h,r);x.arcTo(a+w,b+h,a,b+h,r);x.arcTo(a,b+h,a,b,r);x.arcTo(a,b,a+w,b,r);x.closePath();}
function rr(x,a,b,w,h,r){x.beginPath();rrPath(x,a,b,w,h,r);}
const faceCache=new Map(), IMG={}, faces=[];
function upgrade(f){const u=IMG[f.name];if(!u||f.done)return;f.done=true;const im=new Image();im.crossOrigin="anonymous";
  im.onload=()=>{const x=f.tex.image.getContext("2d");x.fillStyle="#111";x.fillRect(0,0,512,716);x.drawImage(im,0,0,512,716);f.tex.needsUpdate=true;realCount++;imgNote();};im.onerror=()=>{};im.src=u;}
function makeFace(c,flip){const tex=canvasTex(512,716,(x,W,H)=>drawCard(x,W,H,c),flip),f={name:c.name,tex,done:false};faces.push(f);upgrade(f);return tex;}
function faceTex(c){const key=c.land?c.name:c.i;if(!faceCache.has(key))faceCache.set(key,makeFace(c));return faceCache.get(key);}
let realCount=0;
function imgNote(){const n=$("imgNote");if(n)n.textContent=realCount?"Card images are loaded from Scryfall. Cards are copyright Wizards of the Coast.":"Card faces here are drawn stand-ins, because this preview cannot load outside images. Served from your own site, the same page loads the real card images from Scryfall.";}
/* The pool already carries Scryfall images; only the basic lands are fetched here. */
async function loadScryfall(){
  if(CMD.img)IMG[CMD.name]=CMD.img;C.forEach(c=>{if(c.img)IMG[c.name]=c.img;});faces.forEach(upgrade);
  try{const res=await fetch("https://api.scryfall.com/cards/collection",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({identifiers:BASICS.map(n=>({name:n}))})});
    if(!res.ok)return;const j=await res.json();
    (j.data||[]).forEach(d=>{const n=d.name.split(" // ")[0],u=imgOf(d);if(u)IMG[n]=u;});
    online=true;faces.forEach(upgrade);
  }catch(e){}
}
let backTex,cardGeo,edgeMat;
function cardMesh(c){
  const face=new THREE.MeshBasicMaterial({map:faceTex(c),toneMapped:false}),back=new THREE.MeshBasicMaterial({map:backTex,toneMapped:false});
  const m=new THREE.Mesh(cardGeo,[face,edgeMat,back]);m.userData.card=c;m.renderOrder=10;return m;
}
function labelMesh(text,why){const t=canvasTex(640,280,(x,W,H)=>{x.fillStyle="rgba(24,18,13,.95)";rr(x,0,0,W,H,16);x.fill();x.strokeStyle="#d9b061";x.lineWidth=3;rr(x,2,2,W-4,H-4,16);x.stroke();
  x.fillStyle="#d9b061";x.font="700 30px 'Alegreya Sans', sans-serif";x.textAlign="center";x.textBaseline="middle";x.fillText(text.toUpperCase(),W/2,34);
  x.fillStyle="#ebe2cc";x.font="26px 'Alegreya Sans', sans-serif";x.textAlign="left";x.textBaseline="top";wrapText(x,why||"",24,62,W-48,31);});
  const m=new THREE.Mesh(new THREE.PlaneGeometry(.56,.245),new THREE.MeshBasicMaterial({map:t,transparent:true,toneMapped:false}));m.position.set(0,.51,.006);return m;}

/* ----- the map: an old parchment sheet on the desk. The paper (fibres, stains, burnt edges, border, compass) is drawn once;
   each area's hand-inked border, empty slots and name go on top whenever the table changes. No grid. ----- */
const MAPX0=-6.3,MAPW=12.6,MAPZ0=-6.9,MAPH=13.6,MW=1900,MH=2048,PX=v=>(v-MAPX0)/MAPW*MW,PZ=v=>(v-MAPZ0)/MAPH*MH,MU=MW/MAPW;
let mapBg=null;
function buildMapBg(){
  mapBg=document.createElement("canvas");mapBg.width=MW;mapBg.height=MH;const x=mapBg.getContext("2d");
  let sd=11;const rnd=()=>(sd=(sd*16807)%2147483647)/2147483647;
  // A photographed paper scan, aged to an old map's warm tone; flat colour only if the scan has not loaded.
  if(TEXI.paper){x.drawImage(TEXI.paper,0,0,MW,MH);x.globalCompositeOperation="multiply";x.fillStyle="#c9ac78";x.fillRect(0,0,MW,MH);x.globalCompositeOperation="source-over";}
  else{x.fillStyle="#d0ba8e";x.fillRect(0,0,MW,MH);}
  const g=x.createRadialGradient(MW/2,MH/2,300,MW/2,MH/2,1500);g.addColorStop(0,"rgba(120,90,40,0)");g.addColorStop(1,"rgba(120,90,40,.22)");x.fillStyle=g;x.fillRect(0,0,MW,MH);
  // Fold lines: the map has been folded in thirds and in half.
  [[MW/3,0,MW/3,MH],[2*MW/3,0,2*MW/3,MH],[0,MH/2,MW,MH/2]].forEach(f=>{x.strokeStyle="rgba(70,45,15,.16)";x.lineWidth=5;x.beginPath();x.moveTo(f[0],f[1]);x.lineTo(f[2],f[3]);x.stroke();
    x.strokeStyle="rgba(255,245,220,.22)";x.lineWidth=2;x.beginPath();x.moveTo(f[0]+3,f[1]+3);x.lineTo(f[2]+3,f[3]+3);x.stroke();});
  for(let k=0;k<14;k++){const cx=rnd()*MW,cy=rnd()*MH,rad=80+rnd()*260,gg=x.createRadialGradient(cx,cy,rad*.2,cx,cy,rad);gg.addColorStop(0,"rgba(120,80,30,0)");gg.addColorStop(.85,"rgba(120,80,30,"+(.03+rnd()*.05)+")");gg.addColorStop(1,"rgba(120,80,30,0)");x.fillStyle=gg;x.fillRect(cx-rad,cy-rad,rad*2,rad*2);}
  [[0,0,MW,150,0,1],[0,MH-150,MW,150,0,-1],[0,0,150,MH,1,0],[MW-150,0,150,MH,-1,0]].forEach(e=>{const gg=e[4]?x.createLinearGradient(e[4]>0?0:MW,0,e[4]>0?150:MW-150,0):x.createLinearGradient(0,e[5]>0?0:MH,0,e[5]>0?150:MH-150);gg.addColorStop(0,"rgba(70,40,12,.55)");gg.addColorStop(1,"rgba(70,40,12,0)");x.fillStyle=gg;x.fillRect(e[0],e[1],e[2],e[3]);});
  x.strokeStyle="#4a3418";x.lineWidth=7;x.strokeRect(54,54,MW-108,MH-108);x.lineWidth=2;x.strokeRect(70,70,MW-140,MH-140);
  for(let c=0;c<4;c++){const cx=c%2?MW-62:62,cy=c<2?62:MH-62;x.fillStyle="#4a3418";x.beginPath();for(let q=0;q<8;q++){const a=q*Math.PI/4,rad=q%2?9:24;x[q?"lineTo":"moveTo"](cx+Math.cos(a)*rad,cy+Math.sin(a)*rad);}x.fill();}
  // The compass rose, in the open corner beside the Commander.
  const cx=PX(4.75),cy=PZ(5.35);x.save();x.translate(cx,cy);x.strokeStyle="#4a3418";x.fillStyle="#4a3418";x.lineWidth=2;
  x.beginPath();x.arc(0,0,92,0,7);x.stroke();x.beginPath();x.arc(0,0,78,0,7);x.stroke();
  for(let q=0;q<16;q++){const a=q*Math.PI/8,L=q%4===0?112:q%2===0?78:50;x.beginPath();x.moveTo(0,0);x.lineTo(Math.cos(a-.09)*L*.3,Math.sin(a-.09)*L*.3);x.lineTo(Math.cos(a)*L,Math.sin(a)*L);x.lineTo(Math.cos(a+.09)*L*.3,Math.sin(a+.09)*L*.3);x.closePath();q%2?x.stroke():x.fill();}
  x.font="italic 34px 'IM Fell English', Georgia, serif";x.textAlign="center";x.textBaseline="middle";x.fillText("N",0,-132);x.restore();
}
/* A rectangle inked by hand: each side wavers a little, the same way every time for the same box. */
function inkRect(x,a,b,w,h){let sd=Math.round(a*7+b*13)||1;const j=()=>((sd=(sd*16807)%2147483647)/2147483647-.5)*5;
  x.beginPath();const P=[[a,b],[a+w,b],[a+w,b+h],[a,b+h]];
  for(let e=0;e<4;e++){const p=P[e],q=P[(e+1)%4];for(let t=0;t<=8;t++){const X=p[0]+(q[0]-p[0])*t/8+j(),Y=p[1]+(q[1]-p[1])*t/8+j();(e||t)?x.lineTo(X,Y):x.moveTo(X,Y);}}x.closePath();x.stroke();}
/* Each area's patch of the map: its column's width, from behind its back row to just in front of its name. Neighbours share an edge. */
/* The Commander's corner: the open parchment left of the Plinth, inked like a page of a war ledger. The deck's name, the
   Commander's flavour text (or the battle plan when the card has none), then the deck in numbers: cards, bracket, combos,
   the mana curve and the colours. It sits at the foot of the map beside the Plinth, grows upward only as far as the areas
   leave room, and drops its last lines first when space runs out. */
function inkLines(x,text,maxW){const out=[];let line="";String(text).split(/\s+/).forEach(w=>{const t=line?line+" "+w:w;if(x.measureText(t).width>maxW&&line){out.push(line);line=w;}else line=t;});if(line)out.push(line);return out;}
function drawLedger(x){
  const leftBottom=Math.max(CMDP.z-2.6,...R.map((g,r)=>g.on&&rv[r]>0&&g.x0===COLS[0]?areaBounds(r).z1:-99));
  const x0=PX(MAPX0+.75),x1=PX(CMDP.x-1.2),top=PZ(leftBottom)+30,bottom=PZ(MAPZ0+MAPH-.62),W=x1-x0;
  if(W<260||bottom-top<60)return;
  x.save();x.textAlign="left";x.textBaseline="alphabetic";
  const fit=(text,font,max,min)=>{let f=max;x.font=font.replace("#",f);while(x.measureText(text).width>W&&f>min){f-=2;x.font=font.replace("#",f);}return f;};
  // Each item knows its height and draws itself from a top edge; the list is in order of importance.
  const items=[];
  if(cname){const f=fit(cname,"italic #px 'IM Fell English', Georgia, serif",70,40);
    items.push({h:f+18,draw:y=>{x.font="italic "+f+"px 'IM Fell English', Georgia, serif";x.fillStyle="#5c2412";x.fillText(cname,x0,y+f);}});}
  // The flavour text with whoever said it; a card without one is represented by its battle plan.
  const raw=String((CMD.study&&CMD.study.flavor)||"").replace(/\s+/g," ").trim();
  let quote=raw,by=CMDN;const dash=raw.match(/^(.*?)\s*[—–]\s*([^—–]+)$/);if(dash){quote=dash[1];by=dash[2];}
  if(!quote&&planNow&&(phase==="plan"||phase==="build")){quote=planSentence(planNow);by="The battle plan";}
  if(quote){x.font="italic 32px 'IM Fell English', Georgia, serif";const lines=inkLines(x,quote,W).slice(0,4);
    items.push({h:lines.length*39+8,draw:y=>{x.font="italic 32px 'IM Fell English', Georgia, serif";x.fillStyle="#24150a";lines.forEach((l,k)=>x.fillText(l,x0,y+32+k*39));}});
    items.push({h:38,draw:y=>{x.font="italic 26px 'IM Fell English', Georgia, serif";x.fillStyle="#5a4526";x.textAlign="right";x.fillText("— "+by,x1,y+26);x.textAlign="left";}});}
  if(phase==="plan"||phase==="build"){
    const L=lit(),M=measured(),inc=sbReport?sbReport.included:null;
    items.push({h:18,draw:y=>{x.strokeStyle="rgba(58,38,14,.55)";x.lineWidth=2;x.beginPath();x.moveTo(x0,y+8);x.lineTo(x1,y+8);x.stroke();}});
    const row=(label,value)=>items.push({h:36,draw:y=>{x.font="700 25px 'Alegreya Sans', sans-serif";x.fillStyle="#5a4526";x.fillText(label,x0,y+30);
      x.font="27px 'Alegreya Sans', sans-serif";x.fillStyle="#24150a";let v=value;
      if(x.measureText(v).width>W-150){while(x.measureText(v+"…").width>W-150&&v.length>4)v=v.slice(0,-1);v=v.replace(/\s+\S*$/,"")+"…";}
      x.fillText(v,x0+150,y+30);}});
    row("Cards",L.length+" of "+TOTAL+" spells · "+LANDS+" lands");
    row("Bracket","Aim "+target+" · Measured "+(M?(M.n==null?M.label:M.n+" ("+M.label+")"):"–"));
    row("Combos",inc==null?(sbUnavailable?"check unavailable":"checking…"):inc.length?inc.length+" · "+inc[0].cards.join(" + "):"none yet");
    // The mana curve as small inked bars, then the colour pips, on one row.
    items.push({h:58,draw:y=>{const bins=[0,0,0,0,0,0,0];L.forEach(c=>{bins[Math.min(7,Math.max(1,c.mv))-1]++;});const mx=Math.max(3,...bins),bw=20,bh=30,base=y+38;
      x.font="700 25px 'Alegreya Sans', sans-serif";x.fillStyle="#5a4526";x.fillText("Curve",x0,base-4);
      bins.forEach((n,k)=>{const bx=x0+150+k*(bw+7),h=Math.max(2,n/mx*bh);x.fillStyle="rgba(36,21,10,.78)";x.fillRect(bx,base-h,bw,h);
        x.font="16px 'Alegreya Sans', sans-serif";x.fillStyle="#5a4526";x.textAlign="center";x.fillText(k===6?"7+":String(k+1),bx+bw/2,base+17);x.textAlign="left";});
      const px=x0+150+7*(bw+7)+26;[...(IDENTITY||"C")].forEach((c,k)=>{x.beginPath();x.arc(px+k*30,base-14,12,0,7);x.fillStyle=COLHEX[c]||"#9aa7b5";x.fill();x.strokeStyle="#24150a";x.lineWidth=2;x.stroke();});}});
  }
  // As many items as fit, in order, set so the last one ends at the foot of the map.
  let total=0,n=0;for(const it of items){if(total+it.h>bottom-top)break;total+=it.h;n++;}
  let y=bottom-total;items.slice(0,n).forEach(it=>{it.draw(y);y+=it.h;});
  x.restore();
}
function areaBounds(r){const g=R[r],left=g.x0===COLS[0];
  return {x0:g.x0-.15,x1:left?COLS[1]-.2:MAPX0+MAPW-.58,z0:g.z-(g.rows-1)*SLOT.row-.5,z1:g.z+.86};}
function drawMap(){
  const x=mapCtx;if(!mapBg)buildMapBg();x.drawImage(mapBg,0,0);
  // While the plan is presented, areas fade in one by one.
  R.forEach((g,r)=>{if(!g.on||rv[r]<=0)return;
    x.save();x.globalAlpha=Math.min(1,rv[r]);
    const b=areaBounds(r),foc=r===focus;
    x.strokeStyle=foc?"rgba(60,36,12,.95)":"rgba(74,52,24,.55)";x.lineWidth=foc?5:3;inkRect(x,PX(b.x0),PZ(b.z0),(b.x1-b.x0)*MU,(b.z1-b.z0)*MU);
    if(foc){x.fillStyle="rgba(255,240,200,.16)";x.fillRect(PX(b.x0),PZ(b.z0),(b.x1-b.x0)*MU,(b.z1-b.z0)*MU);}
    // Empty slots the plan still wants, dashed in ink; past the plan's size the dashes open up.
    const have=standing(r),n=Math.max(g.t,have);
    for(let k=have;k<n;k++){const p=slotXZ(r,k);x.strokeStyle="rgba(58,38,14,.7)";x.lineWidth=3;x.setLineDash(k>=g.t?[5,9]:[13,8]);
      rr(x,PX(p.x-TC.w/2-.02),PZ(p.z-TC.d/2-.02),(TC.w+.04)*MU,(TC.d+.04)*MU,9);x.stroke();}
    x.setLineDash([]);
    // The area's name in plain words, large, in front of its cards; its job after it if the room allows.
    const nx=PX(g.x0+1.3),room=PX(b.x1)-nx-14;x.textAlign="left";x.textBaseline="middle";x.fillStyle="#24150a";
    let f=62;x.font="italic "+f+"px 'IM Fell English', Georgia, serif";while(x.measureText(g.n).width>room&&f>36){f-=2;x.font="italic "+f+"px 'IM Fell English', Georgia, serif";}
    x.fillText(g.n,nx,PZ(g.z+.56));
    const nw=x.measureText(g.n).width,job=ROLE_PLAIN[g.key]||g.d;x.font="27px 'Alegreya Sans', sans-serif";
    if(job&&nw+18+x.measureText(job).width<=room){x.fillStyle="#5a4526";x.fillText(job,nx+nw+18,PZ(g.z+.59));}
    x.restore();});
  x.textAlign="center";x.textBaseline="middle";
  if(phase==="plan"||phase==="build"){x.fillStyle="#6b5330";x.font="italic 30px 'IM Fell English', Georgia, serif";x.fillText("The camp: "+LANDS+" lands, added for you",PX(0),PZ(CAMP.z-.95));}
  drawLedger(x);
  mapTex.needsUpdate=true;
}
const wood=()=>new THREE.MeshStandardMaterial({color:0x5c3d22,roughness:.85}), brass=()=>new THREE.MeshStandardMaterial({color:0xc9a24a,roughness:.4,metalness:.6}), cream=()=>new THREE.MeshStandardMaterial({color:0xe9dfc4,roughness:.9});
function pawn(kind){
  const g=new THREE.Group(),W=wood(),B=brass();
  const add=(geo,mat,x,y,z)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x||0,y||0,z||0);g.add(m);return m;};
  add(new THREE.CylinderGeometry(.21,.22,.04,24),W,0,.02,0);
  const prof=[[.15,.04],[.16,.08],[.1,.2],[.085,.34],[.11,.38],[.06,.42]].map(p=>new THREE.Vector2(p[0],p[1]));
  add(new THREE.LatheGeometry(prof,18),W);add(new THREE.SphereGeometry(.105,18,14),W,0,.5,0);
  if(kind==="draw"){const s=add(new THREE.CylinderGeometry(.045,.045,.32,12),cream(),0,.27,.15);s.rotation.z=Math.PI/2;}
  if(kind==="kill"){add(new THREE.CylinderGeometry(.012,.012,1.0,8),W,.17,.5,0);const c=add(new THREE.ConeGeometry(.06,.11,12),B,.17,1.02,0);c.rotation.z=Math.PI;}
  if(kind==="guard"){add(new THREE.CylinderGeometry(.014,.014,.3,8),W,0,.68,0);add(new THREE.ConeGeometry(.27,.1,20),B,0,.85,0);}
  if(kind==="make"){const t=add(new THREE.TorusGeometry(.15,.03,10,22),B,0,.2,.2);for(let k=0;k<4;k++){const sp=add(new THREE.BoxGeometry(.28,.02,.02),W,0,.2,.2);sp.rotation.z=k*Math.PI/4;}}
  if(kind==="mult"){[[0,.58,.36,.03],[0,.1,.36,.03],[-.18,.34,.03,.5],[.18,.34,.03,.5]].forEach(b=>add(new THREE.BoxGeometry(b[2],b[3],.03),B,b[0],b[1],.18));}
  if(kind==="pay"){add(new THREE.CylinderGeometry(.17,.12,.22,16,1,true),new THREE.MeshStandardMaterial({color:0x8a6a3e,roughness:1,side:THREE.DoubleSide}),0,.36,-.15);add(new THREE.SphereGeometry(.13,12,8),B,0,.42,-.15).scale.y=.4;}
  if(kind==="fin"){add(new THREE.BoxGeometry(.3,.5,.05),new THREE.MeshStandardMaterial({color:0x6e5234,roughness:.9}),0,.36,-.14);g.scale.setScalar(1.75);}
  if(kind==="bell"){const b=add(new THREE.CylinderGeometry(.07,.17,.24,18,1,true),new THREE.MeshStandardMaterial({color:0xc9a24a,roughness:.4,metalness:.6,side:THREE.DoubleSide}),.2,.36,0);b.rotation.z=.15;add(new THREE.BoxGeometry(.03,.5,.03),W,.36,.25,0);}
  if(kind==="hush"){add(new THREE.CylinderGeometry(.12,.12,.02,20),B,.24,.42,0).rotation.z=Math.PI/2;add(new THREE.BoxGeometry(.2,.02,.02),W,.13,.42,0);}
  if(kind==="key"){add(new THREE.TorusGeometry(.06,.015,8,16),B,0,.24,.17);add(new THREE.BoxGeometry(.02,.16,.02),B,0,.13,.17);}
  if(kind==="sexton"){add(new THREE.BoxGeometry(.1,.13,.1),B,.2,.5,0);add(new THREE.SphereGeometry(.035,8,8),new THREE.MeshBasicMaterial({color:0xffd27a}),.2,.5,0);add(new THREE.BoxGeometry(.14,.02,.14),W,-.18,.02,.1);}
  return g;
}
/* ----- cards on the table: the cards are the pieces. Each lies face up in a slot of its area, with a data strip under it. ----- */
const TC={w:.52,d:.728,t:.012};
let tcGeo=null,maxAniso=4,quality="high";
/* A real card: rounded corners and thickness. UVs span the face so the image fills it. */
function tableCardGeo(){
  if(tcGeo)return tcGeo;
  const w=TC.w,d=TC.d,r=.024,s=new THREE.Shape();
  s.moveTo(-w/2+r,-d/2);s.lineTo(w/2-r,-d/2);s.quadraticCurveTo(w/2,-d/2,w/2,-d/2+r);s.lineTo(w/2,d/2-r);s.quadraticCurveTo(w/2,d/2,w/2-r,d/2);
  s.lineTo(-w/2+r,d/2);s.quadraticCurveTo(-w/2,d/2,-w/2,d/2-r);s.lineTo(-w/2,-d/2+r);s.quadraticCurveTo(-w/2,-d/2,-w/2+r,-d/2);
  const g=new THREE.ExtrudeGeometry(s,{depth:TC.t,bevelEnabled:false,curveSegments:5}),p=g.attributes.position,uv=g.attributes.uv;
  for(let k=0;k<p.count;k++)uv.setXY(k,(p.getX(k)+w/2)/w,(p.getY(k)+d/2)/d);
  g.rotateX(-Math.PI/2);tcGeo=g;return g;
}
/* Small images on the war table, large ones for the close-up and a hovered card; at most 24 large faces are held at once. */
const tfCache=new Map(),largeLRU=[],LARGE_MAX=24;
const imgSize=(u,size)=>u?u.replace(/\/(normal|small|large|png)\//,"/"+size+"/"):u;
function tableFace(c,big){
  const key=(c.land?"L:"+c.name:c.i)+(big?"|L":"|S");
  if(tfCache.has(key)){if(big){const k=largeLRU.indexOf(key);if(k>=0)largeLRU.splice(k,1);largeLRU.push(key);}return tfCache.get(key);}
  const W=big?512:256,H=big?716:358;
  const tex=canvasTex(W,H,x=>{x.save();x.scale(W/512,H/716);drawCard(x,512,716,c);x.restore();});tex.anisotropy=maxAniso;
  const u=IMG[c.name];
  if(u){const im=new Image();im.crossOrigin="anonymous";im.onload=()=>{tex.image.getContext("2d").drawImage(im,0,0,W,H);tex.needsUpdate=true;};im.src=imgSize(u,big?"large":"small");}
  tfCache.set(key,tex);
  if(big){largeLRU.push(key);while(largeLRU.length>LARGE_MAX){const old=largeLRU.shift(),t=tfCache.get(old);tfCache.delete(old);
    pieces.forEach(P=>{if(P.faceKey===old)setCardFace(P,false);});if(t)t.dispose();}}
  return tex;
}
function setCardFace(P,big){
  if(!!P.big===!!big)return;P.big=!!big;
  P.card.material[0].map=tableFace(P.c,big);P.faceKey=(P.c.i)+(big?"|L":"|S");
}
/* Cards on the table take the lamp's light and shadow but never glare, so they stay readable from any angle. */
function cardFaceMat(c,tex){return new THREE.MeshStandardMaterial({map:tex,roughness:.8,metalness:0,envMapIntensity:.6});}
const cardEdgeMat=()=>new THREE.MeshStandardMaterial({color:0xe9e1cc,roughness:.85,metalness:0,envMapIntensity:.5});
/* A rounded card with thickness for the hand and the inspected card: material 0 the face, 1 the edge, 2 the back. */
function roundedCardGeo(w,h,rad,d){
  const sh=new THREE.Shape(),x=-w/2,y=-h/2;
  sh.moveTo(x+rad,y);sh.lineTo(x+w-rad,y);sh.quadraticCurveTo(x+w,y,x+w,y+rad);sh.lineTo(x+w,y+h-rad);sh.quadraticCurveTo(x+w,y+h,x+w-rad,y+h);sh.lineTo(x+rad,y+h);sh.quadraticCurveTo(x,y+h,x,y+h-rad);sh.lineTo(x,y+rad);sh.quadraticCurveTo(x,y,x+rad,y);
  const g=new THREE.ExtrudeGeometry(sh,{depth:d,bevelEnabled:false,curveSegments:5});g.translate(0,0,-d/2);
  const p=g.attributes.position,uv=g.attributes.uv,lid=g.groups[0],side=g.groups[1],end=lid.start+lid.count;let split=end;
  const firstFront=p.getZ(lid.start)>0;
  for(let i=lid.start;i<end;i++){const front=p.getZ(i)>0;if(front!==firstFront&&split===end)split=i-(i%3);
    uv.setXY(i,front?(p.getX(i)+w/2)/w:1-(p.getX(i)+w/2)/w,(p.getY(i)+h/2)/h);}
  g.clearGroups();g.addGroup(lid.start,split-lid.start,firstFront?0:2);g.addGroup(split,end-split,firstFront?2:0);g.addGroup(side.start,side.count,1);
  uv.needsUpdate=true;return g;
}
/* A paper tag: cream with a brown ink border, for anything that sits on the map and carries numbers. k scales it for bigger canvases. */
function paperTag(x,W,H,k){k=k||1;x.clearRect(0,0,W,H);x.fillStyle="#efe3c4";rr(x,2*k,2*k,W-4*k,H-4*k,8*k);x.fill();x.strokeStyle="#5a4526";x.lineWidth=3*k;rr(x,3*k,3*k,W-6*k,H-6*k,8*k);x.stroke();}
const PAPER_INK="#2b1c0a";
/* A flat painted plane lying on the table: rings, strips, wheels. */
/* A flat paper piece lying on the map: lit by the room and the lamp, and taking shadows, never glowing. */
function canvasPlane(w,h,cw,ch){const c=document.createElement("canvas");c.width=cw;c.height=ch;const tex=new THREE.CanvasTexture(c);tex.encoding=THREE.sRGBEncoding;tex.anisotropy=8;
  const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshStandardMaterial({map:tex,transparent:true,depthWrite:false,roughness:.92,metalness:0,envMapIntensity:.75}));
  m.rotation.x=-Math.PI/2;m.receiveShadow=true;return {mesh:m,ctx:c.getContext("2d"),tex};}
function arcStroke(x,cx,cy,r,a0,a1,col,w){x.beginPath();x.arc(cx,cy,r,a0,a1);x.strokeStyle=col;x.lineWidth=w;x.stroke();}

/* ----- the measures, in plain words. Colour only ever means mana colour: every measure is brass, anything empty is grey. ----- */
const BRASS="#d9b061",BRASS_HI="#f3d27a",EMPTY="#34405a";
const pct=v=>Math.round(v*100)+"%";
const dollars=v=>"$"+v.toFixed(2);
/* "$0.45" under a dollar, "$2" above. */
const price=v=>v<1?"$"+v.toFixed(2):"$"+Math.round(v);
/* Links: other cards on the table that care about the same thing, plus one for the Commander when the card works with it. */
const linksOf=c=>active(c.i)?(linky(c)?related(c).length:0)+(linksCommander(c)?1:0):0;
const priceOf=c=>c.usd!=null?c.usd:c.stock&&c.stock.price!=null?Number(c.stock.price):0;
const speedOf=c=>/instant/i.test(c.line||c.type)||/\bflash\b/i.test(c.text||"")?"Instant":/sorcery/i.test(c.line||c.type)?"Sorcery":"Permanent";
/* Under three cards an average says little, so the area shows "–". */
const MIN_FOR_SHARE=3;
function rankStats(r){
  const L=lit().filter(c=>c.r===r),n=L.length,g=R[r];
  // Popular averages only the cards EDHREC lists for this commander; a card it does not list has no data, not 0%.
  const known=L.filter(c=>c.incl>0),popular=n<MIN_FOR_SHARE?null:known.length?known.reduce((a,c)=>a+Math.min(1,c.incl),0)/known.length:"none";
  const linked=L.filter(c=>linksOf(c)>0).length;
  // The weakest is the card this commander's decks play least and that works with the fewest cards here, the same measure swaps use.
  const weakest=n>=2?L.slice().sort((a,b)=>autoScore(a)-autoScore(b))[0]:null;
  let note=rankNote(r);
  if(!note&&n){
    if(g.key==="removal"||g.key==="counter")note=L.filter(c=>speedOf(c)==="Instant").length+" of "+n+" work at instant speed.";
    else if(g.key==="ramp")note=L.filter(c=>c.mv<=2).length+" of "+n+" cost two or less.";
    else if(g.key==="protection")note=L.filter(c=>speedOf(c)==="Instant").length+" of "+n+" can answer a wipe at instant speed.";
    else if(g.key==="draw")note=L.filter(c=>speedOf(c)==="Permanent").length+" of "+n+" keep drawing turn after turn.";
  }else if(note)note=cap1(note)+".";
  return {L,n,popular,known:known.length,linked,weakest,note,avg:n?L.reduce((a,c)=>a+c.mv,0)/n:0,cost:L.reduce((a,c)=>a+priceOf(c),0)};
}
const popularText=s=>s.popular==null?"Popular: –":s.popular==="none"?"Popular: no data":"Popular: "+pct(s.popular);
const playRate=c=>c.incl>0?"in "+Math.round(c.incl*100)+"% of decks":"play rate: no data";
const synergyText=s=>s.n<MIN_FOR_SHARE?"Synergy: –":"Synergy: "+s.linked+" of "+s.n+" cards link to others";

/* ----- lenses: recolour every card's frame by one measure, grey for low and brass for high ----- */
const mixHex=(a,b,t)=>"#"+new THREE.Color(a).lerp(new THREE.Color(b),Math.max(0,Math.min(1,t))).getHexString();
const LO="#6f6657",HI="#e6c25a";
const LENS={
  syn:{name:"Synergy",lo:"no links",hi:"8 links or more",val:c=>linksOf(c)/8,text:c=>plural(linksOf(c),"link")},
  pop:{name:"Popular",lo:"rarely played",hi:"in most decks",val:c=>c.incl||0,text:playRate},
  price:{name:"Price",lo:"cheap",hi:"$30 or more",val:c=>priceOf(c)/30,text:c=>priceOf(c)?price(priceOf(c)):"no price"},
  mv:{name:"Mana value",lo:"0",hi:"8",val:c=>c.mv/8,text:c=>"mana value "+c.mv},
  speed:{name:"Speed",lo:"stays in play",hi:"instant",val:c=>({Instant:1,Sorcery:.5,Permanent:0})[speedOf(c)],text:c=>speedOf(c)==="Permanent"?"stays in play":speedOf(c).toLowerCase()+" speed"},
  stock:{name:"In stock",lo:"to order",hi:"in the case",val:c=>c.stock?1:0,text:c=>c.stock?"in stock":"to order"},
  combo:{name:"Combos",lo:"not in a combo",hi:"combo piece",val:c=>isComboPiece(c)?1:0,text:c=>isComboPiece(c)?"combo piece":"no combo"}
};
let lens="";
/* One line under each card: "8 links · in 87% of decks · $2 · in stock". A lens adds its own value if the line does not already say it. */
function cardLine(c){
  const bits=[plural(linksOf(c),"link"),playRate(c)];
  if(isComboPiece(c))bits.unshift("Combo");
  if(priceOf(c))bits.push(price(priceOf(c)));
  if(c.stock)bits.push("in stock");
  if(lens==="mv"||lens==="speed")bits.push(LENS[lens].text(c));
  return bits.join(" · ");
}
/* The card's line is a paper tag on the map, in ink. With a lens on, a swatch of the lens colour leads it. */
function drawStrip(P){
  const c=P.c,x=P.strip.ctx,W=528,H=108,L=LENS[lens],text=cardLine(c);paperTag(x,W,H,2);x.textBaseline="middle";x.fillStyle=PAPER_INK;
  P.lensColor=L?mixHex(LO,HI,L.val(c)):null;
  let left=W/2,room=W-36;
  if(L){x.fillStyle=P.lensColor;rr(x,18,18,72,72,10);x.fill();x.strokeStyle=PAPER_INK;x.lineWidth=4;rr(x,18,18,72,72,10);x.stroke();x.fillStyle=PAPER_INK;room=W-130;left=104+room/2;}
  let fs=46;x.font="700 "+fs+"px 'Alegreya Sans', sans-serif";while(x.measureText(text).width>room&&fs>22){fs-=2;x.font="700 "+fs+"px 'Alegreya Sans', sans-serif";}
  x.textAlign="center";x.fillText(text,left,H/2+3);
  P.strip.tex.needsUpdate=true;
}

/* ----- the stations: an inlaid brass disc whose one ring counts the area's slots, a paper tag with its numbers in front,
   and one static model on a brass base in the middle. The area's name is inked on the map beside its cards. ----- */
const stations=[];
const MODEL_HEIGHT={fin:.7};
const MODEL_TURN={draw:-.7,key:.6,kill:.15,bell:-.25,make:.3,hush:-.15};
const TAG_Z=.66;
let brassM=null;
/* Lay a long object flat on its side: longest axis along x, thinnest axis up, lowest point on the surface at `at`. */
function placeFlat(obj,len,at,turn){
  const box=()=>{obj.updateMatrixWorld(true);return new THREE.Box3().setFromObject(obj);};
  let s=box().getSize(new THREE.Vector3());obj.scale.multiplyScalar(len/(Math.max(s.x,s.y,s.z)||1));
  s=box().getSize(new THREE.Vector3());
  // Turn the longest axis onto x, then whichever of y and z is thinner to point up.
  const q=new THREE.Quaternion();
  if(s.y>=s.x&&s.y>=s.z)q.setFromAxisAngle(new THREE.Vector3(0,0,1),Math.PI/2);else if(s.z>=s.x&&s.z>=s.y)q.setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/2);
  obj.quaternion.premultiply(q);s=box().getSize(new THREE.Vector3());
  if(s.y>s.z)obj.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2));
  obj.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),turn||0));
  obj.position.set(0,0,0);const b=box(),c=b.getCenter(new THREE.Vector3());
  obj.position.set(at.x-c.x,at.y-b.min.y,at.z-c.z);
}
function fitModel(obj,h){const box=new THREE.Box3().setFromObject(obj),sz=box.getSize(new THREE.Vector3());obj.scale.multiplyScalar(h/(sz.y||1));
  const b2=new THREE.Box3().setFromObject(obj);obj.position.y-=b2.min.y;return obj;}
/* Shadows both ways, and a softer share of the room's reflections, for anything set on the table. */
function shade(obj){obj.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;[].concat(o.material).forEach(m=>{if(m&&"envMapIntensity" in m)m.envMapIntensity=.55;});}});return obj;}
function buildStations(){
  R.forEach((g,r)=>{
    const holder=new THREE.Group(),src=tpl[g.kind],dc=document.createElement("canvas");dc.width=dc.height=256;
    const dtex=new THREE.CanvasTexture(dc);dtex.encoding=THREE.sRGBEncoding;dtex.anisotropy=maxAniso;
    const disc=new THREE.Mesh(new THREE.CylinderGeometry(.5,.53,.05,56),[brassM,new THREE.MeshStandardMaterial({map:dtex,metalness:.3,roughness:.5,envMapIntensity:.4}),brassM]);
    disc.position.y=.027;disc.castShadow=disc.receiveShadow=true;holder.add(disc);
    const tag=canvasPlane(1.1,.4,392,143);tag.mesh.position.set(0,.012,TAG_Z);holder.add(tag.mesh);
    const base=new THREE.Mesh(new THREE.CylinderGeometry(.2,.22,.04,32),brassM);base.position.y=.072;base.castShadow=true;holder.add(base);
    // Our own model when the area has one; otherwise a scanned chess piece. The turned pawn is a last resort for a missing asset.
    const piece=!src&&chessPiece(g.kind);
    const m=shade(fitModel(src?src.clone(true):piece||pawn(g.kind),src?(MODEL_HEIGHT[g.kind]||.52):piece?(g.kind==="fin"?.86:.7):(MODEL_HEIGHT[g.kind]||.52)*.9));
    m.rotation.y=src?MODEL_TURN[g.kind]||0:0;m.position.y+=.09;holder.add(m);
    const pick=new THREE.Mesh(new THREE.CylinderGeometry(.5,.5,.6,16),new THREE.MeshBasicMaterial({visible:false}));pick.position.y=.3;pick.userData.rank=r;holder.add(pick);
    scene.add(holder);stations[r]={r,holder,pick,model:m,dctx:dc.getContext("2d"),dtex,tag,neon:buildNeon(holder,g)};
  });
  placeStations();
}
/* Scanned chess pieces, by area kind, for the areas without a model of their own. */
const PIECE={fin:["King_W"],sexton:["Knight_W1"],pay:["Queen_W"],mult:["Knight_W1"],make:["Pawn_Body_W1","Pawn_Top_W1"],draw:["Bishop_W1"],guard:["Castle_W1"],kill:["Bishop_B1"],well:["Castle_W1"],
  bell:["Bishop_B1"],hush:["Bishop_W1"],key:["Knight_W1"]};
function chessPiece(kind){
  const set=TEXI.chess;if(!set)return null;const G=new THREE.Group();
  (PIECE[kind]||["Pawn_Body_W1","Pawn_Top_W1"]).forEach(n=>{const o=set.getObjectByName(n);if(o){const c=o.clone(true);c.position.set(0,0,0);G.add(c);}});
  return G.children.length?G:null;
}
/* Holographic light above the brass ring: one floating neon arc per slot in the area's colour, with a scan-lined curtain of
   light rising from each lit slot. Lit arcs float high and bob; empty ones are dim and low. The colours stay above 1 so bloom makes the glow. */
let _veil=null;
function veilTex(){if(_veil)return _veil;_veil=canvasTex(64,128,(x,W,H)=>{const g=x.createLinearGradient(0,H,0,0);g.addColorStop(0,"rgba(255,255,255,.9)");g.addColorStop(.35,"rgba(255,255,255,.28)");g.addColorStop(1,"rgba(255,255,255,0)");x.fillStyle=g;x.fillRect(0,0,W,H);
  for(let y=0;y<H;y+=4){x.fillStyle="rgba(0,0,0,.28)";x.fillRect(0,y,W,1);}});return _veil;}
function buildNeon(holder,g){
  const NG=new THREE.Group(),n=Math.max(1,g.t),seg=Math.PI*2/n,gap=Math.min(.16,seg*.18);
  const col=(()=>{const c=new THREE.Color(g.c||"#d9b061"),h={};c.getHSL(h);return c.setHSL(h.h,1,.5);})(),hot=col.clone().multiplyScalar(1.5).addScalar(.12);
  const arcs=[];
  for(let k=0;k<n;k++){const sg=new THREE.Group();sg.rotation.y=Math.PI/2-k*seg-seg;
    const tube=new THREE.Mesh(new THREE.TorusGeometry(.445,.011,8,Math.max(6,Math.round(48/n)),seg-gap),new THREE.MeshBasicMaterial({color:hot,transparent:true,opacity:1,depthWrite:false}));
    tube.rotation.set(-Math.PI/2,0,gap/2-Math.PI/2);tube.position.y=.2;
    const veil=new THREE.Mesh(new THREE.CylinderGeometry(.445,.445,.26,Math.max(6,Math.round(48/n)),1,true,gap/2,seg-gap),
      new THREE.MeshBasicMaterial({map:veilTex(),color:col.clone().multiplyScalar(1.1),transparent:true,opacity:.55,side:THREE.DoubleSide,depthWrite:false,blending:THREE.AdditiveBlending}));
    veil.position.y=.2;sg.add(veil,tube);NG.add(sg);arcs.push({tube,veil,on:false});}
  holder.add(NG);
  return {group:NG,arcs,hot,dim:col.clone().multiplyScalar(.5),slots:n};
}
/* The neon follows the plan: one arc per slot the area wants, rebuilt when that number changes. */
function syncNeon(st){const g=R[st.r];if(st.neon&&st.neon.slots===Math.max(1,g.t))return;
  if(st.neon){st.holder.remove(st.neon.group);st.neon.group.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});}
  st.neon=buildNeon(st.holder,g);}
/* A station's paper tag, as a rectangle on screen. */
function stationTagRect(st){
  const p=st.holder.position,s=st.holder.scale.x,W=stage.clientWidth,H=stage.clientHeight;let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  [[-.55,TAG_Z-.2],[.55,TAG_Z-.2],[-.55,TAG_Z+.2],[.55,TAG_Z+.2]].forEach(([dx,dz])=>{_v.set(p.x+dx*s,0,p.z+dz*s).project(camera);const x=(_v.x+1)/2*W,y=(1-_v.y)/2*H;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);});
  return [x0,y0,x1-x0,y1-y0];
}
function placeStations(){
  stations.forEach(st=>{const s=R[st.r].on?Math.max(.001,rv[st.r]):.001;
    st.holder.position.copy(ringPos(st.r));st.holder.scale.setScalar(s);st.holder.visible=R[st.r].on&&rv[st.r]>0;});
}
/* The disc's ring: one segment per slot the plan wants, lit brass when filled, dark when empty.
   The tag in front says it in words: "n / t slots", then Popular and Synergy. */
function drawStation(st,s){
  const r=st.r,g=R[r],T=-Math.PI/2,F=Math.PI*2;
  let x=st.dctx;x.fillStyle="#1a130c";x.fillRect(0,0,256,256);
  arcStroke(x,128,128,118,0,F,r===focus?"#e8c46a":"#8a6a2c",8);
  const segs=Math.max(1,g.t),seg=F/segs,gap=Math.min(.06,seg*.25);
  for(let k=0;k<segs;k++)arcStroke(x,128,128,92,T+k*seg+gap/2,T+(k+1)*seg-gap/2,k<s.n?"#e8c46a":"#3a2c18",30);
  arcStroke(x,128,128,62,0,F,"#8a6a2c",4);st.dtex.needsUpdate=true;
  syncNeon(st);st.neon.arcs.forEach((a,k)=>{const on=k<s.n;a.on=on;a.veil.visible=on;a.tube.material.color.copy(on?st.neon.hot:st.neon.dim);a.tube.material.opacity=on?1:.45;a.tube.position.y=on?.2:.1;});
  x=st.tag.ctx;const W=392,H=143;paperTag(x,W,H);x.textAlign="center";x.textBaseline="middle";x.fillStyle=PAPER_INK;
  x.font="italic 52px 'IM Fell English', Georgia, serif";x.fillText(s.n+" / "+g.t+" slots",W/2,38);
  const line=(t,y)=>{let f=27;x.font="700 "+f+"px 'Alegreya Sans', sans-serif";while(x.measureText(t).width>W-24&&f>16){f--;x.font="700 "+f+"px 'Alegreya Sans', sans-serif";}x.fillText(t,W/2,y);};
  line(popularText(s),84);line(s.n<MIN_FOR_SHARE?"Synergy: –":"Synergy: "+s.linked+" of "+s.n+" cards link",116);
  st.tag.tex.needsUpdate=true;
}

/* ----- the Commander's paper tag in front of the Plinth: the name, then the bracket it measures; and the camp's colour wheel ----- */
let bracketTag=null,campWheel=null;
function drawBracketTag(){
  const x=bracketTag.ctx,W=560,H=130,M=measured();paperTag(x,W,H);x.textAlign="center";x.textBaseline="middle";x.fillStyle=PAPER_INK;
  let f=44;x.font="italic "+f+"px 'IM Fell English', Georgia, serif";while(x.measureText(CMD.name).width>W-30&&f>26){f-=2;x.font="italic "+f+"px 'IM Fell English', Georgia, serif";}
  x.fillText(CMD.name,W/2,42);
  x.font="700 24px 'Alegreya Sans', sans-serif";
  x.fillText("Bracket: Aim "+target+" · Measured "+(M?(M.n==null?M.label:M.n+" ("+M.label+")"):"–"),W/2,93);
  bracketTag.tex.needsUpdate=true;
}
const WUBRG="WUBRG",COLOUR_NAME={W:"white",U:"blue",B:"black",R:"red",G:"green"};
/* Mana the camp makes, by colour: a basic counts once for its colour, a nonbasic splits its one land across what it makes. */
function landColours(){
  const out={W:0,U:0,B:0,R:0,G:0},prod=new Map((POOL.lands||[]).map(l=>[l.name,l.produces||""]));
  campStacks().forEach(s=>{const b=BASICS.indexOf(s.name),cols=b>=0&&IDENTITY?IDENTITY[b]:[...(prod.get(s.name)||"")].filter(c=>WUBRG.includes(c)&&IDENTITY.includes(c)).join("");
    if(cols)[...cols].forEach(c=>{out[c]+=s.count/cols.length;});});
  return out;
}
/* Coloured symbols in the mana costs of the cards in play; a hybrid symbol counts half to each colour. */
function spellColours(){
  const out={W:0,U:0,B:0,R:0,G:0};
  lit().forEach(c=>{(String(c.cost||"").match(/\{[^}]+\}/g)||[]).forEach(sym=>{const cols=[...sym].filter(ch=>WUBRG.includes(ch));cols.forEach(ch=>{out[ch]+=1/cols.length;});});});
  return out;
}
/* Here the colours are mana colours: outer ring what the lands make, inner ring what the spells need. */
function drawCampWheel(){
  const x=campWheel.ctx,cx=180,cy=150,T=-Math.PI/2,F=Math.PI*2,cols=[...IDENTITY];
  x.clearRect(0,0,360,360);
  x.fillStyle="#1a130c";x.beginPath();x.arc(cx,cy,140,0,F);x.fill();arcStroke(x,cx,cy,137,0,F,"#8a6a2c",6);
  const make=landColours(),need=spellColours(),sum=o=>cols.reduce((a,c)=>a+o[c],0),mT=sum(make),nT=sum(need);
  const ring=(o,tot,r,w)=>{let a=T;cols.forEach(c=>{const f=tot?o[c]/tot:1/cols.length;if(f>0)arcStroke(x,cx,cy,r,a,a+F*f,COLHEX[c],w);a+=F*f;});};
  if(cols.length){ring(make,mT,118,26);ring(need,nT,80,20);}else{arcStroke(x,cx,cy,118,0,F,"#9aa7b5",26);arcStroke(x,cx,cy,80,0,F,"#9aa7b5",20);}
  x.strokeStyle="#1a130c";x.lineWidth=4;x.beginPath();x.arc(cx,cy,100,0,F);x.stroke();
  x.textAlign="center";x.textBaseline="middle";x.fillStyle="#efe4c8";x.font="italic 30px 'IM Fell English', Georgia, serif";x.fillText(String(LANDS),cx,cy-8);
  x.font="19px 'Alegreya Sans', sans-serif";x.fillText("lands",cx,cy+16);
  // The colour the lands most under-serve, if any, is named in words.
  let worst=null,gap=0;if(cols.length>1&&nT>0&&mT>0)cols.forEach(c=>{const d=need[c]/nT-make[c]/mT;if(d>gap){gap=d;worst=c;}});
  const off=gap>.08;
  x.fillStyle="#efe3c4";rr(x,6,298,348,58,8);x.fill();x.strokeStyle="#5a4526";x.lineWidth=3;rr(x,7,299,346,56,8);x.stroke();
  x.fillStyle=PAPER_INK;x.font=(off?"700 ":"")+"20px 'Alegreya Sans', sans-serif";
  if(cols.length<2){x.fillText("Outer: what the lands make",cx,314);x.fillText("Inner: what the spells need",cx,340);}
  else if(!nT){x.fillText("Outer: lands, by colour",cx,314);x.fillText("Inner: spells, once some are mustered",cx,340);}
  else if(off){x.fillText("Short of "+COLOUR_NAME[worst]+": lands make "+pct(make[worst]/mT),cx,314);x.fillText("spells need "+pct(need[worst]/nT),cx,340);}
  else{x.fillText("Outer: lands make · inner: spells need",cx,314);x.fillText("The colours agree",cx,340);}
  campWheel.tex.needsUpdate=true;
}
/* Every line, ring, label and wheel, and the lens legend, from the same numbers. */
function refreshData(){
  if(!ready3d)return;
  const st=R.map((g,r)=>rankStats(r));
  pieces.forEach(P=>drawStrip(P));
  stations.forEach(s=>drawStation(s,st[s.r]));
  if(bracketTag)drawBracketTag();if(campWheel)drawCampWheel();
  if(typeof syncComboMarks==="function")syncComboMarks();
  const show=phase==="plan"||phase==="build";if(bracketTag)bracketTag.mesh.visible=show;if(campWheel)campWheel.mesh.visible=show;
  const lg=$("lensLegend");if(lg){const L=LENS[lens];lg.hidden=!L;
    if(L){lg.textContent="";const gr=el("span","grad");gr.style.background="linear-gradient(90deg,"+LO+","+HI+")";lg.append(el("b","",L.name+" lens"),document.createTextNode(L.lo),gr,document.createTextNode(L.hi+" · the value is printed under each card up close"));}}
}

function spawnPiece(c,instant){
  const g=new THREE.Group();
  const frame=new THREE.Mesh(new THREE.PlaneGeometry(TC.w+.07,TC.d+.07),new THREE.MeshBasicMaterial({color:RING[c.col],transparent:true,opacity:.55,depthWrite:false,toneMapped:false}));
  frame.rotation.x=-Math.PI/2;frame.position.y=.003;g.add(frame);
  const card=new THREE.Mesh(tableCardGeo(),[cardFaceMat(c,tableFace(c,false)),cardEdgeMat()]);card.receiveShadow=true;card.castShadow=quality!=="low";card.userData.card=c;g.add(card);
  const strip=canvasPlane(TC.w,TC.w*.205,528,108);strip.mesh.position.set(0,.008,TC.d/2+.08);g.add(strip.mesh);
  const P={c,g,card,frame,strip,lift:0,target:new THREE.Vector3(),drop:instant?0:1,fall:0,gone:false,faceKey:c.i+"|S"};
  pieces.set(c.i,P);scene.add(g);layout();g.position.copy(P.target);drawStrip(P);
  if(view==="rank"&&c.r===viewRank)setCardFace(P,true);
  if(!instant){tween(460,k=>{P.drop=1-bounce(k);});setTimeout(()=>clack(170+c.mv*8),190);
    // A ring of lamplight spreads from the slot as the card lands; bright enough to bloom.
    const d=new THREE.Mesh(new THREE.RingGeometry(.3,.35,40),new THREE.MeshBasicMaterial({color:new THREE.Color(2.2,1.6,.7),transparent:true,side:THREE.DoubleSide,depthWrite:false}));d.rotation.x=-Math.PI/2;d.position.copy(P.target).setY(.03);scene.add(d);
    tween(650,k=>{d.scale.setScalar(1+ease(k)*2.2);d.material.opacity=(1-k)*.9;},()=>{scene.remove(d);d.geometry.dispose();d.material.dispose();},220);}
  return P;
}
/* The card lifts off and spins away. */
function removePiece(i){
  const P=pieces.get(i);if(!P)return;pieces.delete(i);P.gone=true;clack(90);
  const done=()=>{scene.remove(P.g);P.card.material.forEach(m=>m.dispose());P.strip.tex.dispose();};
  if(still){done();layout();return;}
  tween(320,k=>{P.g.position.y=k*1.1;P.g.scale.setScalar(Math.max(.001,1-ease(k)));P.g.rotation.y=k*2;},done);
  layout();
}
/* Each area takes the room its plan needs (or more, if the player went over); its cards fill the slots from the ring outward. */
/* A card that lands in a full area (from a question to the Professor, or a plan that shrank under it) takes a slot from the
   area with the most empty ones, so the deck keeps its size. When no area has room the deck is full: the slot counts stay
   where the plan put them and the Professor offers cuts instead (overAreas). */
let overAreas=[],overKey="";
function fitSlots(){
  let moved=false;overAreas=[];
  R.forEach((g,r)=>{let need=count(r)-g.t;
    while(need>0){const k=R.map((h,i)=>i).filter(i=>i!==r&&R[i].t>count(i)&&R[i].t>1).sort((a,b)=>(R[b].t-count(b))-(R[a].t-count(a)))[0];if(k==null)break;R[k].t--;g.t++;need--;moved=true;}
    if(need>0)overAreas.push(r);});
  if(moved)TOTAL=R.reduce((a,g)=>a+g.t,0);
}
/* The cards he would cut from an over-full area: its weakest, by the same measure he uses everywhere. */
const cutOffers=r=>lit().filter(c=>c.r===r).sort((a,b)=>autoScore(a)-autoScore(b)).slice(0,3);
function layout(){
  fitSlots();
  layoutRanks(i=>Math.max(R[i].t,standing(i)));
  R.forEach((g,r)=>{const ids=order.filter(i=>C[i].r===r&&pieces.has(i));ids.forEach((i,k)=>pieces.get(i).target.copy(slotPos(r,k)));});
  if(stations.length)placeStations();
  ribKey="";mapDirty=true;
}
function arcPoint(p0,p1,t,out){const d=p0.distanceTo(p1),h=.3+d*.2;out.set(p0.x+(p1.x-p0.x)*t,.14+4*h*t*(1-t),p0.z+(p1.z-p0.z)*t);return out;}
const ARC_N=32;
/* ----- ink on the parchment: every link is drawn in the same dark ink as the area names, over a cream halo so it still
   shows where it crosses a dark card. The width is set in screen pixels, so it never thins out with zoom, and the lines
   live in the overlay pass, drawn after the table, so no card, model or label covers them. Brass stays on the panels. ----- */
const INK=0x2b2114,INK_LINEAR=new THREE.Color(INK).convertSRGBToLinear(),HALO=0xf3ead2,INK_PX=3.5,INK_HOVER_PX=6,HALO_PX=2,DASH_PX=18,GAP_PX=11,CRAWL=.035;
const LINK_VS="attribute vec3 nextPos;attribute float side;attribute float along;uniform vec2 res;uniform float width;varying float vA;"+
  "void main(){vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.0);vec4 b=projectionMatrix*modelViewMatrix*vec4(nextPos,1.0);"+
  "vec2 sa=a.xy/a.w*res*0.5,sb=b.xy/b.w*res*0.5,d=sb-sa;d=length(d)>1e-4?normalize(d):vec2(1.0,0.0);"+
  "a.xy+=vec2(-d.y,d.x)*side*width*0.5/(res*0.5)*a.w;vA=along;gl_Position=a;}";
const LINK_FS="uniform vec3 color;uniform float shift,dash,gap,solid;varying float vA;"+
  "void main(){if(solid<0.5&&mod(vA-shift,dash+gap)>dash)discard;gl_FragColor=vec4(color,1.0);\n#include <encodings_fragment>\n}";
function linkMat(color,solid){
  return new THREE.ShaderMaterial({uniforms:{color:{value:new THREE.Color(color).convertSRGBToLinear()},res:{value:new THREE.Vector2(1,1)},width:{value:INK_PX},
    shift:{value:0},dash:{value:DASH_PX},gap:{value:GAP_PX},solid:{value:solid?1:0}},vertexShader:LINK_VS,fragmentShader:LINK_FS,depthTest:false,depthWrite:false,side:THREE.DoubleSide});
}
/* A sprite's size in the overlay is given in screen pixels. */
const pxScale=px=>px*2*Math.tan(17*DEG)/Math.max(1,stage.clientHeight);
let dotTex=null;
function inkDot(){
  if(!dotTex)dotTex=canvasTex(64,64,x=>{x.fillStyle="#f3ead2";x.beginPath();x.arc(32,32,30,0,7);x.fill();x.fillStyle="#2b2114";x.beginPath();x.arc(32,32,21,0,7);x.fill();},false);
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:dotTex,transparent:false,depthTest:false,depthWrite:false,alphaTest:.5,sizeAttenuation:false}));s.renderOrder=-9;s.frustumCulled=false;uiScene.add(s);return s;
}
/* One drawn path: a halo and an ink stroke sharing one strip of points, optionally with an ink dot at each end. */
function inkPath(n,solid,dots,color){
  const V=(n+1)*2,geo=new THREE.BufferGeometry(),side=new Float32Array(V),idx=[];
  for(let k=0;k<V;k++)side[k]=k%2?-1:1;for(let k=0;k<n;k++){const o=k*2;idx.push(o,o+1,o+2,o+1,o+3,o+2);}
  geo.setAttribute("position",new THREE.BufferAttribute(new Float32Array(V*3),3));geo.setAttribute("nextPos",new THREE.BufferAttribute(new Float32Array(V*3),3));
  geo.setAttribute("side",new THREE.BufferAttribute(side,1));geo.setAttribute("along",new THREE.BufferAttribute(new Float32Array(V),1));geo.setIndex(idx);
  const halo=new THREE.Mesh(geo,linkMat(HALO,solid)),ink=new THREE.Mesh(geo,linkMat(color||INK,solid));
  halo.renderOrder=-11;ink.renderOrder=-10;halo.frustumCulled=ink.frustumCulled=false;uiScene.add(halo,ink);
  return {n,geo,halo,ink,pts:Array.from({length:n+1},()=>new THREE.Vector3()),dots:dots?[inkDot(),inkDot()]:[]};
}
function dropInk(L){uiScene.remove(L.halo,L.ink);L.geo.dispose();L.halo.material.dispose();L.ink.material.dispose();L.dots.forEach(d=>{uiScene.remove(d);d.material.dispose();});}
/* After L.pts are set: lay the strip along them, measure it in screen pixels for the dashes, size the strokes. */
function strokeInk(L,widthPx,now){
  const W=stage.clientWidth,H=stage.clientHeight,P=L.geo.attributes.position,N=L.geo.attributes.nextPos,A=L.geo.attributes.along;
  let run=0,px=0,py=0;
  for(let k=0;k<=L.n;k++){const p=L.pts[k],q=k<L.n?L.pts[k+1]:_a.copy(p).multiplyScalar(2).sub(L.pts[k-1]);
    _v.copy(p).project(camera);const sx=_v.x*W/2,sy=_v.y*H/2;if(k)run+=Math.hypot(sx-px,sy-py);px=sx;py=sy;
    for(let s=0;s<2;s++){const o=k*2+s;P.setXYZ(o,p.x,p.y,p.z);N.setXYZ(o,q.x,q.y,q.z);A.setX(o,run);}}
  P.needsUpdate=N.needsUpdate=A.needsUpdate=true;
  [[L.halo,widthPx+2*HALO_PX],[L.ink,widthPx]].forEach(([m,w])=>{const u=m.material.uniforms;u.res.value.set(W,H);u.width.value=w;u.shift.value=still?0:now*CRAWL;});
  if(L.dots.length){const s=pxScale(widthPx+7);L.dots[0].position.copy(L.pts[0]);L.dots[1].position.copy(L.pts[L.n]);L.dots.forEach(d=>d.scale.set(s,s,1));}
}
/* Dashed for a shared interest, solid for a known combo; ia and ib are the cards at its ends (-1 for the Commander). */
function makeArc(a,b,why,solid,ia,ib){return {a,b,why,ia,ib,ink:inkPath(ARC_N,solid,true)};}
function setArcs(list,key){if(key===arcKey)return;arcKey=key;arcs.forEach(A=>dropInk(A.ink));arcs=list.map(l=>makeArc(...l));hoverArc=null;}
const arcStrength=(a,b)=>shared(a,b).length*2+(a.syn||0)+(b.syn||0);
/* Combos come from the bracket check's combo evidence, so every solid arc is a combo the rules recognise. */
function comboSets(){
  if(!lastBracket)return [];
  return (lastBracket.signals||[]).filter(s=>/combo|infinite/.test(s.id)&&s.count>0).map(s=>(s.evidence||[]).map(e=>e.name)).filter(set=>set.length>=2);
}
const pos=i=>i===-1?CMDP:pieces.get(i)?pieces.get(i).g.position:null;
function wantArcs(){
  const now=performance.now(); let subj=null,from=null;
  if(hoverHand&&hoverHand.card&&!hoverHand.card.land&&lineable(hoverHand.card)&&ghost.visible){subj=hoverHand.card;from=ghost.position;}
  else if(hoverPiece&&lineable(hoverPiece)){subj=hoverPiece;from=pos(subj.i);}
  else if(sel!=null&&lineable(C[sel])&&pieces.has(sel)&&!paused.has(sel)){subj=C[sel];from=pos(sel);}
  else if(lastAdded&&lineable(lastAdded)&&now-lastAddedT<4500&&pieces.has(lastAdded.i)&&!paused.has(lastAdded.i)){subj=lastAdded;from=pos(subj.i);}
  const mode=$("arcMode").value,stamp=deck.size+":"+pieces.size+":"+paused.size;
  if(mode==="off"){setArcs([],"off");return;}
  if(mode==="combo"){
    const list=[];comboSets().forEach(set=>{const on=set.map(byName).filter(c=>c&&pieces.has(c.i)&&!paused.has(c.i));
      for(let a=0;a+1<on.length;a++)list.push([pos(on[a].i),pos(on[a+1].i),"Known combo: "+set.join(" + ")+".",true,on[a].i,on[a+1].i]);});
    setArcs(list.slice(0,12),"combo"+stamp+(lastBracket?lastBracket.assignedBracket:""));return;}
  // With the bands on, from far away they carry the links; card-to-card arcs come back as the camera closes in.
  if((mode==="strong"||mode==="rank")&&isFar()&&showBands){setArcs([],"far");return;}
  if(mode==="strong"||mode==="rank"){
    const L=lit().filter(c=>pieces.has(c.i)&&linky(c)),all=[];
    for(let a=0;a<L.length;a++)for(let b=a+1;b<L.length;b++){const x=L[a],y=L[b];
      if(mode==="rank"&&x.r!==focus&&y.r!==focus)continue;if(pairs(x)(y))all.push([x,y,arcStrength(x,y)]);}
    all.sort((p,q)=>q[2]-p[2]);
    setArcs(all.slice(0,12).map(([x,y])=>[pos(x.i),pos(y.i),linkWhy(x,y),false,x.i,y.i]),mode+stamp+":"+focus);return;}
  if(!subj||!from){setArcs([],"none");return;}
  const list=C.filter(o=>pieces.has(o.i)&&!paused.has(o.i)&&o.i!==subj.i&&pairs(subj)(o)).sort((a,b)=>arcStrength(subj,b)-arcStrength(subj,a)).slice(0,12).map(o=>[from,pos(o.i),linkWhy(subj,o),false,subj.i,o.i]);
  if(subj.i!==-1&&linksCommander(subj))list.push([from,CMDP,linkWhy(subj,CMD),false,subj.i,-1]);
  setArcs(list,"s"+subj.i+":"+pieces.size+(from===ghost.position?"g":""));
}
/* ----- bands between areas: the same ink and halo as the card links, wider for more links, with the count printed on them.
   Off until the player asks for them with "Show links between areas". ----- */
let ribbons=[],ribKey="",showBands=true;
const FAR=10;
const isFar=()=>CAM.d>FAR;
/* A paper tag that faces the camera, for the count on a band. */
function tagSprite(text){
  const t=canvasTex(300,84,x=>{paperTag(x,300,84);x.fillStyle=PAPER_INK;x.textAlign="center";x.textBaseline="middle";x.font="700 38px 'Alegreya Sans', sans-serif";x.fillText(text,150,44);});
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false}));sp.scale.set(.95,.27,1);sp.renderOrder=7;return sp;
}
/* Where along a band its count can sit: off every area's cards and station tag, and apart from the other counts. */
function clearSpot(pts,taken){
  const onCards=p=>R.some((g,r)=>{if(!g.on)return false;const b=rankBox(r);return p.x>b.x0+.85&&p.x<b.x1+.3&&p.z>b.z0-.1&&p.z<g.z+.45;})
    ||R.some((g,r)=>g.on&&Math.abs(p.x-ringPos(r).x)<.75&&p.z>ringPos(r).z-.55&&p.z<ringPos(r).z+TAG_Z+.3);
  const crowded=p=>taken.some(q=>Math.abs(q.x-p.x)<.9&&Math.abs(q.z-p.z)<.35);
  for(const t of [.5,.42,.58,.34,.66,.26,.74,.18,.82]){const p=pts[Math.round(t*(pts.length-1))];if(!onCards(p)&&!crowded(p))return p;}
  return pts[Math.floor(pts.length/2)];
}
function buildRibbons(){
  const L=lit().filter(c=>pieces.has(c.i)&&linky(c)),key=L.map(c=>c.i).join(",")+"|"+R.map(g=>g.on?g.x0+":"+g.z:"-").join(",");
  if(key===ribKey)return;ribKey=key;
  ribbons.forEach(b=>{scene.remove(b.mesh,b.tag);b.mesh.geometry.dispose();b.mesh.material.dispose();b.tag.material.map.dispose();b.tag.material.dispose();});ribbons=[];
  const cnt={};
  for(let a=0;a<L.length;a++)for(let b=a+1;b<L.length;b++){const x=L[a],y=L[b];if(x.r===y.r||!pairs(x)(y))continue;
    const lo=Math.min(x.r,y.r),hi=Math.max(x.r,y.r),k=lo+"-"+hi;cnt[k]=(cnt[k]||0)+1;}
  // The five strongest pairs of areas; any more pile into a muddy fan from the whole-table view.
  Object.entries(cnt).sort((p,q)=>q[1]-p[1]).slice(0,5).forEach(([k,n])=>{
    const [a,b]=k.split("-").map(Number);if(!R[a].on||!R[b].on)return;
    // An ink ribbon laid on the map, wider for more links, with the count on a paper tag over its middle.
    const p0=ringPos(a),p1=ringPos(b),w=Math.min(.34,.05+n*.012);
    const mid=p0.clone().lerp(p1,.5),dir=p1.clone().sub(p0),perp=new THREE.Vector3(-dir.z,0,dir.x).normalize();mid.addScaledVector(perp,dir.length()*.16);
    const N=28,posA=[],idx=[],pts=[];
    for(let i=0;i<=N;i++){const t=i/N,q=p0.clone().multiplyScalar((1-t)*(1-t)).addScaledVector(mid,2*t*(1-t)).addScaledVector(p1,t*t);
      const tg=mid.clone().sub(p0).multiplyScalar(2*(1-t)).addScaledVector(p1.clone().sub(mid),2*t),pp=new THREE.Vector3(-tg.z,0,tg.x).normalize();
      posA.push(q.x+pp.x*w/2,.012,q.z+pp.z*w/2,q.x-pp.x*w/2,.012,q.z-pp.z*w/2);pts.push(q.setY(.012));
      if(i<N){const o=i*2;idx.push(o,o+1,o+2,o+1,o+3,o+2);}}
    const geo=new THREE.BufferGeometry();geo.setAttribute("position",new THREE.Float32BufferAttribute(posA,3));geo.setIndex(idx);
    const mesh=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:0x1a0f05,transparent:true,opacity:.5,side:THREE.DoubleSide,depthWrite:false}));mesh.visible=false;scene.add(mesh);
    const tag=tagSprite(plural(n,"link"));tag.position.copy(clearSpot(pts,ribbons.map(b=>b.tag.position))).setY(.3);tag.visible=false;scene.add(tag);
    ribbons.push({mesh,tag,pts,n,why:R[a].n+" and "+R[b].n+": "+plural(n,"link")+" between these two areas."});});
}

/* ----- hand of 3D cards ----- */
const DECKPOS={x:1.95,y:-1.05};
/* At the hand's depth the view is 2 × 3·tan(17°) tall; docked, a card shows its top third above the bottom edge.
   On narrower windows the hand shrinks so it stays between the ask box and the drawers. */
const HAND_HALF_H=3*Math.tan(17*Math.PI/180);
/* The hand sits centred in the free strip between the ask box (bottom left) and the dock (bottom right), as large as fits. */
let hlCache=null,hlAt=0;
function handLayout(){
  const now=performance.now();if(hlCache&&now-hlAt<250)return hlCache;hlAt=now;
  const W=window.innerWidth,aspect=camera?camera.aspect:1.6,halfW=HAND_HALF_H*aspect,ppw=W/(2*halfW),bare=document.body.classList.contains("bare");
  const a=$("ask"),d=document.querySelector(".dock"),ab=!bare&&a&&a.offsetWidth?a.getBoundingClientRect():null,db=!bare&&d&&d.offsetWidth?d.getBoundingClientRect():null;
  const lo=ab?ab.right+12:12,hi=db?db.left-12:W-12,room=Math.max(160,hi-lo);
  const s=Math.max(.42,Math.min(handScale(),room/(1.86*ppw)));
  return hlCache={x:((lo+hi)/2/W*2-1)*halfW,s};
}
const handScale=()=>Math.max(.6,Math.min(1,(camera?camera.aspect:1.6)/1.8));
const handDock=s=>-HAND_HALF_H-.756*s/6+.02;
let handTucked=false;
function clearHand(){hand.forEach(h=>{h.ready=false;const m=h.mesh,y0=m.position.y;tween(240,k=>{m.position.y=y0-k*1.0;},()=>handG.remove(m));});hand=[];hoverHand=null;}
function clearOpening(){opening.forEach(m=>{const y0=m.position.y;tween(240,k=>{m.position.y=y0+k*1.6;},()=>handG.remove(m));});opening=[];}
function dealHand(cards,labels){
  clearHand();
  const xs=cards.length===3?[-.62,0,.62]:cards.length===2?[-.36,.36]:[0];
  cards.forEach((c,k)=>{const m=cardMesh(c);m.add(labelMesh(labels[k],offerNote(c)));m.position.set(DECKPOS.x,DECKPOS.y,0);m.rotation.y=Math.PI;handG.add(m);
    const HL=handLayout(),s=HL.s,h={mesh:m,card:c,s,xs:xs[k],home:{x:HL.x+xs[k]*s,y:handDock(s),r:-xs[k]*.09},ready:false,lift:0,tuck:handTucked?1:0};hand.push(h);
    m.scale.setScalar(s);
    tween(430,t=>{const e=ease(t);m.position.x=DECKPOS.x+(h.home.x-DECKPOS.x)*e;m.position.y=DECKPOS.y+(h.home.y-DECKPOS.y)*e+Math.sin(t*Math.PI)*.25;m.rotation.y=Math.PI*(1-e);m.rotation.z=h.home.r*e;},()=>{h.ready=true;},k*110);});
}
function flyToTable(m,c,done){
  scene.attach(m);[...m.children].forEach(ch=>m.remove(ch));
  // The card lands flat in the slot where it will lie in its area.
  const slot=(swapOut!=null&&pieces.has(swapOut)?pieces.get(swapOut).g.position.clone():nextSlot(c.r));
  const p0=m.position.clone(),q0=m.quaternion.clone(),s0=m.scale.x,p1=slot.add(new THREE.Vector3(0,TC.t+.004,0)),s1=TC.w/.54;
  const mid=p0.clone().lerp(p1,.5);mid.y+=1.7;const q1=new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI/2,0,0)),a=new THREE.Vector3(),b=new THREE.Vector3();
  tween(640,k=>{const e=easeIO(k);a.lerpVectors(p0,mid,e);b.lerpVectors(mid,p1,e);m.position.lerpVectors(a,b,e);m.quaternion.slerpQuaternions(q0,q1,e);m.rotateY(e*Math.PI*2);m.scale.setScalar(s0+(s1-s0)*e);},()=>{scene.remove(m);done();});
}
function pickFromHand(h){
  if(flying||!h.ready||deck.has(h.card.i)||busy)return;
  snap();armSwap(h.card);
  if(still){add(h.card.i,false);return;}
  flying=true;hand=hand.filter(o=>o!==h);hoverHand=null;clearHand();clearOpening();
  flyToTable(h.mesh,h.card,()=>{flying=false;add(h.card.i,false);});
}
/* The inspected card has one fixed slot in the left column, off the middle of the table: under the Professor's panel when
   the column has room for it there, otherwise just right of the panel, level with its top. */
function inspectPos(){
  const halfH=3*Math.tan(17*Math.PI/180),halfW=halfH*(camera?camera.aspect:1.6),p=$("profPanel"),W=window.innerWidth,H=window.innerHeight;
  const open=p&&p.open&&!document.body.classList.contains("bare"),b=open?p.getBoundingClientRect():null;
  const topBar=parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--top"))||96;
  const ask=$("ask"),askTop=ask&&!document.body.classList.contains("bare")?ask.getBoundingClientRect().top:H-12;
  const toWorld=(px,py,hPx)=>({x:-halfW+px/W*2*halfW,y:halfH-py/H*2*halfH,s:hPx*2*halfH/(.756*H)});
  let left,top,hPx;
  const room=b?askTop-b.bottom-20:0;
  if(b&&room>=190){hPx=Math.min(room,330,(b.width-8)*88/63);left=b.left+b.width/2-hPx*63/88/2;top=b.bottom+10;}
  else{hPx=Math.min(300,H*.38);left=(b?b.right:0)+14;top=b?b.top:topBar;}
  const q=toWorld(left+hPx*63/88/2,top+hPx/2,hPx);return q;
}
function dockInspect(){if(insp){const q=inspectPos();insp.m.position.set(q.x,q.y,0);insp.m.scale.setScalar(q.s);}}
function autoFly(c,done){const m=cardMesh(c);m.position.set(DECKPOS.x-.4,DECKPOS.y+.35,0);m.rotation.y=Math.PI;handG.add(m);handG.updateMatrixWorld(true);flyToTable(m,c,done);}
function showInspect(c){
  const off=!!c&&paused.has(c.i);if(insp&&insp.c===c&&insp.off===off)return;if(insp){handG.remove(insp.m);insp=null;}
  if(!c)return;const m=cardMesh(c);if(off){m.material=m.material.slice();m.material[0]=new THREE.MeshBasicMaterial({map:faceTex(c),color:0x5f646c,toneMapped:false});}const q=inspectPos();m.position.set(q.x,q.y,0);m.scale.setScalar(q.s);m.rotation.y=Math.PI/2;handG.add(m);insp={c,m,off};tween(200,k=>{m.rotation.y=Math.PI/2*(1-ease(k));});
}

/* ----- game logic ----- */
function add(i,byProf,quiet){
  if(deck.has(i))return;
  const c=C[i],before=stats();let swapped=null;
  if(swapOut!=null&&deck.has(swapOut)&&swapOut!==i){swapped=C[swapOut];const k=order.indexOf(swapOut);deck.delete(swapOut);paused.delete(swapOut);if(sel===swapOut)sel=null;removePiece(swapOut);order.splice(k,1,i);}else order.push(i);
  swapOut=null;deck.add(i);
  spawnPiece(c,false);lastAdded=c;lastAddedT=performance.now();
  const rel=related(c),after=stats(),t=performance.now();
  if(!still)rel.forEach((o,k)=>sparks.push({a:i,b:o.i,t:t+420+k*70}));
  if(whatIf){const P=pieces.get(i);if(P)P.wi=true;}
  const filled=count(c.r)===R[c.r].t&&before.L.filter(o=>o.r===c.r).length<R[c.r].t;
  if(filled&&stations[c.r])stations[c.r].flareAt=performance.now()+300;
  if(quiet){seed=0;return;}
  followPick(c.r);
  let syn=null;
  if(linky(c)){const w=hookWord(c.hooks[0]);syn=rel.length?"It links to "+plural(rel.length,"piece")+" on the table through "+w+".":"It plays into "+CMDN+"'s plan. Pieces that care about "+w+" will link to it.";}
  const g=R[c.r],full=count(c.r)===g.t,lines=[(swapped?swapped.name+" steps out and "+c.name+" takes its place. ":byProf?"I mustered "+c.name+". ":c.name+": ")+rolePlain(c)+".",syn&&{t:syn,syn:1},!byProf&&c.stock?{t:stockLine(c),syn:1}:null];
  if(after.score>before.score&&rel.length>=4)hotT=t+1800;
  DISC.forEach((d,k)=>{if(found.has(k))return;const hit=d.test(after.L);if(hit.length>=d.need){found.add(k);banner(d);lines.push({t:"Discovery: "+d.n+". "+d.line,syn:1});}});
  if(filled)lines.unshift({t:g.n+" is complete: all "+plural(g.t,"slot")+" filled"+(rankNote(c.r)?", though "+rankNote(c.r):"")+".",syn:1});
  if(!byProf){
    if(after.L.length>=10&&after.avg>3.8)lines.push("Your curve is climbing: average mana value "+after.avg.toFixed(1)+". I would look at cheap picks next.");
    if(c.gc&&lastBracket&&lastBracket.assignedBracket<=2)lines.push(c.name+" is a Game Changer, so the deck moves up to at least bracket 3.");
  }
  fork=null;
  if(done()&&!wasDone)lines.push("That completes the deck. The camp holds the lands. Try the war games, then rate it.");
  else if(auto===null){
    const f=FORKS.findIndex((x,k)=>!forksDone.has(k)&&deck.size>=x.at&&!deck.has(byName(x.a).i)&&!deck.has(byName(x.b).i));
    if(f>=0&&!byProf&&!done()){forksDone.add(f);fork=FORKS[f];lines.length=1;lines.push({t:fork.say,syn:1});}
    else if(full){const nx=R.findIndex((x,k)=>count(k)<x.t);if(nx>=0){focus=nx;lines.push("Next I would look at "+R[nx].n.toLowerCase()+".");}}
  }
  say(lines);stamp(byProf?"":(rel.length>=5?"Engine piece":STAMPS[c.tag]));seed=0;ui();
}
function remove(i,quiet){if(!deck.has(i))return;if(!quiet)snap();deck.delete(i);paused.delete(i);if(sel===i){sel=null;showInspect(null);}if(swapOut===i)swapOut=null;order=order.filter(x=>x!==i);removePiece(i);if(quiet)return;fork=null;focus=C[i].r;
  say([C[i].name+" leaves the table. Your call. Here are other options for "+R[focus].n.toLowerCase()+"."]);stamp("");ui();}
/* One staple, one synergy pick, one wild card; within each, what the player asked for at setup comes first. */
/* Cards that may be offered for area r: affordable, within the bracket, and on the deck's plan (off-plan ones only if nothing else is left). */
function candidates(r){const all=C.filter(c=>c.r===r&&!deck.has(c.i)&&offerable(c)),fit=all.filter(onPlan);return fit.length?fit:all;}
const isFinisherArea=r=>R[r]&&R[r].key==="finisher";
/* One staple, one synergy pick, one wild card; within each, what the player asked for and how well it fits the plan come first.
   When a combo is one card away and fits the bracket, its missing piece takes the last place, labelled as the combo piece. */
function pickPitches(){
  // Into a full area every offer is a swap, so only cards that beat its weakest piece are offered at all.
  const weak=count(focus)>=R[focus].t?weakestIn(focus):undefined,floor=weak!=null&&!paused.has(weak)?autoScore(C[weak])+.01:-1e9;
  const rem=candidates(focus).filter(c=>autoScore(c)>floor).map(c=>({c,p:prefScore(c)+planFit(c)*(isFinisherArea(focus)?3:1)})).sort((a,b)=>b.p-a.p).map(x=>x.c),out=[];
  ["s","y","w"].forEach(t=>{const l=rem.filter(c=>c.tag===t);if(l.length)out.push(l[seed%l.length]);});
  for(const c of rem){if(out.length>=3)break;if(!out.includes(c))out.push(c);}
  const cp=typeof comboOffer==="function"?comboOffer():null;
  if(cp&&!out.includes(cp.c)){if(out.length>=3)out[2]=cp.c;else out.push(cp.c);}
  return out;
}
/* Picking into a full rank is a swap with its weakest piece, never a silent overflow. */
function armSwap(c){if(swapOut==null){const out=swapFor(c);if(out!=null)swapOut=out;}}
/* The Professor's own pick for area r. A finisher must match how the deck wins, so plan fit decides there before anything else. */
/* It ranks by the same measure the Professor uses to name an area's weakest card, so he never fills a slot with a card he
   would then offer to swap out. */
const autoScore=c=>keepScore(c)+planFit(c)*.4;
function best(r){const fin=isFinisherArea(r);return candidates(r).sort((a,b)=>(fin?planFit(b)-planFit(a):0)||autoScore(b)-autoScore(a))[0];}
function stopAuto(){if(auto!==null){clearTimeout(auto);auto=null;ui();}}
/* Test switch: ?fast=1 (or window.__fastFill) fills with no flights and no pauses, so a whole deck lands at once. */
const fastFill=()=>!!window.__fastFill||/[?&]fast=1\b/.test(location.search);
function runAuto(scope){
  dismissCallouts();stopAuto();snap();fork=null;swapOut=null;clearHand();clearOpening();
  if(fastFill()){
    for(let guard=0;guard<400;guard++){const r=scope>=0?scope:R.findIndex((g,i)=>count(i)<g.t);if(r<0||count(r)>=R[r].t)break;
      const c=best(r);if(!c)break;focus=r;add(c.i,true,true);}
    const nx=R.findIndex((g,i)=>count(i)<g.t);if(nx>=0)focus=nx;ui();return;
  }
  const step=()=>{
    const r=scope>=0?scope:R.findIndex((g,i)=>count(i)<g.t);
    if(r<0||count(r)>=R[r].t){auto=null;const nx=R.findIndex((g,i)=>count(i)<g.t);if(nx>=0)focus=nx;ui();return;}
    const c=best(r);if(!c){auto=null;ui();return;}
    focus=r;auto=0;followPick(r);
    if(still){add(c.i,true);auto=setTimeout(step,80);}
    else autoFly(c,()=>{if(auto===null)return;add(c.i,true);auto=setTimeout(step,260);});
  };
  auto=0;ui();step();
}
$("tHand").onclick=()=>{
  const L=lit();if(L.length<8){verdict("Not yet.","Muster at least eight pieces and I will deal you a hand.");return;}
  clearOpening();const nLand=Math.round(L.length*LANDS/TOTAL),lib=L.slice();
  for(let k=0;k<nLand;k++){const n=BASICS[k%BASICS.length],cl=IDENTITY?IDENTITY[k%IDENTITY.length]:"A";lib.push({i:900+k,land:true,name:n,type:"Basic Land",why:"Taps for "+(COLOURWORD[cl]||"colourless")+" mana.",col:cl,mv:0,r:0,rel:"",hooks:[]});}
  for(let k=lib.length-1;k>0;k--){const j=Math.floor(Math.random()*(k+1));[lib[k],lib[j]]=[lib[j],lib[k]];}
  const h=lib.slice(0,7).sort((a,b)=>(b.land?1:0)-(a.land?1:0)||a.mv-b.mv);
  h.forEach((c,k)=>{const m=cardMesh(c);m.scale.setScalar(.66);m.position.set(DECKPOS.x,DECKPOS.y,.05);m.rotation.y=Math.PI;handG.add(m);opening.push(m);
    const hx=(k-3)*.4,hy=.34-Math.abs(k-3)*.025;tween(460,t=>{const e=ease(t);m.position.x=DECKPOS.x+(hx-DECKPOS.x)*e;m.position.y=DECKPOS.y+(hy-DECKPOS.y)*e;m.rotation.y=Math.PI*(1-e);m.rotation.z=-(k-3)*.045*e;},null,k*90);});
  const lands=h.filter(c=>c.land).length,early=h.filter(c=>!c.land&&c.mv<=3).length;$("tHand").textContent="Deal another hand";
  if(lands<2)verdict("Mulligan.",plural(lands,"land")+" in seven. You would be stuck watching the others play.");
  else if(lands>4)verdict("Mulligan.",lands+" lands in seven. Plenty of mana and nothing to spend it on.");
  else if(!early)verdict("Risky keep.",lands+" lands, but nothing to cast before turn four.");
  else verdict("Keep.",lands+" lands and "+plural(early,"play")+" in the first three turns. Lands are mixed in at the ratio a full 99 would have.");
};
$("tWipe").onclick=()=>{
  const L=lit();clearOpening();if(!L.length){verdict("Nothing to sweep.","Muster some pieces first.");return;}
  const pr=rankKey("protection"),drk=rankKey("draw");
  const cr=L.filter(c=>c.type.includes("Creature")),eng=L.filter(c=>/Enchantment|Artifact|Planeswalker/.test(c.type)).length,sh=L.filter(c=>c.r===pr&&/Instant|Sorcery/.test(c.type)).length,dr=drk>=0?count(drk):0;
  wall.visible=!still;tween(1100,k=>{wall.position.x=-6.4+k*12.8;wall.material.opacity=.35*Math.sin(k*Math.PI);},()=>{wall.visible=false;});
  cr.forEach(c=>{const P=pieces.get(c.i);if(!P)return;const d=(P.g.position.x+6.4)/12.8*1100;tween(380,k=>{P.fall=ease(k);},null,d);tween(500,k=>{P.fall=1-ease(k);},null,d+2900);});
  const base="A board wipe knocks down "+plural(cr.length,"creature card")+" and every token. "+plural(eng,"enchantment, artifact and planeswalker")+" stay standing. ";
  if(sh>=2)verdict("You weather it.",base+"You hold "+sh+" ways to save the board outright.");
  else if(eng>=5&&dr>=3)verdict("You rebuild.",base+"No real shield, but your engines survive and "+plural(dr,"draw card")+" refill your hand.");
  else verdict("This one hurts.",base+"With "+plural(sh,"shield")+" and "+plural(dr,"draw card")+", you would be starting over. Parasol Guards and Archivists fix this.");
};
$("tCmd").onclick=()=>{
  const L=lit();clearOpening();const m=L.filter(c=>c.rel==="m").length,c2=L.filter(c=>c.rel==="r").length,eng=R[rankKey("engine")];
  if(plinth){tween(500,k=>{plinth.position.y=-1.7*easeIO(k);});tween(600,k=>{plinth.position.y=-1.7*(1-bounce(k));},null,3200);}
  if(m>=8)verdict("Still an army.","With "+CMDN+" gone you keep "+plural(m,"engine piece")+" and "+plural(c2,"payoff")+". The plan works without the commander.");
  else if(m>=4)verdict("Slower, but alive.","Only "+plural(m,"engine piece")+" without "+CMDN+". A few more engine pieces would make the deck less fragile.");
  else verdict("The army stalls.",plural(m,"engine piece")+" without "+CMDN+". If the commander is the whole plan, one removal spell beats you.");
};
$("arcMode").onchange=()=>{arcKey="";};
$("lens").onchange=e=>{lens=e.target.value;refreshData();};
$("bandsOn").onchange=e=>{showBands=e.target.checked;arcKey="";};

/* ----- teaching the table: a key the player opens with the ? button, and three callouts the first time a card lies on the table ----- */
const seen=k=>{try{return localStorage.getItem("wartable.seen."+k)==="1";}catch(e){return true;}};
const markSeen=k=>{try{localStorage.setItem("wartable.seen."+k,"1");}catch(e){}};
document.querySelectorAll("#readKey .cmd-name").forEach(s=>{s.textContent=CMDN+"'s";});
function showKey(on){if(on)closeOverlays("key");$("readKey").hidden=!on;$("keyTab").setAttribute("aria-expanded",String(on));if(!on)markSeen("key");}
$("keyTab").onclick=()=>showKey($("readKey").hidden);
$("keyGotIt").onclick=()=>showKey(false);
let callout=null;
/* The callouts are a first-time tour; any other action ends it for good. */
function dismissCallouts(){if(!callout)return;markSeen("callouts");callout=null;$("callouts").hidden=true;}
/* One overlay at a time: the top bar's popovers, the drawers, the key and the callouts. Opening one closes the rest. */
function closeOverlays(keep){
  document.querySelectorAll("details.meter[open]").forEach(d=>{if(d!==keep)d.open=false;});
  if(keep!=="drawer"&&anyDrawer())openDrawer(null);
  if(keep!=="key"&&!$("readKey").hidden){$("readKey").hidden=true;$("keyTab").setAttribute("aria-expanded","false");}
  if(keep!=="callouts")dismissCallouts();
}
/* A popover opens below its trigger, shifted into the open middle between the side panels so it never covers them. */
function placePopover(d){
  const body=d.querySelector(".meter-body");if(!body)return;
  const W=window.innerWidth,top=document.querySelector(".hud-top").getBoundingClientRect().bottom+6,bare=document.body.classList.contains("bare");
  const pp=$("profPanel").getBoundingClientRect(),rc=document.querySelector(".right-col").getBoundingClientRect();
  const lo=!bare&&pp.width?pp.right+10:12,hi=!bare&&rc.width?rc.left-10:W-12,w=Math.max(220,Math.min(380,hi-lo));
  const m=d.getBoundingClientRect(),left=Math.max(lo,Math.min(hi-w,m.left));
  Object.assign(body.style,{left:(left-m.left)+"px",right:"auto",top:(top-m.top)+"px",width:w+"px",maxHeight:Math.max(160,window.innerHeight-top-150)+"px"});
}
document.querySelectorAll("details.meter").forEach(d=>d.addEventListener("toggle",()=>{if(d.open){closeOverlays(d);if(d.id!=="comboBox")placePopover(d);}}));
$("calloutSkip").onclick=dismissCallouts;
document.addEventListener("pointerdown",e=>{if(callout&&!e.target.closest("#callout"))dismissCallouts();},true);
/* The camera settles on the first card's area, then the callouts point at its ring, its line and the lens. */
function maybeCallouts(){
  // One thing at a time: not while the key is open, the Professor is filling ranks, or a card is in the air.
  if(callout||seen("callouts")||phase!=="build"||!ready3d||auto!==null||flying||!$("readKey").hidden)return;
  const first=order.map(i=>pieces.get(i)).find(P=>P&&!P.gone);if(!first)return;
  callout={P:first,r:first.c.r,at:performance.now()+1100,step:-1};
  // Frame the ring and that card together in the open middle of the window, close enough to read the card's line.
  const ring=ringPos(first.c.r),card=first.target,ow=openWidth(),d=4.2,halfW=d*Math.tan(17*DEG)*camera.aspect;
  touchedCam();flyTo(new THREE.Vector3((ring.x+card.x)/2-ow.shift*2*halfW,0,(ring.z+card.z)/2+.1),d,62*DEG,0);
}
const CALLOUTS=[
  {for:"ring",html:"<b>This area.</b> The brass ring lights one segment per slot filled. The paper tag in front says it in words, then how popular its cards are and how many link to others."},
  {for:"line",html:"<b>This card.</b> Its line reads: links to other cards, how many decks play it, its price, and whether the Lodge has it in stock."},
  {for:"lens",html:"<b>The lens.</b> Recolours every card's frame by one measure, grey for low and brass for high."}];
function showCalloutStep(k){
  callout.step=k;const c=CALLOUTS[k];$("calloutText").innerHTML=c.html;$("calloutStep").textContent=(k+1)+" of "+CALLOUTS.length;
  $("calloutNext").textContent=k===CALLOUTS.length-1?"Got it":"Next";
}
const overlap=(a,b)=>Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
/* What a callout must not cover: the area tags, the panels, the hand, and the thing it points at. */
function calloutAvoid(){
  const out=[];stations.forEach(st=>{if(st.holder.visible)out.push(stationTagRect(st));});
  ["#profPanel",".right-col",".hud-top","#ask",".dock","#lensLegend"].forEach(s=>{const e=document.querySelector(s);if(!e||e.hidden||document.body.classList.contains("bare")&&s!==".hud-top")return;
    const b=e.getBoundingClientRect();if(b.width&&b.height)out.push([b.left,b.top,b.width,b.height]);});
  if(hand.length)out.push([0,window.innerHeight*.8,window.innerWidth,window.innerHeight*.2]);
  return out;
}
function placeCallouts(now){
  const wrap=$("callouts");
  if(!callout||now<callout.at||!pieces.has(callout.P.c.i)){wrap.hidden=true;return;}
  if(callout.step<0)showCalloutStep(0);
  wrap.hidden=false;const box=$("callout"),sb=stage.getBoundingClientRect(),W=window.innerWidth,H=window.innerHeight,st=stations[callout.r],kind=CALLOUTS[callout.step].for;
  // The subject's rectangle on screen.
  const rectOf=pts=>{let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;pts.forEach(p=>{_v.copy(p).project(camera);const x=sb.left+(_v.x+1)/2*sb.width,y=sb.top+(1-_v.y)/2*sb.height;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);});return [x0,y0,x1-x0,y1-y0];};
  let target;
  if(kind==="ring"&&st){const p=st.holder.position,r=.5,z=p.z+.15;target=rectOf([[p.x-r,z],[p.x+r,z],[p.x,z-r],[p.x,z+r]].map(([x,zz])=>new THREE.Vector3(x,0,zz)));}
  else if(kind==="line"){const m=callout.P.strip.mesh,a=new THREE.Vector3(-TC.w/2,0,0),b=new THREE.Vector3(TC.w/2,0,0);m.localToWorld(a);m.localToWorld(b);target=rectOf([a,b]);target[1]-=6;target[3]+=12;}
  else{const b=$("lens").getBoundingClientRect();target=[b.left,b.top,b.width,b.height];}
  const bw=box.offsetWidth,bh=box.offsetHeight,g=14,cx=target[0]+target[2]/2,cy=target[1]+target[3]/2,avoid=calloutAvoid();
  const clampX=x=>Math.max(8,Math.min(W-bw-8,x)),clampY=y=>Math.max(8,Math.min(H-bh-8,y));
  const spots=[["below",clampX(cx-bw/2),target[1]+target[3]+g],["above",clampX(cx-bw/2),target[1]-bh-g],["right",target[0]+target[2]+g,clampY(cy-bh/2)],["left",target[0]-bw-g,clampY(cy-bh/2)]];
  let best=null;
  spots.forEach(([side,x,y],k)=>{const r=[x,y,bw,bh];let cost=overlap(r,target)*20+k*40;
    if(x<4||y<4||x+bw>W-4||y+bh>H-4)cost+=1e7;avoid.forEach(a=>{cost+=overlap(r,a);});if(!best||cost<best.cost)best={side,x,y,cost};});
  box.dataset.side=best.side;box.style.transform="translate("+best.x.toFixed(0)+"px,"+best.y.toFixed(0)+"px)";
  box.style.setProperty("--ax",(best.side==="below"||best.side==="above"?Math.max(14,Math.min(bw-14,cx-best.x)):Math.max(14,Math.min(bh-14,cy-best.y))).toFixed(0)+"px");
}
$("calloutNext").onclick=()=>{if(!callout)return;if(callout.step<CALLOUTS.length-1){showCalloutStep(callout.step+1);return;}dismissCallouts();};
/* "What should I cut?" is answered from the table itself: the weakest card of each area, in the same words as its line. */
function weakestReport(){
  const list=R.map((g,r)=>({g,s:rankStats(r)})).filter(x=>x.g.on&&x.s.weakest).sort((a,b)=>keepScore(a.s.weakest)-keepScore(b.s.weakest));
  if(!list.length)return ["Nothing to cut yet: no area has two cards."];
  return ["If you need room, these are the weakest here, area by area:"].concat(list.slice(0,4).map(x=>({t:"Weakest here in "+x.g.n.toLowerCase()+": "+x.s.weakest.name+" ("+cardLine(x.s.weakest)+").",syn:1})));
}
function nextLens(){const s=$("lens");s.selectedIndex=(s.selectedIndex+1)%s.options.length;lens=s.value;refreshData();}

function ui(){
  const st=stats();$("litN").textContent=st.L.length;$("benchN").textContent=paused.size?paused.size+" benched":"";
  const Rc=$("recruit");Rc.textContent="";
  let cards=[],labels=[];
  const boxOpen=typeof boxBusy!=="undefined"&&boxBusy;
  if(phase==="build"&&auto===null&&!whatIf&&!busy&&!boxOpen){if(swapOut!=null&&deck.has(swapOut)){cards=alternatives(C[swapOut]);labels=cards.map(c=>altLabel(C[swapOut],c));}
    else if(fork){cards=[byName(fork.a),byName(fork.b)];labels=[fork.la,fork.lb];}else if(!overAreas.length){cards=pickPitches();labels=cards.map(c=>(typeof comboFor==="function"&&comboFor(c)?"The combo piece":TAGS[c.tag]||"From the catalogue")+(c.stock?" · in stock":""));}}
  if(ready3d&&!flying){const same=hand.length===cards.length&&hand.every((h,k)=>h.card===cards[k]);if(!same){if(cards.length)dealHand(cards,labels);else clearHand();}}
  cards.forEach((c,k)=>{const note=offerNote(c),b=el("button","act rec",c.name);b.type="button";b.title=labels[k]+": "+note;b.setAttribute("aria-label",labels[k]+": "+c.name+". "+note);
    b.onclick=()=>{const h=hand.find(o=>o.card===c);if(h&&h.ready&&!still)pickFromHand(h);else if(!flying&&!busy){snap();armSwap(c);add(c.i,false);}};
    b.onmouseenter=b.onfocus=()=>readout(c);Rc.appendChild(b);});
  const A=$("acts");A.textContent="";
  const act=(label,fn,cls)=>{const b=el("button","act"+(cls?" "+cls:""),label);b.type="button";b.onclick=fn;A.appendChild(b);};
  if(phase==="plan")act("Begin",begin,"go");
  else if(phase!=="build"){}
  else if(auto!==null)act("Stop, I'll take it from here",stopAuto,"stop");
  else if(whatIf||busy){}
  else if(swapOut!=null&&deck.has(swapOut)){act("Keep "+C[swapOut].name,()=>{swapOut=null;say(["Staying with what you have."]);stamp("");ui();});if(cards.length)act("Deal three others",()=>{seed++;ui();});}
  else if(fork)act("Neither, keep going",()=>{fork=null;say(["Fair enough. Back to "+R[focus].n.toLowerCase()+"."]);stamp("");ui();});
  else{
    if(cards.length)act("Deal three others",()=>{seed++;ui();});
    if(count(focus)<R[focus].t)act("Fill "+R[focus].n.toLowerCase()+" for me",()=>runAuto(focus));
    if(!done())act("Finish the core while I watch",()=>runAuto(-1));
  }
  // A full deck that took on more cards: he offers the cuts rather than growing past the plan.
  if(phase==="build"&&auto===null&&!whatIf&&!busy&&overAreas.length){
    const r=overAreas[0],over=count(r)-R[r].t,offers=cutOffers(r);
    offers.forEach(c=>act("Cut "+c.name,()=>{snap();remove(c.i,true);say([c.name+" is cut."+(overAreas.length?"":" The deck is back to "+TOTAL+" spells.")]);stamp("");ui();}));
    const key=overAreas.map(k=>k+":"+count(k)).join(",");
    if(key!==overKey){overKey=key;say(["The deck is full, so "+R[r].n.toLowerCase()+" is "+over+" over its "+plural(R[r].t,"slot")+". I would cut "+(offers.length>1?"one of these: ":"")+offers.map(c=>c.name).join(", ")+"."]);stamp("");}
  }else overKey="";
  if(phase==="build"&&past.length&&auto===null&&!whatIf&&!busy)act("Undo",undo);
  if(phase==="build"&&auto===null&&!whatIf&&!busy&&typeof comboActs==="function")comboActs(act);
  $("fnd").textContent=st.fnd;$("mul").textContent=st.mul.toFixed(2);scoreTarget=st.score;if(still){shown=st.score;$("score").textContent=st.score.toLocaleString();}
  scoreWorking(st);bracketUI();scheduleBracket();if(typeof scheduleCombos==="function")scheduleCombos();
  $("discBox").style.display=DISC.length?"":"none";$("discTab").hidden=!DISC.length;
  document.body.dataset.phase=phase;
  const D=$("disc");D.textContent="";$("discH").textContent="Discoveries "+found.size+"/"+DISC.length;
  DISC.forEach((d,k)=>{const li=el("li",found.has(k)?"got":"");li.append(el("span","",found.has(k)?"✦":"·"));const t=el("span");
    if(found.has(k))t.append(el("b","",d.n),document.createTextNode(" "+d.line));else t.textContent="Hidden: "+d.hint.toLowerCase();li.appendChild(t);D.appendChild(li);});
  const G=$("regions");G.textContent="";
  if(phase==="setup"||phase==="study")G.appendChild(el("p","note","The deck areas appear when the Professor gives the battle plan."));
  // The same as the ring and its two lines: slots filled, Popular, Synergy.
  R.forEach((g,i)=>{if(!g.on||phase==="setup"||phase==="study")return;const s=rankStats(i),b=el("button","reg");b.type="button";b.setAttribute("aria-pressed",String(i===focus));
    b.setAttribute("aria-label",g.n+": "+s.n+" of "+g.t+" slots. "+popularText(s)+". "+synergyText(s)+"."+(s.note?" "+s.note:""));
    const bar=el("span","bar"),fill=el("i");fill.style.width=Math.min(100,s.n/Math.max(1,g.t)*100)+"%";bar.appendChild(fill);
    b.append(el("span","rn",g.n),el("span","rc",s.n+" / "+g.t),el("span","rd",popularText(s)+" · "+synergyText(s).replace(" cards link to others"," link")),bar);
    if(rankNote(i))b.classList.add("weak");
    b.onclick=()=>selectRank(i,true);G.appendChild(b);});
  areaDetail();
  const V=$("curve");V.textContent="";const bins=[0,0,0,0,0,0,0];st.L.forEach(c=>{bins[Math.min(c.mv,7)-1]++;});const mx=Math.max(4,...bins);
  bins.forEach((n,k)=>{const d=el("div"),bar=el("i");bar.style.height=Math.round(n/mx*40)+"px";d.title=n+" cards at mana value "+(k+1)+(k===6?" or more":"");d.append(el("span","",n?String(n):""),bar,el("span","",k===6?"7+":String(k+1)));V.appendChild(d);});
  $("curveNote").textContent=st.L.length?"Average mana value "+st.avg.toFixed(2)+(st.avg>3.8?". Top-heavy.":"."):"";
  const L=$("list");L.textContent="";if(!deck.size)L.appendChild(el("p","","Nobody mustered yet. "+CMDN+" stands alone."));
  R.forEach((g,i)=>{const cs=order.map(k=>C[k]).filter(c=>c.r===i);if(!cs.length)return;const h=el("h3","",g.n);h.style.color=g.c;const row=el("div","row");
    cs.forEach(c=>{const off=paused.has(c.i),b=el("button","chip"+(off?" off":"")+(sel===c.i?" sel":""),c.name+(off?" (benched)":""));b.type="button";b.title="Select "+c.name;b.setAttribute("aria-pressed",String(sel===c.i));b.onclick=()=>{stopAuto();select(sel===c.i?null:c.i);};row.appendChild(b);});
    const w=el("div");w.append(h,row);L.appendChild(w);});
  $("dl").firstElementChild.textContent="Deck list ("+(st.L.length+1)+" with "+CMDN+", plus "+LANDS+" lands)";
  const d=phase==="build"&&done();$("finale").style.display=d?"block":"none";
  if(d&&!wasDone&&ready3d&&!(typeof boxBusy!=="undefined"&&boxBusy))setTimeout(deckSweep,900);
  wasDone=d;
  $("litT").textContent=TOTAL;
  mapDirty=true;
  if(ready3d){refreshData();buildRibbons();if(pieces.size)setTimeout(maybeCallouts,700);}
  if(typeof updateStock==="function")updateStock();
  selUI();wiUI();save();
}
/* Choosing an area: the Professor says where it stands, the detail panel opens, and with fly the camera goes there. */
function selectRank(r,fly){
  if(!R[r]||!R[r].on)return;
  stopAuto();fork=null;focus=r;seed=0;stamp("");
  const g=R[r],s=rankStats(r);
  const job=ROLE_PLAIN[g.key]||g.d;
  say([g.n+": "+job.charAt(0).toLowerCase()+job.slice(1)+". "+(s.n>=g.t?(s.note&&rankNote(r)?"The count is full, but "+rankNote(r)+".":"It is full, but you can always add more."):"You have "+s.n+" of the "+g.t+" I would want.")]);
  if(fly&&ready3d){touchedCam();setView("rank",r);}
  $("ranksPanel").open=true;ui();
}
/* The selected area's numbers, each with where it comes from. */
function areaDetail(){
  const D=$("areaDetail");if(!D)return;D.textContent="";
  if(phase==="setup"||phase==="study"||!R[focus]||!R[focus].on){D.hidden=true;return;}
  D.hidden=false;const g=R[focus],s=rankStats(focus);
  const dl=el("dl"),w=s.weakest;
  [["Job",ROLE_PLAIN[g.key]||g.d],["Slots",s.n+" of "+g.t],["Popular",popularText(s).replace("Popular: ","")+(typeof s.popular==="number"&&s.known<s.n?" (of the "+s.known+" EDHREC lists)":"")],["Synergy",synergyText(s).replace("Synergy: ","")],
   ["Average cost",s.n?"mana value "+s.avg.toFixed(1):"none yet"],["Price",s.cost?dollars(s.cost):"none yet"]]
    .forEach(([k,v])=>dl.append(el("dt","",k),el("dd","",v)));
  D.append(el("h3","",g.n),dl);
  if(w){const p=el("p","weakest");p.append(el("span","tag-text","Weakest here"),document.createTextNode(" "+w.name+": "+cardLine(w)+"."));D.appendChild(p);}
  if(s.note)D.appendChild(el("p","",s.note));
  D.appendChild(el("p","note","Popular is the average share of "+CMDN+" decks that play these cards. Synergy counts the cards here that link to other cards on the table. Both show – until the area has three cards; a card EDHREC does not list for "+CMDN+" has no play data and is left out of Popular."));
  const acts=el("div","acts");
  const b1=el("button","act","Look closer");b1.type="button";b1.onclick=()=>{touchedCam();setView("rank",focus);};acts.appendChild(b1);
  if(s.weakest&&phase==="build"){const b2=el("button","act","Replace the weakest");b2.type="button";b2.onclick=()=>{const w=s.weakest;select(w.i);showAlternatives(w.i);say([w.name+" is the weakest here: "+cardLine(w)+". Three that could take its place; pick one, or keep it."]);};acts.appendChild(b2);}
  D.appendChild(acts);
}
$("cname").addEventListener("input",e=>{cname=e.target.value.trim();mapDirty=true;});

/* ----- the meters: every number can show where it came from ----- */
const BRACKETS=[[1,"Exhibition"],[2,"Core"],[3,"Upgraded"],[4,"Optimized"],[5,"cEDH"]];
let lastBracket=null, bracketKey="", bracketTimer=null, bracketBusy=false;
/* The bracket is measured by the same rubric as the deck card, not estimated. Debounced so a burst of picks costs one call. */
function scheduleBracket(){
  const names=lit().map(c=>c.name).sort(),key=names.join("|");
  if(key===bracketKey||names.length<1)return;
  clearTimeout(bracketTimer);
  bracketTimer=setTimeout(async()=>{
    bracketKey=key;bracketBusy=true;bracketUI();
    try{const r=await fetch("/api/store/"+encodeURIComponent(CFG.slug||"the-game-lodge")+"/professor/bracket",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({commander:CMD.name,cards:names.map(name=>({name}))})});
      const j=await r.json();if(r.ok&&j.bracket){lastBracket=j.bracket;arcKey="";}
    }catch(e){}
    bracketBusy=false;bracketUI();if(bracketTag)drawBracketTag();mapDirty=true;
  },900);
}
function bracketUI(){
  const T=$("track");T.textContent="";
  BRACKETS.forEach(([n,label])=>{const b=el("button","z",n+" "+label);b.type="button";b.setAttribute("aria-pressed",String(n===target));
    b.title="Build for bracket "+n+" ("+label+")";b.onclick=()=>{if(window.WT_PLAN)window.WT_PLAN.set("bracket",n);else{target=n;ui();}};T.appendChild(b);});
  $("bracketAim").textContent=target;
  const B=lastBracket,M=measured(),why=$("bracketWhy");why.textContent="";
  // Measured comes from Commander Spellbook's estimate; the table's own rules stand in while it is unavailable.
  if(!M){$("bracketN").textContent="–";$("bracketName").textContent=bracketBusy||sbBusy?"Measuring…":"Muster a few pieces to measure it.";$("heatNote").textContent="";
    why.appendChild(el("li","",deck.size?"Measuring the deck against the bracket rules…":"Nothing on the table yet."));return;}
  $("bracketN").textContent=M.n==null?M.label:M.n;$("bracketName").textContent=M.label+(M.ours?" (table rules)":"")+(sbBusy?" · re-measuring…":"");
  const n=M.n;
  $("heatNote").textContent=n==null?"Commander Spellbook flags a banned card in this list."
    :target===5&&n>=4?"Meets the card rules for 4 and 5. Bracket 5 is your call: it means built to win against competitive decks."
    :n>target?"Above your aim of "+target+". "+(overAimReason()||"Open 'What sets the bracket' to see why.")
    :n<target?"Below your aim of "+target+". There is room for stronger picks.":"Right on your aim of "+target+".";
  const sb=sbReport&&sbReport.measured;
  if(sb){
    why.appendChild(el("li","","Commander Spellbook rates the list "+sb.label+(sb.bracket?" (bracket "+sb.bracket+")":"")+"."));
    const gc=el("li","",sb.gameChangers.length?plural(sb.gameChangers.length,"Game Changer")+(sb.gameChangers.length>3?", more than the three bracket 3 allows:":":"):"No Game Changers.");
    if(sb.gameChangers.length)gc.appendChild(el("i",""," "+sb.gameChangers.join(", ")));why.appendChild(gc);
    const tc=el("li","",sb.twoCardCombos.length?plural(sb.twoCardCombos.length,"two-card combo")+" that can win early:":"No early two-card combos.");
    if(sb.twoCardCombos.length)tc.appendChild(el("i",""," "+sb.twoCardCombos.join("; ")));why.appendChild(tc);
  }else if(sbUnavailable)why.appendChild(el("li","","Combo check unavailable; measured by the table's own rules for now."));
  const set=B&&B.determiningSignals&&B.determiningSignals.length?B.determiningSignals:[];
  set.forEach(s=>{const li=el("li","",s.detail);const names=(s.evidence||[]).map(e=>e.name).slice(0,6);if(names.length)li.appendChild(el("i",""," "+names.join(", ")));why.appendChild(li);});
  if(!sb&&!set.length)why.appendChild(el("li","","Nothing raises it: no Game Changers, mass land denial, chained extra turns or early combos."));
  ((B&&B.nextBracketTriggers)||[]).slice(0,2).forEach(t=>why.appendChild(el("li","next","Next bracket up if: "+t)));
}
/* The measured bracket: Commander Spellbook's estimate, or the table's own rubric while Spellbook cannot be reached. */
function measured(){
  const sb=sbReport&&sbReport.measured;
  if(sb)return {n:sb.bracket,label:sb.label,ours:false};
  if(lastBracket)return {n:lastBracket.assignedBracket,label:lastBracket.assignedBracketName,ours:true};
  return null;
}
/* What lifts the measured bracket above the aim, in words: the extra Game Changers and the early two-card combos. */
function overAimReason(){
  const sb=sbReport&&sbReport.measured;if(!sb)return "";
  const bits=[];if(sb.gameChangers.length>(target>=4?99:target===3?3:0))bits.push(plural(sb.gameChangers.length,"Game Changer")+" ("+sb.gameChangers.slice(0,4).join(", ")+")");
  if(sb.twoCardCombos.length)bits.push("the combo "+sb.twoCardCombos[0]);
  return bits.length?"It is raised by "+bits.join(" and ")+".":"";
}
/* Engine score, itemised: every point traces to a card, a full rank or a named link. */
function scoreWorking(st){
  const ul=$("scoreWhy");ul.textContent="";
  const full=R.filter((g,i)=>count(i)>=g.t),L=st.L.filter(linky),links=[];
  for(let a=0;a<L.length;a++)for(let b=a+1;b<L.length;b++)if(pairs(L[a])(L[b]))links.push([L[a],L[b]]);
  ul.appendChild(el("li","",st.L.length+" active pieces × 10 = "+st.L.length*10));
  ul.appendChild(el("li","",full.length+" full areas × 25 = "+full.length*25+(full.length?" ("+full.map(g=>g.n).join(", ")+")":"")));
  ul.appendChild(el("li","","Foundation = "+st.fnd));
  ul.appendChild(el("li","",links.length+" links × 0.01 = synergy ×"+st.mul.toFixed(2)+(links.length>200?" (capped at 200 links)":"")));
  links.sort((p,q)=>arcStrength(q[0],q[1])-arcStrength(p[0],p[1])).slice(0,5).forEach(([a,b])=>ul.appendChild(el("li","sub",linkWhy(a,b))));
  ul.appendChild(el("li","","Score = "+st.fnd+" × "+st.mul.toFixed(2)+" = "+st.score.toLocaleString()));
}

/* ----- war room: selection, pause, swap, undo, what-if, the Professor ----- */
let online=false, actx=null, GREY=null;
const imgOf=d=>(d.image_uris||(d.card_faces&&d.card_faces[0]&&d.card_faces[0].image_uris)||{}).normal;
const textOf=d=>d.oracle_text||(d.card_faces?d.card_faces.map(f=>f.oracle_text||"").join("\n"):"");
function enrich(c,d){c.line=d.type_line||c.type;c.text=textOf(d);c.gc=!!d.game_changer;
  if(!c.hooks||!c.hooks.length)c.hooks=Object.keys(HOOKRE).filter(h=>HOOKRE[h].test(c.text+" "+c.line));}
const legal=d=>!!d.legalities&&d.legalities.commander==="legal"&&(d.color_identity||[]).every(x=>IDENTITY.includes(x));
const wait=ms=>new Promise(r=>setTimeout(r,still?0:ms));
function clack(f){if(!soundOn)return;try{actx=actx||new (window.AudioContext||window.webkitAudioContext)();const t=actx.currentTime,o=actx.createOscillator(),g=actx.createGain();
  o.type="triangle";o.frequency.setValueAtTime(f||180,t);o.frequency.exponentialRampToValueAtTime(55,t+.09);g.gain.setValueAtTime(.22,t);g.gain.exponentialRampToValueAtTime(.001,t+.13);o.connect(g);g.connect(actx.destination);o.start(t);o.stop(t+.14);}catch(e){}}

/* past */
function snapshot(){return {order:order.slice(),paused:[...paused],focus};}
function snap(){if(whatIf)return;past.push(snapshot());if(past.length>40)past.shift();}
function restore(s){
  stopAuto();clearHand();clearOpening();fork=null;swapOut=null;sel=null;showInspect(null);
  const want=new Set(s.order);
  [...deck].forEach(i=>{if(!want.has(i)){deck.delete(i);removePiece(i);}});
  order=s.order.slice();paused=new Set(s.paused);focus=s.focus;
  order.forEach(i=>{if(!deck.has(i)){deck.add(i);if(ready3d)spawnPiece(C[i],false);}});
  pieces.forEach(P=>{P.wi=false;tintPiece(P,paused.has(P.c.i));});
  if(ready3d)layout();ui();
}
function undo(){
  if(busy)return;
  if(whatIf){revertWhatIf();return;}
  const s=past.pop();if(!s){say(["Nothing to undo."]);return;}
  restore(s);say(["Undone. The table is as it was one step ago."]);stamp("");
}

/* selection */
/* A benched card stays in its slot, greyed. */
function tintPiece(P,on){
  if(!!P.off===!!on)return;P.off=!!on;
  P.card.material[0].color.set(on?0x5f646c:0xffffff);
}
function select(i){
  if(busy&&i!=null)return;
  dismissCallouts();
  if(i!=null&&!deck.has(i))i=null;
  if(sel!==i)swapOut=null;
  sel=i;showInspect(i!=null?C[i]:null);
  if(i!=null)readout(C[i]);
  ui();
}
function selUI(){
  const bar=$("selbar");
  if(sel==null||!deck.has(sel)){bar.className="selbar";return;}
  const c=C[sel],off=paused.has(sel);
  bar.className="selbar show"+(off?" off":"");
  $("selName").textContent=c.name;
  $("selMeta").textContent=R[c.r].n+" · mana value "+c.mv+(off?" · benched":"");
  $("selPause").textContent=off?"Resume":"Pause";
  $("selPause").setAttribute("aria-pressed",String(off));
  $("selAlt").disabled=!C.some(o=>o.r===c.r&&!deck.has(o.i)&&offerable(o));
  $("selAlt").textContent=swapOut===sel?"Showing alternatives":"Alternatives";
}
function togglePause(i,quiet){
  if(!deck.has(i))return;if(!quiet)snap();
  const on=!paused.has(i);if(on)paused.add(i);else paused.delete(i);
  const P=pieces.get(i);if(P)tintPiece(P,on);
  if(swapOut===i)swapOut=null;
  if(insp&&insp.c===C[i])showInspect(C[i]);
  if(quiet)return;
  say([on?C[i].name+" sits this one out. It stays on the table in grey and stops counting until you resume it.":C[i].name+" is back in the ranks."]);stamp("");ui();
}
function alternatives(c){
  const pool=candidates(c.r);
  pool.sort((a,b)=>((a.rel===c.rel?0:1)-(b.rel===c.rel?0:1))||planFit(b)-planFit(a)||Math.abs(a.mv-c.mv)-Math.abs(b.mv-c.mv)||a.i-b.i);
  if(pool.length<=3)return pool;
  const k=(seed*3)%pool.length;return pool.slice(k).concat(pool.slice(0,k)).slice(0,3);
}
function altLabel(o,c){return (c.mv<o.mv?"Cheaper by "+(o.mv-c.mv):c.mv>o.mv?"Costs "+(c.mv-o.mv)+" more":"Same cost")+(c.rel&&c.rel===o.rel?", same job":"");}
function showAlternatives(i){
  if(i==null||!deck.has(i)||busy)return;stopAuto();sel=i;swapOut=i;seed=0;fork=null;focus=C[i].r;
  say(["Three that could do "+C[i].name+"'s job. Pick one to swap it in, or keep what you have."]);stamp("");ui();
}

/* what-if */
function wiUI(){
  const bar=$("whatif");if(!whatIf){bar.className="whatif";return;}
  const b=whatIf.before,st=stats();bar.className="whatif show";
  $("wiTitle").textContent=whatIf.title;
  $("wiDelta").textContent="Engine "+b.score.toLocaleString()+" → "+st.score.toLocaleString()+" · Curve "+b.avg.toFixed(1)+" → "+st.avg.toFixed(1)+" · "+b.L.length+" → "+st.L.length+" cards";
  $("wiKeep").disabled=$("wiBack").disabled=busy;
}
function checkDisc(lines){DISC.forEach((d,k)=>{if(found.has(k))return;if(d.test(lit()).length>=d.need){found.add(k);banner(d);lines.push({t:"Discovery: "+d.n+". "+d.line,syn:1});}});}
function keepWhatIf(){
  if(!whatIf||busy)return;past.push(whatIf.snap);whatIf=null;pieces.forEach(P=>{P.wi=false;});
  const lines=["Kept. The table stands as you see it."];checkDisc(lines);say(lines);stamp("Kept");ui();
}
function revertWhatIf(){
  if(!whatIf||busy)return;const w=whatIf;whatIf=null;restore(w.snap);say(["Back to how it was. Nothing changed."]);stamp("");
}

/* saving and export */
/* Saved by card name per commander, so a refreshed pool cannot scramble a saved table. */
const SAVE_KEY="wartable.v3:"+CMD.name.toLowerCase();
function saved(){return {cards:order.map(i=>C[i].name),paused:[...paused].map(i=>C[i].name),focus,name:cname,target,plan:{...PLAN_S()},begun};}
function save(){if(whatIf||busy)return;try{localStorage.setItem(SAVE_KEY,JSON.stringify(saved()));}catch(e){}}
function stored(){try{const s=JSON.parse(localStorage.getItem(SAVE_KEY));if(!s||!Array.isArray(s.cards))return null;
  const idx=n=>{const c=byName(n);return c?c.i:-1;};return {...s,deck:s.cards.map(idx).filter(i=>i>=0),paused:(s.paused||[]).map(idx).filter(i=>i>=0)};}catch(e){return null;}}
/* The camp: the pool's lands first, then basics split across the colours, so the list is a full 100. */
function campLands(){
  const picked=(POOL.lands||[]).slice(0,Math.min(14,LANDS)).map(l=>l.name);
  const basics=LANDS-picked.length,out=picked.map(n=>"1 "+n);
  BASICS.forEach((b,k)=>{const n=Math.floor(basics/BASICS.length)+(k<basics%BASICS.length?1:0);if(n>0)out.push(n+" "+b);});
  return out;
}
function deckText(){return ["1 "+CMD.name].concat(order.filter(i=>!paused.has(i)).map(i=>"1 "+C[i].name)).concat(campLands()).join("\n");}
function copyList(){
  const text=deckText(),n=lit().length+1+LANDS,show=()=>{let b=document.querySelector(".copybox");if(!b){b=el("textarea","copybox");b.readOnly=true;b.setAttribute("aria-label","Deck list as text");$("dl").appendChild(b);}b.value=text;b.focus();b.select();};
  const ok=()=>say(["Copied "+n+" cards as plain text. It pastes straight into Moxfield or Archidekt. Benched cards are left out."]);
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(text).then(ok,()=>{show();say(["Here is the list as text. Copy it from the box under the deck list."]);});
  else{show();say(["Here is the list as text. Copy it from the box under the deck list."]);}
}

/* the card catalogue (Scryfall) */
async function scrySearch(q,limit){
  try{const full="("+q+") id<="+IDENTITY.toLowerCase()+" f:commander game:paper -t:basic";
    const r=await fetch("https://api.scryfall.com/cards/search?order=edhrec&unique=cards&q="+encodeURIComponent(full),{headers:{Accept:"application/json"}});
    if(r.status===404)return {cards:[],total:0};if(!r.ok)return null;
    const j=await r.json();online=true;return {cards:(j.data||[]).slice(0,limit),total:j.total_cards||(j.data||[]).length};
  }catch(e){return null;}
}
async function scryNamed(phrase){
  try{const r=await fetch("https://api.scryfall.com/cards/named?fuzzy="+encodeURIComponent(phrase),{headers:{Accept:"application/json"}});if(!r.ok)return null;const d=await r.json();online=true;return d&&d.name?d:null;}catch(e){return null;}
}
function colourWords(d){const w={W:"white",U:"blue",B:"black",R:"red",G:"green"},id=d.color_identity||[];return id.length?id.map(x=>w[x]).join(" and "):"colourless";}
async function scryNames(names){
  try{const r=await fetch("https://api.scryfall.com/cards/collection",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({identifiers:names.slice(0,70).map(n=>({name:n}))})});
    if(!r.ok)return null;const j=await r.json();online=true;return j.data||[];
  }catch(e){return null;}
}
/* Bring a catalogue card onto the table. Role and relation are guessed from rules text: demo-quality, replace with the parser's relation field. */
function adopt(d){
  const n=d.name.split(" // ")[0],u=imgOf(d);if(u)IMG[n]=u;
  let c=byName(n);if(c){enrich(c,d);return c;}
  const line=d.type_line||"",text=textOf(d),lt=text.toLowerCase(),id=d.color_identity||[],spell=/instant|sorcery/i.test(line),mv=Math.round(d.cmc||0);
  const pick=(...keys)=>{for(const k of keys){const r=rankKey(k);if(r>=0)return r;}return rankKey("engine");};
  let rel="m",r=pick("engine");
  if(/counter target (spell|activated|noncreature)/.test(lt)){rel="";r=pick("counter","removal");}
  else if(spell&&/destroy all|exile all|each creature|all creatures get -/.test(lt)){rel="";r=pick("wipe","removal");}
  else if(/gains? hexproof|gains? indestructible|phases? out|protection from/.test(lt)&&(spell||/equip/.test(lt))){rel="";r=pick("protection");}
  else if(spell&&/destroy target|exile target|damage to (any target|target)|fights? /.test(lt)){rel="";r=pick("removal");}
  else if(/search your library for a card/.test(lt)){rel="";r=pick("tutor","draw");}
  else if((/search your library for [^.]*\bland/.test(lt)||/add \{|adds? (one|two|three|x) mana/.test(lt))&&!/land/i.test(line)&&mv<=4){rel="";r=pick("ramp");}
  else if(/return [^.]*from your graveyard/.test(lt)){rel="";r=pick("recursion","engine");}
  else if(/draws? (a card|two|three|x|cards|that many)/.test(lt)&&mv<=5&&!/creature/i.test(line)){rel="";r=pick("draw");}
  else if(/creatures you control get|for each|whenever (a|another|one or more) /.test(lt)){rel="r";r=pick("payoff");}
  else if(mv>=6){rel="";r=pick("finisher","engine");}
  const first=text.split("\n").find(l=>/[.:]/.test(l))||text.split("\n")[0];const why=first.replace(/\([^)]*\)/g,"").trim();
  c={i:C.length,r,name:n,mv,type:line.split(" — ")[0].trim()||"Card",tag:"w",rel,dyn:true,hooks:[],
    why:why.length>110?why.slice(0,why.lastIndexOf(" ",105))+"…":(why||line),
    col:id.length===0?"A":id.length>1?"M":id[0]};
  enrich(c,d);C.push(c);return c;
}

/* A card the brain described when the catalogue cannot be reached. Marked unverified; drawn without art. */
const REL={make:"m",pay:"r"};
/* An area by its plain name, its job, its old piece name ("Archivists"), its kind or its key. */
const rankMatch=(g,n)=>{const w=String(n||"").toLowerCase();return [g.n,g.d,g.piece,g.kind,g.key].some(v=>v&&v.toLowerCase()===w);};
const rankIndex=n=>R.findIndex(g=>rankMatch(g,n));
const inIdentity=cols=>String(cols||"").toUpperCase().replace(/[^WUBRG]/g,"").split("").every(x=>IDENTITY.includes(x));
function applyMeta(c,m){const r=rankIndex(m.rank);if(r>=0){c.r=r;c.rel=REL[R[r].kind]||c.rel||"";}if(typeof m.why==="string"&&m.why.trim())c.why=m.why.trim().slice(0,120);}
function adoptModel(m){
  const n=String(m.name),ex=byName(n);if(ex)return ex;const cols=String(m.colors||"").toUpperCase();
  const c={i:C.length,r:Math.max(0,rankKey("engine")),name:n,mv:Math.max(0,Math.round(+m.mv||0)),type:String(m.type||"Card").slice(0,40),tag:"w",rel:"",dyn:true,unverified:true,why:"",hooks:[],
    col:cols.length===0?"A":cols.length>1?"M":cols};
  c.line=c.type;c.text="";applyMeta(c,m);if(!c.why)c.why=c.type+", mana value "+c.mv+".";C.push(c);return c;
}

/* asking the Professor */
function ctx(){return {commander:CMD.name,identity:IDENTITY,C,R,count,rankNote,active,stats:stats(),deckHas:i=>deck.has(i),paused:i=>paused.has(i),
  bracket:lastBracket,memory:CFG.prefs||"",asked:{themes:CFG.themes||[],tempo:window.WT_PLAN?WT_PLAN.label("tempo"):"",
    commanderReliance:window.WT_PLAN?WT_PLAN.label("rely"):"",budget:window.WT_PLAN?WT_PLAN.label("budget"):"",
    bracketTarget:window.WT_PLAN?WT_PLAN.label("bracket"):"",playstyle:SLIDER_STYLES.has(CFG.style)?"":CFG.style||"",winPreference:CFG.win||""},
  shields:lit().filter(c=>c.r===rankKey("protection")).length,linksOf:c=>active(c.i)&&linky(c)?related(c).length:0};}
const flyIn=c=>new Promise(res=>{if(still||!ready3d){add(c.i,true,true);return res();}autoFly(c,()=>{add(c.i,true,true);res();});});
async function ask(text){
  text=(text||"").trim();if(!text||busy||flying)return;
  dismissCallouts();
  if(typeof comboQuestion==="function"&&comboQuestion(text))return;
  // Asking for cards before Begin starts the build, so whatever he musters lands in a drawn rank.
  if(phase!=="build"){if(phase!=="plan")presentPlan();begin();}
  if(/\b(?:what|which)\b[^?]*\b(?:should|could|would|do|can)\s+(?:i|we)\s+(?:cut|drop|remove|take out|lose)\b|\bweakest\b/i.test(text)){say([{q:text}].concat(weakestReport()));stamp("");return;}
  stopAuto();busy=true;$("ask").classList.add("busy");
  say([{q:text},{think:"Let me look"}]);stamp("");clearHand();clearOpening();ui();
  let plan=null;try{plan=await Professor.interpret(text,ctx());}catch(e){plan=null;}
  if(!plan)plan={say:["I lost my thread. Ask me again?"],ops:[]};
  let after=null;
  try{after=await runPlan(plan,text);}catch(e){if(window.console)console.error(e);say([{q:text},"Something slipped at the table. Undo will put back anything that moved."]);}
  busy=false;$("ask").classList.remove("busy");ui();
  if(after)after();
}
async function runPlan(plan,text){
  const lines=[{q:text}].concat(plan.say||[]),notes=[],adds=[],removes=[],pauses=[],resumes=[],swapsRaw=[],unknown=[];let after=null;
  const idOf=n=>{const c=byName(String(n||""));return c?c.i:-1;},rankOf=n=>rankIndex(n);
  const nameOf=x=>x&&typeof x==="object"?String(x.name||""):String(x||""),metaOf=x=>x&&typeof x==="object"?x:null;
  const want=x=>{const n=nameOf(x),i=idOf(n);if(i>=0)adds.push(i);else if(n)unknown.push({name:n,meta:metaOf(x)});};
  for(const op of plan.ops){
    if(op.op==="undo"){return ()=>undo();}
    else if(op.op==="test"){const id={hand:"tHand",wipe:"tWipe",commander:"tCmd"}[op.which];if(id)after=()=>$(id).click();}
    else if(op.op==="auto"){const r=op.rank?rankOf(op.rank):-1;after=()=>runAuto(r);}
    else if(op.op==="focus"){const r=rankOf(op.rank);if(r>=0){focus=r;seed=0;fork=null;swapOut=null;}}
    else if(op.op==="select"){const i=idOf(op.card);if(i>=0)after=deck.has(i)?()=>select(i):()=>{showInspect(C[i]);readout(C[i]);};}
    else if(op.op==="alternatives"){const i=idOf(op.card);if(i>=0&&deck.has(i))after=()=>showAlternatives(i);}
    else if(op.op==="add")(op.cards||[]).forEach(want);
    else if(op.op==="remove")(op.cards||[]).forEach(n=>{const i=idOf(n);if(i>=0&&deck.has(i))removes.push(i);});
    else if(op.op==="pause")(op.cards||[]).forEach(n=>{const i=idOf(n);if(i>=0&&deck.has(i)&&!paused.has(i))pauses.push(i);});
    else if(op.op==="resume")(op.cards||[]).forEach(n=>{const i=idOf(n);if(i>=0&&paused.has(i))resumes.push(i);});
    else if(op.op==="swap"){const n=nameOf(op.in);swapsRaw.push([nameOf(op.out),n]);if(n&&idOf(n)<0)unknown.push({name:n,meta:metaOf(op.in),swap:true});}
    else if(op.op==="search"){
      const lim=Math.max(1,Math.min(12,op.limit||6)),what=op.what||"cards";let res=null,named=null;
      if(op.phrase&&/ /.test(op.phrase))named=await scryNamed(op.phrase);
      if(!named){res=await scrySearch(String(op.query||""),lim);if(res&&!res.cards.length&&op.phrase)named=await scryNamed(op.phrase);}
      if(named){
        if(!legal(named))notes.push(named.name+" is "+colourWords(named)+(named.legalities&&named.legalities.commander!=="legal"?" and not legal in Commander":"")+". "+CMDN+" only commands "+IDENTITY_WORDS+", so it cannot join this army.");
        else{const c=adopt(named);if(deck.has(c.i))notes.push(c.name+" is already on the table.");else{adds.push(c.i);notes.push(c.name+": "+c.why);}}
        continue;
      }
      if(res===null){(op.local||[]).forEach(want);
        notes.push((op.local||[]).length?"I cannot reach the card catalogue from here, so these come from the cards on hand.":"I cannot reach the card catalogue from here, and none of the cards on hand are "+what+".");}
      else if(!res.cards.length)notes.push(CMDN+" is "+IDENTITY_WORDS+". No "+what+" in those colours are legal in Commander.");
      else{const got=res.cards.filter(legal).map(adopt).filter(c=>!deck.has(c.i));got.forEach(c=>adds.push(c.i));
        notes.push(res.total>res.cards.length?CMDN+"'s colours allow "+res.total+" "+what+". These are the "+got.length+" most played.":"Only "+res.total+" "+what+" fit these colours, and here "+(res.total===1?"it is.":"they all are."));}
    }
  }
  if(unknown.length){
    const got=await scryNames(unknown.map(u=>u.name));let fromMemory=0;const lost=[];
    unknown.forEach(u=>{const n=u.name,d=got&&got.find(x=>x.name.split(" // ")[0].toLowerCase()===n.toLowerCase());let c=null;
      if(!got){if(u.meta&&u.meta.mv!=null&&inIdentity(u.meta.colors)){c=adoptModel(u.meta);fromMemory++;}else if(u.meta)notes.push(n+" is outside "+CMDN+"'s colours, so I left it out.");else lost.push(n);}
      else if(!d)notes.push("I do not know a card called "+n+".");
      else if(!legal(d))notes.push(d.name+" is "+colourWords(d)+(d.legalities&&d.legalities.commander!=="legal"?" and not legal in Commander":"")+", so it cannot join "+CMDN+"'s army.");
      else{const fresh=!byName(d.name.split(" // ")[0]);c=adopt(d);if(fresh&&u.meta)applyMeta(c,u.meta);}
      if(c&&!u.swap)adds.push(c.i);});
    if(lost.length)notes.push("I cannot reach the card catalogue to look up "+lost.slice(0,3).join(", ")+".");
    if(fromMemory)notes.push("The card catalogue is out of reach here, so "+(fromMemory===1?"this card is":"these "+fromMemory+" cards are")+" from memory and drawn without art.");
  }
  const swaps=swapsRaw.map(s=>[idOf(s[0]),idOf(s[1])]).filter(s=>s[0]>=0&&deck.has(s[0])&&s[1]>=0&&!deck.has(s[1]));
  let addList=[...new Set(adds)].filter(i=>!deck.has(i)&&!swaps.some(s=>s[1]===i));
  if(plan.replace){ // new cards take the place of the least important card doing the same job, so the deck stays its size
    const taken=new Set(removes.concat(swaps.map(s=>s[0]))),incoming=new Set(addList),room={},rest=[];
    addList.forEach(i=>{const r=C[i].r;if(room[r]==null)room[r]=Math.max(0,R[r].t-order.filter(k=>C[k].r===r&&!removes.includes(k)).length);
      if(room[r]>0){room[r]--;rest.push(i);return;}
      const v=order.filter(k=>C[k].r===r&&!taken.has(k)&&!incoming.has(k)).sort((a,b)=>"wys".indexOf(C[a].tag)-"wys".indexOf(C[b].tag)||(paused.has(b)-paused.has(a))||C[b].mv-C[a].mv)[0];
      if(v==null){rest.push(i);return;}taken.add(v);swaps.push([v,i]);});
    addList=rest;
  }
  const swapNames=swaps.slice(0,3).map(s=>C[s[1]].name+" for "+C[s[0]].name);
  const changes=addList.length+removes.length+pauses.length+resumes.length+swaps.length;
  if(!changes){say(lines.concat(notes));stamp("");return after;}
  if(plan.whatIf){if(!whatIf)whatIf={snap:snapshot(),before:stats(),title:plan.title||"A change of plan"};else whatIf.title=plan.title||whatIf.title;}else snap();
  sel=null;swapOut=null;fork=null;showInspect(null);selUI();wiUI();
  for(const i of removes){remove(i,true);wiUI();await wait(110);}
  for(const i of pauses){togglePause(i,true);await wait(90);}
  for(const i of resumes){togglePause(i,true);await wait(90);}
  for(const s of swaps){swapOut=s[0];await flyIn(C[s[1]]);wiUI();await wait(120);}
  for(const i of addList){if(deck.has(i))continue;await flyIn(C[i]);wiUI();await wait(80);}
  if(lines.length===1&&swaps.length)lines.push("I swapped in "+plural(swaps.length,"card")+": "+swapNames.join(", ")+(swaps.length>3?" and "+(swaps.length-3)+" more.":"."));
  else if(lines.length===1&&addList.length)lines.push("I mustered "+plural(addList.length,"card")+": "+addList.slice(0,3).map(i=>C[i].name).join(", ")+(addList.length>3?" and "+(addList.length-3)+" more.":"."));
  notes.forEach(n=>lines.push(n));
  if(whatIf){const b=whatIf.before,st=stats();lines.push({t:"Engine score "+b.score.toLocaleString()+" → "+st.score.toLocaleString()+", average mana value "+b.avg.toFixed(1)+" → "+st.avg.toFixed(1)+". Keep it, or put it back.",syn:1});}
  else checkDisc(lines);
  say(lines);stamp(whatIf?"What if":"Done");
  return after;
}

/* wiring */
$("selAlt").onclick=()=>showAlternatives(sel);
$("selPause").onclick=()=>{if(sel!=null&&!busy)togglePause(sel);};
$("selDel").onclick=()=>{if(sel!=null&&!busy){stopAuto();remove(sel);}};
$("selClose").onclick=()=>select(null);
$("wiKeep").onclick=keepWhatIf;$("wiBack").onclick=revertWhatIf;
$("copyList").onclick=copyList;
$("startOver").onclick=()=>{if(busy)return;whatIf=null;past=[];found.clear();forksDone.clear();cname="";$("cname").value="";restore({order:[],paused:[],focus:0});say(["A clean table. "+CMDN+" stands alone again."]);stamp("");};
$("soundOn").onchange=e=>{soundOn=e.target.checked;if(soundOn)clack(200);};
document.querySelectorAll("[data-view]").forEach(b=>{b.onclick=()=>setView(b.dataset.view);});
$("quality").value=localStorage.getItem("wartable.quality")||"auto";
$("quality").onchange=e=>{const v=e.target.value;if(v==="auto"){localStorage.removeItem("wartable.quality");applyQuality("high");autoQuality();}else{localStorage.setItem("wartable.quality",v);applyQuality(v);}};
$("ask").addEventListener("submit",e=>{e.preventDefault();const v=$("askIn").value;$("askIn").value="";ask(v);});
const themeHook=(CMD.hooks||[])[0];
["What is this deck missing?",themeHook?"What if we went all in on "+hookWord(themeHook)+"?":"What if we added all the Dragons?","Lower my curve","Make it more budget friendly","Bench everything over 6 mana","Deal me an opening hand"].forEach(q=>{
  const b=el("button","",q);b.type="button";b.onclick=()=>ask(q);$("askChips").appendChild(b);});
/* ----- the overlays: drawers, the hand, and one key to clear them all ----- */
function openDrawer(id){
  if(id&&$(id).hidden)closeOverlays("drawer");
  document.querySelectorAll(".drawer").forEach(d=>{d.hidden=!(d.id===id&&d.hidden);});
  document.querySelectorAll("[data-drawer]").forEach(b=>b.setAttribute("aria-expanded",String(!$(b.dataset.drawer).hidden)));
}
const anyDrawer=()=>[...document.querySelectorAll(".drawer")].some(d=>!d.hidden);
document.querySelectorAll("[data-drawer]").forEach(b=>{b.onclick=()=>openDrawer(b.dataset.drawer);});
/* The icon buttons keep their picture; their names say what a press would do now. */
const nameButton=(id,label,key)=>{const b=$(id);b.setAttribute("aria-label",label);b.title=label+" ("+key+")";};
function tuckHand(on){handTucked=on==null?!handTucked:on;$("handTab").setAttribute("aria-pressed",String(handTucked));nameButton("handTab",handTucked?"Show the hand":"Tuck the hand","H");}
function bare(on){const b=document.body.classList.toggle("bare",on);$("hudTab").setAttribute("aria-pressed",String(b));nameButton("hudTab",b?"Show panels":"Hide panels","U");dockInspect();}
$("handTab").onclick=()=>tuckHand();
$("hudTab").onclick=()=>bare();
$("homeView").onclick=()=>{touchedCam();homeView();};
["profPanel","planBox","ranksPanel"].forEach(id=>$(id).addEventListener("toggle",dockInspect));
/* The right column folds to two small tabs; the combos list takes its place on the right edge while it is open. */
function syncRight(){
  const rc=document.querySelector(".right-col");rc.classList.toggle("folded",!$("planBox").open&&!$("ranksPanel").open);
  const cb=$("comboBox");document.body.classList.toggle("combos-open",cb.open);
  // The chip's backdrop blur makes it the containing block, so the docked list is placed relative to the chip.
  if(cb.open){const b=cb.querySelector(".meter-body"),m=cb.getBoundingClientRect(),W=window.innerWidth,H=window.innerHeight,w=b.offsetWidth;
    const top=document.querySelector(".hud-top").getBoundingClientRect().bottom+8;
    Object.assign(b.style,{left:(W-12-w-m.left)+"px",right:"auto",top:(top-m.top)+"px",maxHeight:(H-top-70)+"px"});}
}
/* Whenever a panel opens or folds, the camera re-frames so the whole map (or the area in close-up) sits in the free part of the window. */
let reframeT=null;
function reframe(){
  syncRight();owCache=null;clearTimeout(reframeT);
  reframeT=setTimeout(()=>{owCache=null;measureHud();if(!ready3d||cine||(typeof boxBusy!=="undefined"&&boxBusy)||phase==="study"||phase==="setup")return;
    if(view==="rank")flyToRank(viewRank);else if(!pickCamUntil)homeView();},60);
}
["profPanel","planBox","ranksPanel","comboBox"].forEach(id=>$(id).addEventListener("toggle",reframe));
/* The commander's name is never truncated: the type shrinks until it fits, and only then does the name wrap. */
function fitTitle(){
  const h=$("cmdH"),box=h.parentElement,name=$("cmdTitle"),em=h.querySelector("em");h.classList.remove("wrap");h.style.fontSize="";
  // "at the war table" shows whole or not at all; a clipped "a…" reads as a cut-off name.
  em.style.display="";if(em.scrollWidth>em.clientWidth+1)em.style.display="none";
  let f=parseFloat(getComputedStyle(h).fontSize)||22;const room=()=>box.clientWidth-24;
  while(name.offsetWidth>room()&&f>16){f-=1;h.style.fontSize=f+"px";}
  if(name.offsetWidth>room())h.classList.add("wrap");
}
window.addEventListener("resize",()=>{fitTitle();reframe();});

/* Escape closes whatever is open, one thing per press: a top-bar popover or the docked combos, a drawer, the key, the
   callouts, the area panels on the right. The deck card closes itself (lodge.js). */
function closeTop(){
  if(!$("deckCardWrap").hidden)return true;
  const m=document.querySelector("details.meter[open]");if(m){m.open=false;return true;}
  if(anyDrawer()){openDrawer(null);return true;}
  if(!$("readKey").hidden){showKey(false);return true;}
  if(callout){dismissCallouts();return true;}
  if(phase==="build"&&($("ranksPanel").open||$("planBox").open)){$("ranksPanel").open=false;$("planBox").open=false;return true;}
  return false;
}
const CAM_KEYS=new Set(["w","a","s","d","q","e","arrowup","arrowdown","arrowleft","arrowright","+","=","-","_"]);
document.addEventListener("keydown",e=>{
  if(window.WT_MODE==="walk")return;
  const tag=e.target&&e.target.tagName||"",key=e.key.toLowerCase();
  if(/INPUT|TEXTAREA|SELECT/.test(tag)){if(e.key==="Escape"){e.target.blur();closeTop();}return;}
  if((e.ctrlKey||e.metaKey)&&key==="z"){e.preventDefault();undo();return;}
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==="/"){e.preventDefault();$("askIn").focus();return;}
  if(e.key==="Escape"&&closeTop())return;
  if(phase==="study"){if(e.key==="Escape")presentPlan();return;}
  if(CAM_KEYS.has(key)&&!(tag==="BUTTON"&&/arrow/.test(key))){e.preventDefault();keysDown.add(key);return;}
  if(e.key==="Home"){e.preventDefault();touchedCam();homeView();return;}
  if(key==="h"){tuckHand();return;}
  if(key==="u"){bare();return;}
  if(key==="l"){nextLens();return;}
  if(e.key==="1"){touchedCam();setView("war");return;}
  if(e.key==="2"){touchedCam();setView("rank",focus);return;}
  if(e.key==="Escape"){if(swapOut!=null){swapOut=null;say(["Staying with what you have."]);ui();}else if(sel!=null)select(null);else if(view==="rank")setView("war");return;}
  if(sel==null||busy||tag==="BUTTON")return;
  if(e.key==="Delete"||e.key==="Backspace"){e.preventDefault();stopAuto();remove(sel);}
  else if(key==="p")togglePause(sel);
  else if(key==="f")showAlternatives(sel);
});
document.addEventListener("keyup",e=>{keysDown.delete(e.key.toLowerCase());});
window.addEventListener("blur",()=>keysDown.clear());

/* ----- the plan: sliders set the rank sizes and the land count ----- */
function replan(){
  const was=R.map(g=>g.on);
  planNow=planFor(PLAN_S(),availOf);target=PLAN_S().bracket;
  R.forEach((g,i)=>{g.t=planNow.t[i];});
  const landsMoved=LANDS!==planNow.lands;LANDS=planNow.lands;TOTAL=R.reduce((a,g)=>a+g.t,0);
  layout();
  // A rank that joins the plan draws itself in; one that leaves is simply gone (its picked cards keep it on the map).
  R.forEach((g,i)=>{if(g.on&&!was[i]&&(phase==="plan"||phase==="build")&&!still){rv[i]=0;tween(420,k=>{rv[i]=ease(k);mapDirty=true;});}});
  if(!R[focus]||!R[focus].on||R[focus].t===0){const nx=R.findIndex((g,i)=>g.on&&count(i)<g.t);focus=nx>=0?nx:Math.max(0,R.findIndex(g=>g.on));}
  if(landsMoved&&campG&&phase!=="setup"&&phase!=="study")buildCamp(tpl.stone);
  $("landN").textContent=LANDS;$("litT").textContent=TOTAL;
  if(phase==="plan"||phase==="build")$("cmdSub").textContent=typeof planLine==="function"?planLine():planSentence(planNow);
}
window.WT_onPlan=(key,before)=>{
  const Pb=planNow;replan();
  if(phase==="plan"||phase==="build"){
    const line=planDiff(before,PLAN_S(),Pb,planNow,key,standing);
    say([line]);stamp("");
    if(phase==="plan")showStudyLine(line);
  }
  ui();
};

/* ----- the commander's card on the Plinth's easel; the study lights up the part being read ----- */
const EASEL={pos:CMDP.clone().add(new THREE.Vector3(.011,.905,-.11)),tilt:-.245,w:.3,h:.42};
let cmdCard=null,studyTex=null,studyImg=null,hi=null,hiK=0,studyTimer=null,plinthFlag=null;
function easelGeo(){
  const w=EASEL.w,h=EASEL.h,r=.018,s=new THREE.Shape();
  s.moveTo(-w/2+r,-h/2);s.lineTo(w/2-r,-h/2);s.quadraticCurveTo(w/2,-h/2,w/2,-h/2+r);s.lineTo(w/2,h/2-r);s.quadraticCurveTo(w/2,h/2,w/2-r,h/2);
  s.lineTo(-w/2+r,h/2);s.quadraticCurveTo(-w/2,h/2,-w/2,h/2-r);s.lineTo(-w/2,-h/2+r);s.quadraticCurveTo(-w/2,-h/2,-w/2+r,-h/2);
  const g=new THREE.ExtrudeGeometry(s,{depth:.006,bevelEnabled:false,curveSegments:5}),p=g.attributes.position,uv=g.attributes.uv;
  for(let k=0;k<p.count;k++)uv.setXY(k,(p.getX(k)+w/2)/w,(p.getY(k)+h/2)/h);
  return g;
}
function paintStudy(){
  if(!studyTex)return;const cv=studyTex.image,x=cv.getContext("2d"),W=cv.width,H=cv.height;
  x.clearRect(0,0,W,H);
  if(studyImg)x.drawImage(studyImg,0,0,W,H);else{x.save();x.scale(W/512,H/716);drawCard(x,512,716,CMD);x.restore();}
  if(hi&&hiK>0){const a=hi[0]*W,b=hi[1]*H,w=(hi[2]-hi[0])*W,h=(hi[3]-hi[1])*H;
    x.save();x.globalAlpha=hiK;x.fillStyle="rgba(4,6,12,.72)";x.beginPath();x.rect(0,0,W,H);rrPath(x,a,b,w,h,12);x.fill("evenodd");
    x.fillStyle="rgba(255,214,120,.1)";rr(x,a,b,w,h,12);x.fill();
    x.lineWidth=9;x.strokeStyle="#ffd66e";x.shadowColor="rgba(255,196,80,1)";x.shadowBlur=30;rr(x,a,b,w,h,12);x.stroke();x.stroke();x.restore();}
  studyTex.needsUpdate=true;
}
function buildEasel(){
  studyTex=canvasTex(672,936,()=>{});studyTex.anisotropy=maxAniso;paintStudy();
  const im=new Image();im.crossOrigin="anonymous";im.onload=()=>{studyImg=im;paintStudy();};
  im.src=(CMD.study&&CMD.study.img)||imgSize(CMD.img,"large")||"";
  cmdCard=new THREE.Mesh(easelGeo(),[new THREE.MeshBasicMaterial({map:studyTex,toneMapped:false}),cardEdgeMat()]);
  cmdCard.position.copy(EASEL.pos);cmdCard.rotation.x=EASEL.tilt;cmdCard.castShadow=true;cmdCard.userData.card=CMD;scene.add(cmdCard);
}
/* Step 1: the commander's card is set on the easel. */
function placeCommander(){
  if(!cmdCard||still)return;const y0=EASEL.pos.y+1.6;
  cmdCard.position.y=y0;tween(700,k=>{const e=bounce(k);cmdCard.position.y=y0+(EASEL.pos.y-y0)*e;cmdCard.rotation.y=(1-ease(k))*Math.PI*2;},()=>clack(150));
}
function moveHighlight(box){
  const from=hi&&hiK>0?hi.slice():null;
  if(still||!from){hi=box;hiK=0;tween(260,k=>{hiK=k;paintStudy();});if(still){hiK=1;paintStudy();}return;}
  tween(320,k=>{const e=easeIO(k);hi=from.map((v,i)=>v+(box[i]-v)*e);paintStudy();});
}
function showStudyLine(text){
  const p=$("studyLine");p.classList.remove("show");void p.offsetWidth;p.textContent=text;p.classList.add("show");
}
function studied(){try{return JSON.parse(localStorage.getItem("wartable.studied")||"[]");}catch(e){return [];}}
/* Step 3: about eight seconds. The camera pushes in and he reads the card one line at a time. */
function runStudy(){
  if(phase!=="setup")return;
  phase="study";setView("study");stopAuto();clearHand();
  const lines=studyLines(),box=$("study"),dots=$("studyDots");
  box.hidden=false;box.classList.remove("plan");$("studyHead").textContent="The Professor studies "+CMDN;
  $("studyBegin").hidden=true;$("studySkip").hidden=false;$("studyLine").textContent="";$("studyLine").classList.remove("show");
  dots.textContent="";lines.forEach(()=>dots.appendChild(el("li")));
  $("planActs").hidden=true;
  const said=[];say([]);
  try{const s=studied();if(!s.includes(CMD.name)){s.push(CMD.name);localStorage.setItem("wartable.studied",JSON.stringify(s.slice(-60)));}}catch(e){}
  let k=0;
  const step=()=>{
    if(phase!=="study")return;
    if(k>=lines.length){presentPlan();return;}
    const l=lines[k];[...dots.children].forEach((d,j)=>d.className=j<k?"done":j===k?"on":"");k++;
    showStudyLine(l.t);moveHighlight(l.box);said.push(l.t);say(said.slice(-4));
    studyTimer=setTimeout(step,still?Math.max(1800,l.ms):l.ms);
  };
  studyTimer=setTimeout(step,still?0:650);
  ui();
}
/* Step 4: the camera pulls back, the ranks draw themselves on at their planned sizes, and he gives the plan. */
function presentPlan(){
  if(phase==="build")return;
  // The side panels come back with the plan, so the whole-table view is framed against them, not the empty study screen.
  clearTimeout(studyTimer);phase="plan";document.body.dataset.phase=phase;owCache=null;setView("war");
  if(hi){tween(300,k=>{hiK=1-k;paintStudy();},()=>{hi=null;});}
  replan();
  const shown=R.map((g,i)=>i).filter(i=>R[i].on).sort((a,b)=>LAYOUT_ORDER.indexOf(R[a].key)-LAYOUT_ORDER.indexOf(R[b].key));
  R.forEach((g,i)=>{rv[i]=still?1:0;});
  if(!still)shown.forEach((i,k)=>tween(380,u=>{rv[i]=ease(u);mapDirty=true;},()=>clack(120+k*12),250+k*190));
  if(campG){campG.visible=true;buildCamp(tpl.stone);}
  const sentence=planSentence(planNow),box=$("study");
  box.hidden=false;box.classList.add("plan");$("studyHead").textContent="The battle plan";$("studyDots").textContent="";
  $("studySkip").hidden=true;$("studyBegin").hidden=false;showStudyLine(sentence);
  $("planActs").hidden=true;
  say([sentence,"Move any slider and the areas follow. Press Begin when the plan looks right."]);stamp("");
  ui();
  setTimeout(()=>{if(phase==="plan")$("studyBegin").focus({preventScroll:true});},still?0:250+shown.length*190);
}
/* Step 6: act 1, the core. */
function begin(){
  if(phase!=="plan")return;
  phase="build";begun=true;$("study").hidden=true;$("planBox").open=false;$("ranksPanel").open=false;
  const eng=rankKey("engine");focus=eng>=0&&R[eng].on?eng:Math.max(0,R.findIndex((g,i)=>g.on&&count(i)<g.t));seed=0;
  say(["Act 1, the core: the "+R[focus].n.toLowerCase()+" cards make "+CMDN+"'s plan work. Pick one of the three, or ask me for anything."]);stamp("");
  ui();
  // The plan panel folds away, so the whole table is framed again against the panels as they now stand.
  if(ready3d)setTimeout(()=>{owCache=null;homeView();},80);
}
window.WT_start=mode=>{if(!ready3d){window.WT_PENDING=mode;return;}if(mode==="study")runStudy();else if(phase==="study"||phase==="setup")presentPlan();};
$("studySkip").onclick=()=>presentPlan();
$("studyBegin").onclick=()=>begin();

/* ----- boot 3D ----- */
let ready3d=false;
function size(){const w=stage.clientWidth,h=stage.clientHeight;if(!renderer)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
  if(uiCam){uiCam.aspect=camera.aspect;uiCam.updateProjectionMatrix();}
  if(composer){composer.setPixelRatio(renderer.getPixelRatio());composer.setSize(w,h);}}
function load(name){return new Promise(res=>{
  const embedded=()=>{try{const b=atob((window.MODELS||{})[name]||"");if(!b.length)return res(null);const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);new THREE.GLTFLoader().parse(u.buffer,"",g=>res(g.scene),()=>res(null));}catch(e){res(null);}};
  if(window.MODELS&&window.MODELS[name])return embedded();
  try{new THREE.GLTFLoader().load("/war-table/models/"+name+".glb",g=>res(g.scene),undefined,()=>res(null));}catch(e){res(null);}});}
/* ----- views, lighting quality, the camp ----- */
let view="war",viewRank=0,uiScene=null,uiCam=null,keyLight=null,composer=null,bokeh=null,bloom=null,finalPass=null,flame=null,campG=null;
const camLook=new THREE.Vector3(0,0,2.75);
/* The composer renders to a linear target; this last pass does the filmic curve and gamma, a warm grade, a vignette and a little grain. */
const GradeShader={uniforms:{tDiffuse:{value:null},time:{value:0}},
  vertexShader:"varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
  fragmentShader:"uniform sampler2D tDiffuse;uniform float time;varying vec2 vUv;"+
    "vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}"+
    "void main(){vec3 c=aces(texture2D(tDiffuse,vUv).rgb);c=pow(c,vec3(1./2.2));c=mix(c,c*vec3(1.05,1.,.93),.5);"+
    "vec2 p=vUv-.5;float v=smoothstep(.95,.3,length(p*vec2(1.,1.15)));c*=mix(.72,1.,v);"+
    "float n=fract(sin(dot(vUv*vec2(1733.,917.)+time,vec2(12.9898,78.233)))*43758.5453);c+=(n-.5)*.012;gl_FragColor=vec4(c,1.);}"};
const QUALITY={high:{ratio:2,shadows:2048,dof:true,ao:true},medium:{ratio:1.5,shadows:1024,dof:false,ao:false},low:{ratio:1,shadows:0,dof:false,ao:false}};
let renderPass=null,ssao=null;
/* Which post passes run at this quality: ambient occlusion replaces the plain render pass at high; bloom is off at low. */
function postQuality(){const Q=QUALITY[quality];
  if(ssao){ssao.enabled=!!Q.ao;if(renderPass)renderPass.enabled=!Q.ao;}
  if(bloom)bloom.enabled=quality!=="low";}
function applyQuality(q){
  quality=QUALITY[q]?q:"high";const Q=QUALITY[quality];
  if(!renderer)return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,Q.ratio));size();
  renderer.shadowMap.enabled=Q.shadows>0;
  if(keyLight){keyLight.castShadow=Q.shadows>0;if(Q.shadows&&keyLight.shadow.mapSize.x!==Q.shadows){keyLight.shadow.mapSize.set(Q.shadows,Q.shadows);if(keyLight.shadow.map){keyLight.shadow.map.dispose();keyLight.shadow.map=null;}}}
  pieces.forEach(P=>{P.card.castShadow=Q.shadows>0;});
  postQuality();
  scene.traverse(o=>{if(o.material)[].concat(o.material).forEach(m=>{m.needsUpdate=true;});});
  const sel=$("quality");if(sel&&sel.value!=="auto")sel.value=quality;
}
/* Pick the default quality from a quick frame-rate check after the table is set. */
function autoQuality(){
  if(localStorage.getItem("wartable.quality"))return;
  const steps=["high","medium","low"];let k=0,frames=[],last=0;
  const probe=t=>{if(last)frames.push(t-last);last=t;
    if(frames.length<90){requestAnimationFrame(probe);return;}
    const ms=frames.slice(20).sort((a,b)=>a-b)[Math.floor((frames.length-20)/2)];
    if(ms>21&&k<2){k++;applyQuality(steps[k]);frames=[];last=0;requestAnimationFrame(probe);}};
  requestAnimationFrame(probe);
}
/* Lands in the camp: one stack per land name with its count, one Hearthstone on each. */
function campStacks(){return campLands().map(l=>{const m=l.match(/^(\d+) (.+)$/);return {count:+m[1],name:m[2]};});}
function buildCamp(stoneTpl){
  if(campG)scene.remove(campG);campG=new THREE.Group();campG.visible=phase==="plan"||phase==="build";scene.add(campG);stones.length=0;
  // The stacks stand either side of the camp's colour wheel.
  const stacks=campStacks(),n=stacks.length,half=Math.ceil(n/2),sp=Math.min(.48,4.3/Math.max(1,half)),z=CAMP.z,sc=.82;
  stacks.forEach((s,k)=>{
    const side=k<half?-1:1,j=k<half?k:k-half,x=side*(1.25+j*sp),basic=BASICS.indexOf(s.name),col=basic>=0&&IDENTITY?IDENTITY[basic]:"A";
    const c={i:-100-k,land:true,name:s.name,type:"Land",why:s.count+" in the deck.",col,mv:0,r:0,rel:"",hooks:[]};
    const layers=Math.min(4,s.count);
    for(let q=0;q<layers;q++){const m=new THREE.Mesh(tableCardGeo(),[cardFaceMat(c,tableFace(c,false)),cardEdgeMat()]);
      m.scale.setScalar(sc);m.position.set(x+q*.01,q*TC.t*sc,z-q*.012);m.rotation.y=q%2?.035:-.02;m.receiveShadow=true;m.castShadow=quality!=="low";m.userData.card=c;campG.add(m);}
    if(s.count>1){const t=canvasTex(128,64,(g,W,H)=>{g.fillStyle="rgba(20,16,10,.85)";rr(g,0,0,W,H,14);g.fill();g.fillStyle="#f3e7c6";g.font="700 40px 'Alegreya Sans', sans-serif";g.textAlign="center";g.textBaseline="middle";g.fillText("×"+s.count,W/2,H/2+2);});
      const b=new THREE.Mesh(new THREE.PlaneGeometry(.15,.075),new THREE.MeshBasicMaterial({map:t,transparent:true,toneMapped:false}));b.rotation.x=-Math.PI/2;b.position.set(x+.1,layers*TC.t*sc+.003,z+.17);campG.add(b);}
    if(stoneTpl){const st=stoneTpl.clone(true);st.scale.setScalar(.24);st.position.set(x,layers*TC.t*sc,z+.06);st.rotation.y=(k*1.7)%6.28;st.userData.y0=st.position.y;
      st.traverse(o=>{if(o.isMesh)o.castShadow=true;});campG.add(st);stones.push(st);
      const ring=new THREE.Mesh(new THREE.TorusGeometry(.12,.011,6,24),new THREE.MeshBasicMaterial({color:RING[col],toneMapped:false}));ring.rotation.x=Math.PI/2;ring.position.set(x,layers*TC.t*sc+.006,z+.06);campG.add(ring);}
  });
}
/* ----- the camera: one eased orbit around a point on the table. Presets, flights and the study are only goals;
   the player's input always wins, and the view (war table, close-up) follows from how close the camera is. ----- */
const DEG=Math.PI/180,CAM={t:new THREE.Vector3(0,0,.3),d:18,yaw:0,pitch:46*DEG},GOAL={t:CAM.t.clone(),d:CAM.d,yaw:0,pitch:CAM.pitch};
const LIM={dMin:1.6,dMax:26,pMin:14*DEG,pMax:84*DEG,x:TABLE.x,zMin:TABLE.zBack+.4,zMax:TABLE.zFront-.2};
const NEAR=4.6, MIDDLE=8.6;
let pitchOff=0,lastTouch=-1e9,lastFocus=-1,camFast=false,camMovedAt=-1e9;
const pitchFor=d=>(36+10*Math.min(1,Math.max(0,(d-2.6)/(12.5-2.6))))*DEG;
const clampGoal=()=>{GOAL.d=Math.min(LIM.dMax,Math.max(LIM.dMin,GOAL.d));GOAL.pitch=Math.min(LIM.pMax,Math.max(LIM.pMin,GOAL.pitch));
  GOAL.t.x=Math.min(LIM.x,Math.max(-LIM.x,GOAL.t.x));GOAL.t.z=Math.min(LIM.zMax,Math.max(LIM.zMin,GOAL.t.z));};
/* The part of the window the side panels leave open, so a framed rank is not hidden under them. */
let owCache=null,owAt=0;
function openWidth(){
  const now=performance.now();if(owCache&&now-owAt<300)return owCache;owAt=now;
  const W=window.innerWidth,l=$("profPanel"),r=document.querySelector(".right-col"),cb=$("comboBox");
  if(document.body.classList.contains("bare"))return owCache={frac:1,shift:0};
  // A panel that is hidden (as both are during the study) measures as an empty box at 0,0 and takes no room;
  // folded, the right column is two small tabs in the corner and takes none either. The docked combos list does.
  const lb=l&&l.open?l.getBoundingClientRect():null,rb=r&&!r.classList.contains("folded")?r.getBoundingClientRect():null;
  const cbb=cb&&cb.open?cb.querySelector(".meter-body").getBoundingClientRect():null;
  const left=lb&&lb.width?lb.right:0,right=Math.max(rb&&rb.width?W-rb.left:0,cbb&&cbb.width?W-cbb.left:0);
  const free=Math.max(W*.4,W-left-right-24);return owCache={frac:free/W,shift:(left-right)/2/W};
}
function flyTo(t,d,pitch,yaw,fast){GOAL.t.copy(t);GOAL.d=d;GOAL.pitch=pitch;GOAL.yaw=yaw||0;pitchOff=pitch-pitchFor(d);camFast=!!fast;if(still)snapCam();}
function snapCam(){CAM.t.copy(GOAL.t);CAM.d=GOAL.d;CAM.yaw=GOAL.yaw;CAM.pitch=GOAL.pitch;}
/* The deck is complete: a short sweep across the table from one side to the other, ending on the commander and the deck box. */
function deckSweep(){
  if(!ready3d||cine||phase!=="build"||!done())return;
  pickCamUntil=0;cine=true;
  const box=typeof BOXP!=="undefined"?BOXP:new THREE.Vector3(2.6,0,5.05),ow=openWidth(),halfW=5.4*Math.tan(17*DEG)*camera.aspect;
  const end=new THREE.Vector3((CMDP.x+box.x)/2-ow.shift*2*halfW,0,(CMDP.z+box.z)/2+.1);
  glide({t:new THREE.Vector3(-2.4,0,-1.6),d:11,pitch:36*DEG,yaw:.62},1500,()=>
    glide({t:new THREE.Vector3(2.4,0,-1.2),d:11,pitch:36*DEG,yaw:-.62},1800,()=>
      glide({t:end,d:5.4,pitch:30*DEG,yaw:-.1},1700,()=>{cine=false;})));
}
/* A slow, timed camera move (the return reveal, the deck-complete sweep). Any input from the player ends it where it is. */
let cine=false,glideId=0;
function glide(p,ms,done){
  const id=++glideId,t0=GOAL.t.clone(),d0=GOAL.d,p0=GOAL.pitch,y0=GOAL.yaw,touched=lastTouch;
  if(still){flyTo(p.t,p.d,p.pitch,p.yaw||0);done&&done();return;}
  tween(ms,k=>{if(id!==glideId||lastTouch!==touched)return;const e=easeIO(k);GOAL.t.lerpVectors(t0,p.t,e);GOAL.d=d0+(p.d-d0)*e;GOAL.pitch=p0+(p.pitch-p0)*e;GOAL.yaw=y0+((p.yaw||0)-y0)*e;pitchOff=GOAL.pitch-pitchFor(GOAL.d);camFast=true;},
    ()=>{if(id===glideId&&lastTouch===touched)done&&done();});
}
/* While an area is being filled the camera moves in so the cards being chosen can be read, then eases back out to the whole
   table a few seconds after the last pick. The player's own camera moves always win. */
let pickCamUntil=0;
function followPick(r){
  if(!ready3d||phase!=="build"||cine||!R[r]||!R[r].on||(typeof boxBusy!=="undefined"&&boxBusy))return;
  const now=performance.now();if(!pickCamUntil&&now-lastTouch<4000)return;
  if(!pickCamUntil||view!=="rank"||viewRank!==r)flyToRank(r);
  pickCamUntil=now+(auto!==null?2600:3400);
}
/* The war table: the whole map, as close as it can be while it still fits between the panels, header and dock. */
function homeView(){const p=homePose();flyTo(p.t,p.d,p.pitch,0);}
let HOME_PITCH=46;
function homePose(pitchDeg){
  const W=window.innerWidth,H=window.innerHeight,top=document.body.classList.contains("bare")?10:(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--top"))||96),bottom=H*.95;
  const ow=openWidth(),left=W*(.5+ow.shift-ow.frac/2),right=W*(.5+ow.shift+ow.frac/2),pitch=(pitchDeg||HOME_PITCH)*DEG,cam=camera.clone(),t=new THREE.Vector3();
  // The paper's own corners, a little inside the brass weights, so no part of the map sits under a panel.
  const ix=MAPW/2-.1,zb=MAPZ0+.3,zf=MAPZ0+MAPH-.3;
  const corners=[[-ix,zb],[ix,zb],[-ix,zf],[ix,zf]].map(([x,z])=>new THREE.Vector3(x,0,z)),v=new THREE.Vector3();
  const place=d=>{const half=d*Math.tan(17*DEG)*camera.aspect;t.set(-ow.shift*2*half,0,(TABLE.zBack+TABLE.zFront)/2);
    cam.position.set(t.x,Math.sin(pitch)*d,t.z+Math.cos(pitch)*d);cam.lookAt(t);cam.updateMatrixWorld();};
  // The ask box and the dock sit in the bottom corners; the map's front corners stay clear of them.
  const bare=document.body.classList.contains("bare"),under=bare?[]:["#ask",".dock"].map(s=>document.querySelector(s)).filter(e=>e&&e.offsetWidth).map(e=>e.getBoundingClientRect());
  const fits=d=>{place(d);return corners.every(c=>{v.copy(c).project(cam);const x=(v.x+1)/2*W,y=(1-v.y)/2*H;
    return x>=left&&x<=right&&y>=top&&y<=bottom&&!under.some(b=>x>b.left-8&&x<b.right+8&&y>b.top-8);});};
  let d=9;while(d<LIM.dMax&&!fits(d))d+=.25;place(d);
  return {t:t.clone(),d,pitch};
}
/* Panels sit below the header, however many lines it takes at this width. */
function measureHud(){const top=document.querySelector(".hud-top");if(top)document.documentElement.style.setProperty("--top",Math.round(top.getBoundingClientRect().bottom+8)+"px");}
/* An area framed square on, ring and cards, as wide as the open part of the window allows. */
function rankPose(r){
  const b=rankBox(r),W=b.x1-b.x0+.3,depth=b.z1-b.z0,ow=openWidth();
  // An area wider than the open space is framed at most this far back; its ends may sit under a panel.
  const hf=2*Math.atan(Math.tan(17*DEG)*camera.aspect*ow.frac),d=Math.min(7.5,Math.max(2.6,(W/2)/Math.tan(hf/2)*1.08+depth*.45));
  const halfW=d*Math.tan(17*DEG)*camera.aspect;
  return {t:new THREE.Vector3((b.x0+b.x1)/2-ow.shift*2*halfW,0,(b.z0+b.z1)/2+.15),d,pitch:40*DEG};
}
function flyToRank(r){if(!R[r]||!R[r].on)return;const p=rankPose(r);flyTo(p.t,p.d,p.pitch,0);}
/* Square on to the easel card, filling most of the height, left of centre for the caption. */
function flyToStudy(){
  // On a narrow window the caption runs along the bottom, so the card sits higher and a little smaller.
  const wide=camera.aspect>1.25,c=cmdCard?cmdCard.position:EASEL.pos,hf=Math.tan(17*DEG),d=(EASEL.h/(wide?.7:.62))/(2*hf),side=wide?d*hf*camera.aspect*.42:0;
  flyTo(new THREE.Vector3(c.x+side,c.y+(wide?.02:-d*hf*.22),c.z),d,-EASEL.tilt,0);
}
/* Presets: 1 the war table, 2 the close-up of a rank. */
function setView(v,r){
  dismissCallouts();
  if(v==="rank")flyToRank(r==null?focus:r);else if(v==="study")flyToStudy();else homeView();
  arcKey="";
}
function rankAt(x,z,margin){
  let best=-1,bd=1e9;
  R.forEach((g,i)=>{if(!g.on)return;const b=rankBox(i);
    const dx=Math.max(0,b.x0-x,x-b.x1),dz=Math.max(0,b.z0-z,z-b.z1),dist=Math.hypot(dx,dz);if(dist<=margin&&dist<bd){bd=dist;best=i;}});
  return best;
}
/* Close enough to an area and you are in its close-up: large card images, names on every card, the rest soft.
   How close counts depends on the area: a wide one is framed from further back. */
const nearFor=r=>Math.max(NEAR,rankPose(r).d*1.25);
function syncView(){
  let v="war",r=viewRank;
  if(phase==="study"&&CAM.d<2)v="study";
  else{const k=rankAt(CAM.t.x,CAM.t.z,1.2);if(k>=0&&CAM.d<nearFor(k)){v="rank";r=k;}}
  if(v!==view||(v==="rank"&&r!==viewRank)){
    view=v;viewRank=r;arcKey="";
    if(v==="rank")pieces.forEach(P=>{if(P.c.r===viewRank)setCardFace(P,true);});
    document.querySelectorAll("[data-view]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.view===view)));
  }
}
const touchedCam=()=>{lastTouch=performance.now();camFast=false;pickCamUntil=0;cine=false;};
function applyCam(dt){
  // While building in a close-up, the camera follows the rank being filled, unless the player moved it lately.
  if(focus!==lastFocus){if(lastFocus>=0&&view==="rank"&&phase==="build"&&performance.now()-lastTouch>3000)flyToRank(focus);lastFocus=focus;}
  keyMove(dt);
  const k=still?1:1-Math.pow(camFast?.82:.88,dt/16.7);
  if(CAM.t.distanceTo(GOAL.t)>.01||Math.abs(GOAL.d-CAM.d)>.02||Math.abs(GOAL.yaw-CAM.yaw)>.004||Math.abs(GOAL.pitch-CAM.pitch)>.004)camMovedAt=performance.now();
  CAM.t.lerp(GOAL.t,k);CAM.d+=(GOAL.d-CAM.d)*k;CAM.yaw+=(GOAL.yaw-CAM.yaw)*k;CAM.pitch+=(GOAL.pitch-CAM.pitch)*k;
  const cp=Math.cos(CAM.pitch);
  camera.position.set(CAM.t.x+Math.sin(CAM.yaw)*cp*CAM.d,CAM.t.y+Math.sin(CAM.pitch)*CAM.d,CAM.t.z+Math.cos(CAM.yaw)*cp*CAM.d);
  camLook.copy(CAM.t);
  syncView();
}
/* Where the pointer meets the table top. */
const _plane=new THREE.Plane(new THREE.Vector3(0,1,0),0),_ray=new THREE.Raycaster(),_p=new THREE.Vector2();
function tableAt(cx,cy){const b=renderer.domElement.getBoundingClientRect();_p.set((cx-b.left)/b.width*2-1,-((cy-b.top)/b.height)*2+1);
  _ray.setFromCamera(_p,camera);const out=new THREE.Vector3();return _ray.ray.intersectPlane(_plane,out)&&Math.abs(out.x)<5&&Math.abs(out.z)<5?out:null;}
/* Re-centre the orbit on a point without moving the camera, so the next drag turns around it. */
function pivotOn(p){
  snapCam();const off=camera.position.clone().sub(p),d=off.length();
  CAM.t.copy(p);CAM.d=d;CAM.pitch=Math.asin(Math.min(1,off.y/d));CAM.yaw=Math.atan2(off.x,off.z);
  GOAL.t.copy(p);GOAL.d=d;GOAL.pitch=CAM.pitch;GOAL.yaw=CAM.yaw;
}
function orbitBy(dx,dy){GOAL.yaw-=dx*.005;GOAL.pitch+=dy*.004;clampGoal();pitchOff=GOAL.pitch-pitchFor(GOAL.d);touchedCam();}
function panBy(dx,dy){
  const wpp=2*GOAL.d*Math.tan(17*DEG)/stage.clientHeight,s=Math.sin(GOAL.yaw),c=Math.cos(GOAL.yaw);
  GOAL.t.x+=-dx*wpp*c+dy*wpp*s/Math.max(.35,Math.sin(GOAL.pitch));GOAL.t.z+=dx*wpp*s+dy*wpp*c/Math.max(.35,Math.sin(GOAL.pitch));
  GOAL.t.y+=(0-GOAL.t.y)*.2;clampGoal();touchedCam();
}
/* Zoom toward the point under the cursor; the tilt follows the distance, so zooming in on a rank lands in its close-up. */
function zoomAt(f,cx,cy){
  const d0=GOAL.d;GOAL.d=Math.min(LIM.dMax,Math.max(LIM.dMin,d0*f));const p=cx!=null?tableAt(cx,cy):null;
  if(p)GOAL.t.lerp(p,1-GOAL.d/d0);
  GOAL.pitch=pitchFor(GOAL.d)+pitchOff*(GOAL.d<NEAR?.5:1);clampGoal();touchedCam();
  // Crossing into a rank's range lands on its close-up framing; zooming well back out returns to the whole table.
  const r=rankAt(GOAL.t.x,GOAL.t.z,.8);
  if(f<1&&r>=0){const near=nearFor(r);if(d0>=near&&GOAL.d<near)flyToRank(r);}
  const home=homePose().d*.8;
  if(f>1&&d0<home&&GOAL.d>=home)homeView();
}
/* W A S D and the arrows pan, Q and E turn, + and − zoom; held keys move smoothly every frame. */
const keysDown=new Set();
function keyMove(dt){
  if(!keysDown.size)return;const s=dt/1000,sp=GOAL.d*.45*s,sn=Math.sin(GOAL.yaw),cs=Math.cos(GOAL.yaw);let fx=0,fz=0;
  if(keysDown.has("w")||keysDown.has("arrowup"))fz-=1;if(keysDown.has("s")||keysDown.has("arrowdown"))fz+=1;
  if(keysDown.has("a")||keysDown.has("arrowleft"))fx-=1;if(keysDown.has("d")||keysDown.has("arrowright"))fx+=1;
  if(fx||fz){GOAL.t.x+=(fx*cs+fz*sn)*sp;GOAL.t.z+=(-fx*sn+fz*cs)*sp;}
  if(keysDown.has("q"))GOAL.yaw+=1.5*s;if(keysDown.has("e"))GOAL.yaw-=1.5*s;
  if(keysDown.has("+")||keysDown.has("="))zoomAt(Math.pow(.35,s));if(keysDown.has("-")||keysDown.has("_"))zoomAt(Math.pow(1/.35,s));
  clampGoal();touchedCam();
}
/* Name tags: in the close-up for every card of that rank; from the middle distance for every card big enough on screen to label. */
const tagLayer=el("div","tags"),tagEls=new Map();stage.appendChild(tagLayer);
/* The hovered card's full image, beside the cursor, kept in the open middle between the panels. */
const peekEl=el("img","card-peek");peekEl.alt="";peekEl.hidden=true;document.body.appendChild(peekEl);
const PEEK_W=220,PEEK_H=Math.round(PEEK_W*88/63);
function peek(c){
  const u=c&&c.i>=0&&IMG[c.name];
  if(!u){peekEl.hidden=true;peekEl.removeAttribute("src");return;}
  const src=imgSize(u,"normal");if(peekEl.getAttribute("src")!==src)peekEl.src=src;peekEl.hidden=false;placePeek();
}
/* The free strip of the window between the side panels, below the header. */
function openBounds(){
  const W=window.innerWidth,bare=document.body.classList.contains("bare"),pp=$("profPanel").getBoundingClientRect(),rc=document.querySelector(".right-col").getBoundingClientRect();
  return {lo:!bare&&pp.width?pp.right+10:10,hi:!bare&&rc.width?rc.left-10:W-10,top:(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--top"))||96)};
}
function placePeek(){
  if(peekEl.hidden)return;
  // Just off the cursor, on whichever side has room, level with it; it follows the pointer rather than taking the middle of the map.
  const b=openBounds(),H=window.innerHeight,W=window.innerWidth,s=stage.getBoundingClientRect(),px=s.left+ptr.x,py=s.top+ptr.y;
  // Right of the cursor if it fits before the right panel, else left of it if that clears the Professor; never over a panel.
  let x=px+22+PEEK_W<=b.hi?px+22:px-22-PEEK_W>=b.lo?px-22-PEEK_W:(b.hi-px>px-b.lo?px+22:px-22-PEEK_W);x=Math.max(b.lo,Math.min(b.hi-PEEK_W,x));
  const y=Math.max(b.top,Math.min(H-PEEK_H-12,py-PEEK_H*.3));
  peekEl.style.transform="translate("+Math.round(x)+"px,"+Math.round(y)+"px)";
}
/* Rectangles a floating tag must stay off: every docked panel and any open overlay. */
function panelRects(){
  return [...document.querySelectorAll("#profPanel,.right-col,#ask,.dock,.hud-top,.drawer:not([hidden]),#readKey:not([hidden]),details.meter[open] .meter-body,#callouts:not([hidden]) #callout,.card-peek:not([hidden])")]
    .map(e=>e.getBoundingClientRect()).filter(r=>r.width&&r.height);
}
function updateTags(){
  const near=view==="rank",middle=!near&&CAM.d<MIDDLE&&phase!=="study";
  if(!near&&!middle){tagLayer.style.display="none";return;}
  tagLayer.style.display="";const seen=new Set(),W=stage.clientWidth,H=stage.clientHeight,pr=panelRects();
  // A tag is hidden while its card is under a panel or off screen, so tags never draw over the interface.
  const blocked=(l,t,r,b)=>l<2||r>W-2||t<2||pr.some(q=>l<q.right&&r>q.left&&t<q.bottom&&b>q.top);
  pieces.forEach(P=>{if(near&&P.c.r!==viewRank)return;
    P.card.updateWorldMatrix(true,false);
    _v.set(-TC.w/2,TC.t,-TC.d/2);P.card.localToWorld(_v);_v.project(camera);const x0=(_v.x+1)/2*W,z0=_v.z;
    _v.set(TC.w/2,TC.t,-TC.d/2);P.card.localToWorld(_v);_v.project(camera);const x1=(_v.x+1)/2*W,y=(1-_v.y)/2*H;
    if(z0>1||_v.z>1||(middle&&Math.abs(x1-x0)<46)||y<0||y>H)return;
    const tw=Math.max(56,Math.abs(x1-x0)+6),cx=(x0+x1)/2;if(blocked(cx-tw/2,y-34,cx+tw/2,y))return;
    seen.add(P.c.i);let t=tagEls.get(P.c.i);
    if(!t){t=el("div","tag",P.c.name);tagLayer.appendChild(t);tagEls.set(P.c.i,t);}
    t.style.width=Math.max(56,Math.abs(x1-x0)+6).toFixed(0)+"px";
    t.style.transform="translate("+((x0+x1)/2).toFixed(1)+"px,"+y.toFixed(1)+"px) translate(-50%,-100%)";
    t.classList.toggle("off",paused.has(P.c.i));});
  tagEls.forEach((t,i)=>{if(!seen.has(i)){t.remove();tagEls.delete(i);}});
}
/* ----- real-world assets: photographed textures, an interior HDR and scanned models, served from /war-table/assets.
   Every file and its licence is listed in /war-table/CREDITS.md. Nothing on the table is painted in code or built from primitives. ----- */
const ASSET_DIR="/war-table/assets/";
const TEXI={};
const assetImg=f=>new Promise(res=>{const im=new Image();im.onload=()=>res(im);im.onerror=()=>res(null);im.src=ASSET_DIR+f;});
async function assetBuf(f){try{const r=await fetch(ASSET_DIR+f);return r.ok?await r.arrayBuffer():null;}catch(e){return null;}}
/* Geometry in the room, cave and owner's models is meshopt-compressed; the decoder is a small vendor script. */
const gltfLoader=()=>{const L=new THREE.GLTFLoader();if(window.MeshoptDecoder)L.setMeshoptDecoder(window.MeshoptDecoder);return L;};
function parseGlb(buf){return new Promise(res=>{try{gltfLoader().parse(buf,"",g=>res(g.scene),()=>res(null));}catch(e){res(null);}});}
let deskMesh=null,deskMat=null,roomWalls=null;
const PROPS=[];
const assetGlb=async f=>{const b=await assetBuf(f);return b?parseGlb(b):null;};
function imgTex(im,srgb,rx,ry){if(!im)return null;const t=new THREE.Texture(im);t.encoding=srgb?THREE.sRGBEncoding:THREE.LinearEncoding;t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.repeat.set(rx||1,ry||1);t.anisotropy=maxAniso;t.needsUpdate=true;return t;}
/* The room: a photographed lounge at night (fireplace glow, amber lamps, deep shadow). It lights the brass and the models
   softly, dimmed well below the lamp on the map, and it is projected onto the walls and floor of a room around the desk, so
   the camera looking down past the table sees floor and the lower walls, out of focus, instead of a sky at infinity. The
   photo is turned so the fire sits behind the table. */
const ROOM={w:46,back:-19,front:34,floor:-7.5,ceil:24,eye:new THREE.Vector3(0,0,-2),gain:2,fireU:.14};
function roomLight(buf){
  if(!buf||!THREE.RGBELoader)return null;
  try{const h=new THREE.RGBELoader().setDataType(THREE.FloatType).parse(buf),W=h.width,H=h.height,src=h.data;
    // The brightest column below the horizon is the fire; roll the image so it sits left of the camera's view past the table
    // (straight down -z is u=.25), with the lamplit walls beside it.
    let best=0,bx=0;for(let x=0;x<W;x++){let s=0;for(let y=Math.floor(H*.5);y<Math.floor(H*.72);y++){const i=(y*W+x)*4;s+=src[i]+src[i+1];}if(s>best){best=s;bx=x;}}
    const shift=(Math.round(W*ROOM.fireU)-bx+W)%W,d=new Float32Array(src.length);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4,j=(y*W+(x+shift)%W)*4;d[j]=src[i];d[j+1]=src[i+1];d[j+2]=src[i+2];d[j+3]=1;}
    // Reflections and fill: dim, so the lamp on the map leads.
    const e=d.slice();for(let i=0;i<e.length;i+=4){e[i]*=.3;e[i+1]*=.3;e[i+2]*=.3*.9;}
    const dt=new THREE.DataTexture(e,W,H,THREE.RGBAFormat,THREE.FloatType);dt.mapping=THREE.EquirectangularReflectionMapping;
    dt.encoding=THREE.LinearEncoding;dt.minFilter=dt.magFilter=THREE.LinearFilter;dt.flipY=true;dt.needsUpdate=true;
    const pm=new THREE.PMREMGenerator(renderer),env=pm.fromEquirectangular(dt).texture;pm.dispose();dt.dispose();
    // The walls: tone-mapped to an 8-bit image and blurred, since they are only ever seen out of focus behind the table.
    const cv=document.createElement("canvas");cv.width=W;cv.height=H;const cx=cv.getContext("2d"),img=cx.createImageData(W,H);
    for(let i=0;i<d.length;i+=4)for(let c=0;c<3;c++){const v=d[i+c]*ROOM.gain;img.data[i+c]=Math.round(255*Math.pow(v/(1+v),1/2.2));}
    for(let i=3;i<img.data.length;i+=4)img.data[i]=255;cx.putImageData(img,0,0);
    const bl=document.createElement("canvas");bl.width=W;bl.height=H;const bx2=bl.getContext("2d");bx2.filter="blur("+Math.max(2,W/220)+"px)";bx2.drawImage(cv,0,0);
    const tex=new THREE.CanvasTexture(bl);tex.encoding=THREE.sRGBEncoding;tex.wrapS=THREE.RepeatWrapping;
    const geo=new THREE.BoxGeometry(ROOM.w*2,ROOM.ceil-ROOM.floor,ROOM.front-ROOM.back);geo.translate(0,(ROOM.ceil+ROOM.floor)/2,(ROOM.front+ROOM.back)/2);
    const walls=new THREE.Mesh(geo,new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,fog:false,
      uniforms:{map:{value:tex},eye:{value:ROOM.eye}},
      vertexShader:"varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.0);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}",
      fragmentShader:"uniform sampler2D map;uniform vec3 eye;varying vec3 vW;"+
        "void main(){vec3 d=normalize(vW-eye);vec2 uv=vec2(atan(d.z,d.x)*0.15915494+0.5,asin(clamp(d.y,-1.0,1.0))*0.31830989+0.5);"+
        "vec3 c=texture2D(map,uv).rgb;c=pow(c,vec3(2.2));gl_FragColor=vec4(c,1.0);}"}));
    walls.renderOrder=-100;walls.frustumCulled=false;
    return {env,walls};
  }catch(e){if(window.console)console.warn("War Table: room light",e);return null;}
}
async function boot3d(){
  try{renderer=new THREE.WebGLRenderer({antialias:true});}catch(e){$("loading").textContent="This browser could not start 3D. The buttons on the right still work.";return;}
  // The composer's last pass does the tone curve, so the renderer itself writes linear colour.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));renderer.outputEncoding=THREE.sRGBEncoding;renderer.setClearColor(0x050608);
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;maxAniso=renderer.capabilities.getMaxAnisotropy();
  stage.insertBefore(renderer.domElement,stage.firstChild);
  scene=new THREE.Scene();scene.background=new THREE.Color(0x050608);scene.fog=new THREE.FogExp2(0x070605,.016);
  camera=new THREE.PerspectiveCamera(34,1.5,.1,90);camera.position.set(0,13,13.6);camera.lookAt(0,0,0);scene.add(camera);
  // The hand, the inspected card and their plates live in their own unlit pass after the post effects, so card art keeps its true colour.
  uiScene=new THREE.Scene();uiCam=camera.clone();uiScene.add(uiCam);
  handG=new THREE.Group();handG.position.z=-3;uiCam.add(handG);
  /* Light: a real interior HDR for reflections and soft fill, blurred as the room behind the table, and one warm lamp that
     casts the soft shadows. The synthetic room stands in only if the HDR cannot load. */
  const [envBuf,iWood,iWoodN,iWoodR,iPaper,iPaperN,iPaperR,iCloth,iClothN,gLamp,gBooks,gDagger,gChess]=await Promise.all([assetBuf("room.hdr"),
    assetImg("wood_diff.jpg"),assetImg("wood_nor.jpg"),assetImg("wood_rough.jpg"),assetImg("paper_diff.jpg"),assetImg("paper_nor.jpg"),assetImg("paper_rough.jpg"),
    assetImg("cloth_diff.webp"),assetImg("cloth_nor.jpg"),assetGlb("lamp.glb"),assetGlb("books.glb"),assetGlb("dagger.glb"),assetGlb("chess.glb")]);
  Object.assign(TEXI,{paper:iPaper,cloth:iCloth,clothN:iClothN,chess:gChess});
  const room=roomLight(envBuf);
  if(room){scene.environment=room.env;scene.background=null;scene.fog=null;scene.add(room.walls);roomWalls=room.walls;}
  else if(THREE.RoomEnvironment){const pm=new THREE.PMREMGenerator(renderer);scene.environment=pm.fromScene(new THREE.RoomEnvironment(),.04).texture;pm.dispose();}
  // Lamplight: one warm key from above, its pool of light on the map; past the map the desk falls away into the dark room.
  keyLight=new THREE.SpotLight(0xffd29a,1.75,60,.64,.55,0);keyLight.position.set(-2.4,16,3.2);keyLight.target.position.set(0,0,-.2);keyLight.castShadow=true;
  keyLight.shadow.mapSize.set(2048,2048);keyLight.shadow.camera.near=3;keyLight.shadow.camera.far=40;keyLight.shadow.bias=-.0003;keyLight.shadow.normalBias=.015;scene.add(keyLight,keyLight.target);
  // Brass is metal: it takes its colour from what it reflects.
  brassM=new THREE.MeshStandardMaterial({color:0xb08a48,metalness:1,roughness:.42,envMapIntensity:.9});
  // The table: a real plank top with edges, from photographed colour, normal and roughness maps. Not an endless floor.
  {const m=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.9,metalness:0,envMapIntensity:.6});
    if(iWood){m.map=imgTex(iWood,true,2,1.7);m.normalMap=imgTex(iWoodN,false,2,1.7);m.normalScale=new THREE.Vector2(.6,.6);m.roughnessMap=imgTex(iWoodR,false,2,1.7);}else m.color.set(0x4a2e1c);
    const desk=new THREE.Mesh(new THREE.BoxGeometry(24,.6,20),m);desk.position.set(0,-.33,-.1);desk.receiveShadow=true;desk.castShadow=true;scene.add(desk);
    deskMesh=desk;deskMat=m;TEXI.wood=iWood;}
  // The map: photographed paper with fold lines, its own normal and roughness maps so the lamp rakes across the grain,
  // corners lifting a little off the table, held down by four brass weights.
  const mc=document.createElement("canvas");mc.width=MW;mc.height=MH;mapCtx=mc.getContext("2d");mapTex=new THREE.CanvasTexture(mc);mapTex.encoding=THREE.sRGBEncoding;mapTex.anisotropy=maxAniso;
  const mg=new THREE.PlaneGeometry(MAPW,MAPH,48,54);mg.rotateX(-Math.PI/2);const mp=mg.attributes.position;
  for(let i=0;i<mp.count;i++){const dx=Math.max(0,Math.abs(mp.getX(i))-(MAPW/2-.9)),dz=Math.max(0,Math.abs(mp.getZ(i))-(MAPH/2-.9)),d=Math.hypot(dx,dz);mp.setY(i,Math.min(.16,d*d*.13));}
  mg.computeVertexNormals();
  const mapM=new THREE.MeshStandardMaterial({map:mapTex,roughness:.93,metalness:0,envMapIntensity:.6,side:THREE.DoubleSide});
  if(iPaperN){mapM.normalMap=imgTex(iPaperN,false,3,3.3);mapM.normalScale=new THREE.Vector2(.7,.7);}
  if(iPaperR){mapM.roughnessMap=imgTex(iPaperR,false,3,3.3);mapM.roughness=1;}
  const table=new THREE.Mesh(mg,mapM);table.position.set(MAPX0+MAPW/2,0,MAPZ0+MAPH/2);table.receiveShadow=true;table.castShadow=true;scene.add(table);
  [[-1,MAPZ0+.65],[1,MAPZ0+.65],[-1,MAPZ0+MAPH-.65],[1,MAPZ0+MAPH-.65]].forEach(([sx,z])=>{const x=sx*(MAPW/2-.55);
    const w=new THREE.Mesh(new THREE.CylinderGeometry(.24,.27,.13,32),brassM);w.position.set(x,.085,z);w.castShadow=w.receiveShadow=true;scene.add(w);
    const k=new THREE.Mesh(new THREE.SphereGeometry(.09,16,12),brassM);k.position.set(x,.19,z);k.castShadow=true;scene.add(k);});
  // Props, scanned objects only, so the table looks used: an oil lamp burning at the back left, a stack of old books at the
  // back right, a dagger laid by the map. The lamp's flame is bright enough to bloom and throws a little warm light of its own.
  flame=new THREE.Sprite(new THREE.SpriteMaterial({map:canvasTex(64,64,(x,W,H)=>{const g=x.createRadialGradient(32,40,1,32,34,26);g.addColorStop(0,"#fff");g.addColorStop(.3,"#ffd27a");g.addColorStop(1,"rgba(255,140,40,0)");x.fillStyle=g;x.fillRect(0,0,W,H);}),color:new THREE.Color(3,2.2,1.2),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
  candle=new THREE.PointLight(0xffa04a,1.1,14,2);flame.visible=false;candle.intensity=0;
  const glassy=m=>m&&(m.transmission>0||/glass/i.test(m.name||""));
  if(gLamp){fitModel(gLamp,3.1);shade(gLamp);const L=new THREE.Vector3(-8.1,0,-5.9);gLamp.position.copy(L);gLamp.rotation.y=.5;
    gLamp.traverse(o=>{if(!o.isMesh||!o.material)return;const m=o.material;
      if(glassy(m)){m.transmission=0;m.transparent=true;m.opacity=.22;m.roughness=.05;m.depthWrite=false;o.castShadow=false;}
      if(/flame/i.test(m.name||o.name)){m.emissive=new THREE.Color(1,.62,.25);m.emissiveIntensity=3;m.emissiveMap=m.map;o.castShadow=false;}});
    scene.add(gLamp);const top=new THREE.Box3().setFromObject(gLamp).max.y;
    flame.position.set(L.x,top*.62,L.z);flame.visible=true;candle.position.set(L.x+.3,top*.7,L.z+.3);candle.intensity=1.1;}
  flame.scale.set(.16,.28,1);scene.add(flame,candle);
  if(gBooks){fitModel(gBooks,1.5);shade(gBooks);gBooks.position.set(7.2,0,-8.2);gBooks.rotation.y=-.25;scene.add(gBooks);}
  if(gDagger){placeFlat(gDagger,2.6,new THREE.Vector3(3.4,-.03,-8.1),.18);shade(gDagger);scene.add(gDagger);}
  [gLamp,gBooks,gDagger].forEach(p=>{if(p)PROPS.push(p);});
  ray=new THREE.Raycaster();
  cardGeo=roundedCardGeo(.54,.756,.03,.008);edgeMat=new THREE.MeshBasicMaterial({color:0xe8dfc6,toneMapped:false});
  backTex=canvasTex(512,716,(x,W,H)=>{x.fillStyle="#1d140c";x.fillRect(0,0,W,H);x.strokeStyle="#d9b061";x.lineWidth=6;rr(x,24,24,W-48,H-48,14);x.stroke();x.lineWidth=2;rr(x,40,40,W-80,H-80,8);x.stroke();
    x.fillStyle="#d9b061";x.beginPath();for(let q=0;q<16;q++){const a=q*Math.PI/8-Math.PI/2,rad=q%2?34:120;x[q?"lineTo":"moveTo"](W/2+Math.cos(a)*rad,H/2+Math.sin(a)*rad);}x.fill();x.fillStyle="#1d140c";x.beginPath();x.arc(W/2,H/2,16,0,7);x.fill();});
  // Where a hovered hand card would land: a glowing card-sized slot.
  ghost=new THREE.Mesh(new THREE.PlaneGeometry(TC.w+.1,TC.d+.1),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.5,depthWrite:false,toneMapped:false}));ghost.rotation.x=-Math.PI/2;ghost.visible=false;scene.add(ghost);
  wall=new THREE.Mesh(new THREE.PlaneGeometry(13.6,1.6),new THREE.MeshBasicMaterial({color:0xd9b061,transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false}));wall.rotation.y=Math.PI/2;wall.position.set(-6.4,.8,0);wall.visible=false;scene.add(wall);
  // Every area with a finished model gets it; the Mirror Twins stand for Payoffs, which multiply what the engine makes.
  // Areas with no model yet (Recursion's Sexton, the Finishers' Closer) stand a scanned chess piece instead.
  const [pl,we,he,ar,kh,sn,be,hu,mw,pg,tw]=await Promise.all([load("plinth"),load("wellkeeper"),load("hearthstone"),load("archivist"),load("keyhound"),load("snuffer"),load("bellringer"),load("hushmonk"),load("millwright"),load("parasol"),load("twins"),(document.fonts&&document.fonts.ready)||0]);
  tpl.well=we;tpl.draw=ar;tpl.key=kh;tpl.kill=sn;tpl.bell=be;tpl.hush=hu;tpl.make=mw;tpl.guard=pg;tpl.pay=tw;
  buildStations();
  // The Commander stands on a large brass disc; its paper tag, with the measured bracket, lies in front.
  const cd=new THREE.Mesh(new THREE.CylinderGeometry(1.0,1.04,.05,64),brassM);cd.position.copy(CMDP).setY(.027);cd.castShadow=cd.receiveShadow=true;scene.add(cd);
  bracketTag=canvasPlane(2.3,.534,560,130);bracketTag.mesh.position.set(CMDP.x,.012,CMDP.z+1.42);scene.add(bracketTag.mesh);
  // The camp's colour wheel: the colours the lands make against the colours the spells need.
  campWheel=canvasPlane(1.7,1.7,360,360);campWheel.mesh.position.copy(CAMP).setY(.012);scene.add(campWheel.mesh);
  if(pl){plinth=pl;shade(pl);pl.scale.setScalar(1.35);pl.position.copy(CMDP).setY(.05);scene.add(pl);
    const flag=pl.getObjectByName("Flag"),art=pl.getObjectByName("Art");plinthFlag=flag;
    const bands=IDENTITY?IDENTITY.split("").map(c=>COLHEX[c]):["#9aa7b5"];
    if(flag){flag.material.map=canvasTex(256,256,x=>{const w=256/bands.length;bands.forEach((b,k)=>{x.fillStyle=b;x.fillRect(Math.floor(k*w),0,Math.ceil(w),256);});x.fillStyle="#d9b061";x.fillRect(0,0,256,10);},false);flag.material.needsUpdate=true;}
    if(art)art.visible=false;
    const pk=new THREE.Mesh(new THREE.CylinderGeometry(.5,.6,1.3,10),new THREE.MeshBasicMaterial({visible:false}));pk.position.copy(CMDP).setY(.65);pk.userData.card=CMD;scene.add(pk);plinth.userData.pick=pk;}
  tpl.stone=he;
  new ResizeObserver(size).observe(stage);size();
  measureHud();new ResizeObserver(measureHud).observe(document.querySelector(".hud-top"));
  {const p=homePose();flyTo(p.t,p.d,p.pitch,0);snapCam();}
  if(typeof buildBox==="function")buildBox();
  /* Post: the scene (with ambient occlusion at high quality, so pieces and cards sit on the paper), depth of field in every view,
     bloom on what is brighter than white (flame, neon, landing rings), then the grade. */
  composer=new THREE.EffectComposer(renderer,new THREE.WebGLRenderTarget(4,4,{type:THREE.HalfFloatType}));
  renderPass=new THREE.RenderPass(scene,camera);composer.addPass(renderPass);
  if(THREE.SSAOPass){ssao=new THREE.SSAOPass(scene,camera,4,4);ssao.beautyRenderTarget.texture.type=THREE.HalfFloatType;
    ssao.kernelRadius=.32;ssao.minDistance=.0002;ssao.maxDistance=.004;composer.addPass(ssao);}
  bokeh=new THREE.BokehPass(scene,camera,{focus:5,aperture:.0016,maxblur:.009});bokeh.enabled=false;composer.addPass(bokeh);
  if(THREE.UnrealBloomPass){bloom=new THREE.UnrealBloomPass(new THREE.Vector2(512,512),.22,.5,1.3);composer.addPass(bloom);}
  finalPass=new THREE.ShaderPass(GradeShader);composer.addPass(finalPass);
  postQuality();
  size();
  const cv=renderer.domElement;
  const aim=e=>{const b=cv.getBoundingClientRect();ptr.x=e.clientX-b.left;ptr.y=e.clientY-b.top;ptr.inside=true;ndc.set(ptr.x/b.width*2-1,-(ptr.y/b.height)*2+1);};
  // One finger or the left button orbits, the right button pans, two fingers pan, pinch and twist.
  // A press only counts as a click if it did not move, so a drag never selects or removes a piece.
  const pts=new Map();let drag=null,gesture=null;
  const two=()=>{const [a,b]=[...pts.values()];return {mx:(a.x+b.x)/2,my:(a.y+b.y)/2,dist:Math.hypot(a.x-b.x,a.y-b.y),ang:Math.atan2(b.y-a.y,b.x-a.x)};};
  cv.addEventListener("pointerdown",e=>{
    aim(e);if(window.WT_MODE==="walk")return;hoverTest();pts.set(e.pointerId,{x:e.clientX,y:e.clientY});try{cv.setPointerCapture(e.pointerId);}catch(err){}
    if(pts.size===1)drag={x0:e.clientX,y0:e.clientY,x:e.clientX,y:e.clientY,moved:false,pan:e.button===2||e.shiftKey,onHand:!!hoverHand,button:e.button};
    else if(pts.size===2){if(drag)drag.moved=true;gesture=two();}
  });
  cv.addEventListener("pointermove",e=>{
    aim(e);if(window.WT_MODE==="walk"||!pts.has(e.pointerId))return;pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pts.size>=2&&gesture){const g=two();panBy(g.mx-gesture.mx,g.my-gesture.my);zoomAt(gesture.dist/Math.max(1,g.dist),g.mx,g.my);GOAL.yaw-=g.ang-gesture.ang;gesture=g;return;}
    if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;
    if(!drag.moved&&Math.hypot(e.clientX-drag.x0,e.clientY-drag.y0)>5){drag.moved=true;
      if(!drag.pan){const p=tableAt(drag.x0,drag.y0);if(p)pivotOn(p);}}
    if(!drag.moved||drag.onHand)return;
    if(drag.pan)panBy(dx,dy);else orbitBy(dx,dy);
  });
  const release=e=>{
    if(window.WT_MODE==="walk"){pts.clear();drag=null;gesture=null;return;}
    pts.delete(e.pointerId);if(pts.size<2)gesture=null;
    if(pts.size||!drag)return;const d=drag;drag=null;
    if(d.moved||d.button!==0||e.type==="pointercancel")return;
    aim(e);hoverTest();
    if(hoverHand){pickFromHand(hoverHand);}else if(hoverPiece&&hoverPiece.i>=0){select(sel===hoverPiece.i?null:hoverPiece.i);}
    else if(hoverRank>=0){selectRank(hoverRank,false);}else if(!hoverPiece&&sel!=null){select(null);}
  };
  cv.addEventListener("pointerup",release);cv.addEventListener("pointercancel",release);
  cv.addEventListener("pointerleave",()=>{if(!drag){ptr.inside=false;ndc.set(9,9);}});
  cv.addEventListener("contextmenu",e=>e.preventDefault());
  // The wheel zooms the table and never scrolls the page.
  cv.addEventListener("wheel",e=>{e.preventDefault();if(window.WT_MODE==="walk")return;const px=e.deltaMode===1?e.deltaY*32:e.deltaY;zoomAt(Math.exp(Math.max(-1,Math.min(1,px*.0015))),e.clientX,e.clientY);},{passive:false});
  // Double-click flies to a piece's rank, a rank's ground, or failing both, the spot itself.
  cv.addEventListener("dblclick",e=>{
    if(window.WT_MODE==="walk")return;
    aim(e);hoverTest();touchedCam();
    if(hoverPiece&&hoverPiece.i>=0&&pieces.has(hoverPiece.i)){const P=pieces.get(hoverPiece.i);select(hoverPiece.i);const pose=rankPose(P.c.r);pose.t.x=P.g.position.x;flyTo(pose.t,pose.d,pose.pitch,GOAL.yaw);return;}
    if(hoverRank>=0){selectRank(hoverRank,true);return;}
    const p=tableAt(e.clientX,e.clientY);if(!p)return;const r=rankAt(p.x,p.z,.2);
    if(r>=0)flyToRank(r);else flyTo(p,Math.min(GOAL.d,6),pitchFor(Math.min(GOAL.d,6)),GOAL.yaw);
  });
  buildEasel();
  ready3d=true;$("loading").remove();
  const saved=localStorage.getItem("wartable.quality");applyQuality(saved||"high");
  loadScryfall().then(()=>buildCamp(tpl.stone));
  order.forEach(i=>spawnPiece(C[i],true));
  pieces.forEach(P=>tintPiece(P,paused.has(P.c.i)));
  ui();requestAnimationFrame(loop);autoQuality();
  document.body.classList.add("ready3d");
  if(returning&&!CFG.deckId&&phase==="build")revealReturn();
  if(phase==="setup"){
    placeCommander();
    const pending=window.WT_PENDING;window.WT_PENDING=null;
    if(pending)setTimeout(()=>window.WT_start(pending),still?0:750);
  }
}
function hoverTest(){
  // While the Professor reads the commander, nothing on the table answers the pointer.
  if(phase==="study"){if(hoverPiece||hoverHand){hoverPiece=hoverHand=null;showInspect(null);}return;}
  ray.setFromCamera(ndc,camera);let hh=null,hp=null;
  const hit=ray.intersectObjects(hand.filter(h=>h.ready).map(h=>h.mesh),false)[0];
  if(hit)hh=hand.find(h=>h.mesh===hit.object);
  let hr=-1;
  if(!hh){const picks=[];pieces.forEach(P=>{if(!P.gone&&!P.boxed)picks.push(P.card);});if(plinth&&plinth.userData.pick)picks.push(plinth.userData.pick);if(campG)campG.children.forEach(m=>{if(m.userData.card)picks.push(m);});
    stations.forEach(s=>{if(s.holder.visible)picks.push(s.pick);});
    const ph=ray.intersectObjects(picks,false)[0];if(ph){if(ph.object.userData.rank!==undefined)hr=ph.object.userData.rank;else hp=ph.object.userData.card;}}
  hoverRank=hr;
  if(hh!==hoverHand){hoverHand=hh;if(hh)readout(hh.card);}
  // The large card shows only while the pointer is on a card; the readout keeps the selected piece's text after it leaves.
  if(hp!==hoverPiece){hoverPiece=hp;if(hp)readout(hp);else if(sel!=null)readout(C[sel]);peek(hp);}
  if(!hh&&!hp&&!hoverArc&&ptr.inside===false){}
  renderer.domElement.style.cursor=hh||(hp&&hp.i>=0)||hr>=0?"pointer":"default";
}
const _v=new THREE.Vector3(),_a=new THREE.Vector3();
let lastFrame=0;
function loop(now){
  requestAnimationFrame(loop);
  const dt=Math.min(100,lastFrame?now-lastFrame:16.7);lastFrame=now;
  for(let k=tweens.length-1;k>=0;k--){const t=tweens[k];let u=(now-t.t0)/t.dur;if(u<0)continue;if(u>=1){t.fn(1);tweens.splice(k,1);t.done&&t.done();}else t.fn(u);}
  if(shown!==scoreTarget){shown+=(scoreTarget-shown)*.14;if(Math.abs(scoreTarget-shown)<1)shown=scoreTarget;$("score").textContent=Math.round(shown).toLocaleString();}
  $("scoreBox").classList.toggle("hot",now<hotT);
  // Camera moves ease in well under a second and any new input simply retargets them. On foot, the walker steers it instead.
  const walking=window.WT_MODE==="walk";
  if(walking){if(typeof walkFrame==="function")walkFrame(now,dt);}else applyCam(dt);
  if(!walking&&pickCamUntil&&now>pickCamUntil&&auto===null&&!flying&&!busy&&!cine){pickCamUntil=0;homeView();}
  if(!still){
    // An area that has just been completed flares: its neon flashes bright and tall, then settles back.
    stations.forEach((st,q)=>{if(!st.neon)return;const b=.012*Math.sin(now*.0016+q);
      const fl=st.flareAt&&now>=st.flareAt?Math.max(0,1-(now-st.flareAt)/1600):0,e=fl*fl;
      st.neon.group.scale.set(1+.2*e,1+1.8*e,1+.2*e);
      st.neon.arcs.forEach((a,k)=>{if(!a.on)return;a.tube.position.y=.2+b;a.veil.material.opacity=Math.min(1,.42+.16*Math.sin(now*.003+q+k*.6)+.55*e);
        a.tube.material.color.copy(st.neon.hot).multiplyScalar(1+3*e);});});
    if(candle&&flame&&flame.visible){const f=1+.12*Math.sin(now*.013)+.08*Math.sin(now*.031+1.3);candle.intensity=1.2*f;flame.scale.set(.16*f,.28*f,1);}
    if(dust){const p=dust.geometry.attributes.position;for(let k=0;k<p.count;k++){let y=p.getY(k)+.0016+.0008*Math.sin(now*.001+k);if(y>6)y=.3;p.setY(k,y);p.setX(k,p.getX(k)+.0009*Math.sin(now*.0007+k*1.7));}p.needsUpdate=true;}}
  if(!walking)camera.lookAt(camLook);camera.updateMatrixWorld();
  if(typeof worldTick==="function")worldTick(now);
  // On foot the room is the subject: no hand, no ink lines, no tags over the table; the shop answers the pointer instead.
  handG.visible=!walking;
  if(walking){tagLayer.style.display="none";$("callouts").hidden=true;peekEl.hidden=true;ghost.visible=false;
    if(mapDirty){mapDirty=false;drawMap();if(stations.length)placeStations();}
    bokeh.enabled=false;finalPass.uniforms.time.value=(now*.001)%100;composer.render();return;}
  // The Plinth's banner stands right behind the card; it steps away while the camera is that close.
  if(plinthFlag)plinthFlag.visible=view!=="study";
  uiCam.position.copy(camera.position);uiCam.quaternion.copy(camera.quaternion);uiCam.updateMatrixWorld(true);
  hoverTest();
  // hand poses
  // The hand docks with only the top third of each card showing; a hovered card rises whole, with its reason above it.
  // It also tucks itself away while the camera moves or frames an area close up, and comes back when the pointer nears it.
  // While the camera has moved in to show a pick, the hand stays up so the next pick is in reach.
  const nearHand=ptr.inside&&ptr.y>stage.clientHeight*.8,tucked=handTucked||((now-camMovedAt<450||(view==="rank"&&!pickCamUntil))&&!nearHand&&!flying);
  const HL=handLayout();
  hand.forEach(h=>{if(!h.ready)return;h.s=HL.s;h.home.x=HL.x+h.xs*HL.s;h.home.y=handDock(HL.s);const m=h.mesh,on=h===hoverHand&&!tucked?1:0;h.lift+=(on-h.lift)*.2;h.tuck+=((tucked?1:0)-h.tuck)*.2;
    m.position.set(h.home.x,h.home.y+h.lift*(.02+.587*h.s)-h.tuck*.3*h.s,h.lift*.3);m.scale.setScalar(h.s*(1+h.lift*.22));m.rotation.z=h.home.r*(1-h.lift);m.rotation.y=on?(ndc.x-h.home.x/1.5)*.3:0;m.rotation.x=on?-.05-ndc.y*.08:0;
    const plate=m.children[0];if(plate){plate.material.opacity=h.lift;plate.visible=h.lift>.03;}});
  // ghost preview: the slot a hovered hand card would take
  if(hoverHand&&!hoverHand.card.land&&!deck.has(hoverHand.card.i)){const c=hoverHand.card;ghost.position.copy(swapOut!=null&&pieces.has(swapOut)?pieces.get(swapOut).g.position:nextSlot(c.r)).setY(.02);ghost.material.color.set(RING[c.col]);ghost.material.opacity=.4+.2*Math.sin(now/160);ghost.visible=true;}
  else ghost.visible=false;
  // cards: they slide to their slots; hovering or selecting lifts one clear of its neighbours and swaps in the large image.
  // A board wipe knocks a creature card face down; the strip under each card is only shown close enough to read.
  // The line under each card is for reading up close; from further back the rings carry the story.
  // A frame shows only when it means something: benched, selected, a what-if pick, the lens, or the end of a drawn link.
  // Cards at either end of a link lift a little and take an ink outline, so both ends are easy to find.
  const lineVisible=view==="rank"||CAM.d<6,linkEnds=new Set();arcs.forEach(A=>{linkEnds.add(A.ia);linkEnds.add(A.ib);});
  pieces.forEach(P=>{if(P.gone||P.boxed)return;P.g.position.x+=(P.target.x-P.g.position.x)*.16;P.g.position.z+=(P.target.z-P.g.position.z)*.16;
    const hov=hoverPiece===P.c,off=paused.has(P.c.i),isSel=sel===P.c.i,inked=linkEnds.has(P.c.i);
    P.lift+=((hov||isSel?1:inked?.5:0)-P.lift)*.2;if(hov&&!P.big)setCardFace(P,true);
    P.card.position.y=P.drop*1.4+P.lift*.08+Math.sin(Math.min(P.fall,1)*Math.PI)*.25;P.card.rotation.z=P.fall*Math.PI;
    // From further back a hovered card grows in place, so it can be recognised before its full image is read.
    const grow=hov&&CAM.d>7?1.5:1;P.card.scale.setScalar(P.card.scale.x+(grow-P.card.scale.x)*.25);
    const tint=off?0x5d6470:isSel?0xf3d27a:P.wi&&Math.sin(now/220)>0?0xf3d27a:P.lensColor||(inked?"ink":null);
    P.frame.visible=tint!=null;
    if(tint==="ink")P.frame.material.color.copy(INK_LINEAR);else if(tint!=null)P.frame.material.color.set(tint);
    P.frame.material.opacity=1;P.frame.scale.setScalar(isSel&&!still?1.04+.03*Math.sin(now/170):1);
    P.strip.mesh.visible=lineVisible;});
  stones.forEach((s,k)=>{s.position.y=(s.userData.y0||0)+(still?0:.01*Math.sin(now/900+k));});
  // arcs up close, ribbons from far away; hover either to read why
  wantArcs();
  // Bands carry the links between areas from the whole-table view; up close, the card-to-card lines take over.
  const bandsOn=showBands&&isFar()&&(phase==="plan"||phase==="build");
  let best=null,bd=9;
  const near=(pts,obj)=>{for(let k=0;k<pts.length;k+=2){_a.copy(pts[k]).project(camera);const d=Math.hypot((_a.x-ndc.x)*stage.clientWidth/2,(_a.y-ndc.y)*stage.clientHeight/2);if(d<bd){bd=d;best=obj;}}};
  const free=ptr.inside&&!hoverHand&&!hoverPiece&&hoverRank<0;
  arcs.forEach(A=>{for(let k=0;k<=ARC_N;k++)arcPoint(A.a,A.b,k/ARC_N,A.ink.pts[k]);A.pts=A.ink.pts;if(free)near(A.pts,A);});
  ribbons.forEach(b=>{b.mesh.visible=b.tag.visible=bandsOn;if(free&&bandsOn)near(b.pts,b);});
  if(typeof drawComboLinks==="function")drawComboLinks(now,near,free);
  hoverArc=best;
  if(typeof strokeComboLinks==="function")strokeComboLinks(now);
  // The hovered link or band is drawn heavier; its reason shows in the tip below.
  arcs.forEach(A=>strokeInk(A.ink,A===hoverArc?INK_HOVER_PX:INK_PX,now));
  ribbons.forEach(b=>{b.mesh.material.opacity=b===hoverArc?.8:.5;});
  let tipText=hoverArc?hoverArc.why:null;
  if(!tipText&&hoverRank>=0&&!hoverHand){const s=rankStats(hoverRank),g=R[hoverRank];tipText=g.n+": "+s.n+" of "+g.t+" slots filled. "+popularText(s)+". "+synergyText(s)+". Click for the details.";}
  if(tipText&&ptr.inside){tip.textContent=tipText;tip.style.display="block";tip.style.left=Math.min(ptr.x+14,stage.clientWidth-300)+"px";tip.style.top=(ptr.y+16)+"px";}else tip.style.display="none";
  // sparks
  for(let k=sparks.length-1;k>=0;k--){const s=sparks[k],u=(now-s.t)/650;if(u<0)continue;const a=pos(s.a),b=pos(s.b);
    if(u>=1||!a||!b){if(s.m)scene.remove(s.m);sparks.splice(k,1);continue;}
    if(!s.m){s.m=new THREE.Mesh(new THREE.SphereGeometry(.045,8,8),new THREE.MeshBasicMaterial({color:new THREE.Color(3,2.2,1)}));scene.add(s.m);}arcPoint(a,b,ease(u),s.m.position);}
  updateTags();placeCallouts(now);placePeek();
  if(mapDirty){mapDirty=false;drawMap();if(stations.length)placeStations();}
  // The close-up and the study keep their subject sharp and soften the rest; the hand is drawn after, always sharp.
  // Depth of field everywhere at high quality: strong in the close-up and the study, a light touch on the whole-table view.
  bokeh.enabled=QUALITY[quality].dof;
  if(bokeh.enabled){bokeh.uniforms.focus.value=camera.position.distanceTo(camLook);bokeh.uniforms.aperture.value=view==="rank"||view==="study"?.0016:.00028;}
  finalPass.uniforms.time.value=(now*.001)%100;composer.render();
  renderer.autoClear=false;renderer.clearDepth();renderer.render(uiScene,uiCam);renderer.autoClear=true;
}
let returning=false;
/* The return reveal: from close over the commander, a slow pull back to the whole table. */
function revealReturn(){
  const c=CMDP.clone().add(new THREE.Vector3(0,0,-.6));
  flyTo(c,4.4,30*DEG,.32);snapCam();cine=true;
  setTimeout(()=>{if(!cine)return;owCache=null;glide(homePose(),3400,()=>{cine=false;});},still?0:500);
}
function start(data){
  if(data&&Array.isArray(data.deck)){data.deck.forEach(i=>{if(C[i]&&!deck.has(i)){deck.add(i);order.push(i);}});(data.paused||[]).forEach(i=>{if(deck.has(i))paused.add(i);});focus=R[data.focus]?data.focus:0;cname=data.name||"";$("cname").value=cname;}
  const cfg=CFG;
  // A build already under way goes straight back to the table; a fresh one starts with the plan.
  begun=!!(data&&(data.begun||(Array.isArray(data.deck)&&data.deck.length)));
  phase=begun?"build":"setup";R.forEach((g,i)=>{rv[i]=begun?1:0;});
  replan();
  if(cfg.ask&&!deck.size)$("askIn").value=cfg.ask;
  wasDone=done();shown=scoreTarget=stats().score;$("score").textContent=shown.toLocaleString();
  const asked=[(cfg.themes||[]).map(t=>t.replace(/-/g," ")).join(", "),STYLE_BOOST[cfg.style]&&!SLIDER_STYLES.has(cfg.style)?cfg.style.replace(/-/g," ")+" play":"",cfg.prefs?"\""+cfg.prefs+"\"":""].filter(Boolean);
  const askedLine=asked.length?"I'll lean toward what you asked for: "+asked.join("; ")+".":"";
  // A returning player has had the tour; the table opens on the commander and pulls back to show the whole army.
  if(begun||cfg.deckId){returning=true;markSeen("callouts");}
  if(begun){$("planActs").hidden=true;$("planBox").open=false;$("ranksPanel").open=false;$("cmdSub").textContent=planSentence(planNow);say(["Welcome back. Your army stands as you left it. The sliders still move the plan; your picks stay.",askedLine]);}
  else{
    $("cmdSub").textContent="A "+IDENTITY_WORDS+" Commander deck, built rank by rank with the Professor.";
    // A returning player has seen the study before, so the battle plan comes first.
    if(studied().includes(CMD.name)){$("studyGo").textContent="Study "+CMDN+" again";$("studyGo").classList.remove("go");$("planGo").classList.add("go");$("planActs").prepend($("planGo"));}
    say(["Set the four sliders, then I will study "+CMDN+" and draw up a battle plan. Or skip straight to the plan."+(askedLine?" "+askedLine:"")]);
  }
  ui();measureHud();syncRight();fitTitle();if(document.fonts)document.fonts.ready.then(fitTitle);
  if(window.THREE&&THREE.GLTFLoader)boot3d();else $("loading").textContent="The 3D library did not load. The buttons on the right still work.";
}
document.getElementById("cmdTitle").textContent=CMD.name;
document.getElementById("cname").placeholder=CMDN+"'s "+({tokens:"Legion",spells:"Spellbook",counters:"Garden",graveyard:"Crypt",combat:"Vanguard",artifacts:"Workshop",enchantments:"Court",lifegain:"Choir"}[(CMD.hooks||[])[0]]||"War Band");
document.getElementById("litT").textContent=TOTAL;
document.getElementById("landN").textContent=LANDS;
document.getElementById("tCmd").textContent="Remove "+CMDN;
start(stored()||{});
