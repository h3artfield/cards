/* War Table combos, from Commander Spellbook through our server (the browser cannot call Spellbook from our domain).
   After every change to the deck the list is re-checked, debounced, and cached by the sorted card list; the last answer stays
   on screen while a new one loads. Loaded after table.js, whose globals it uses. */
const SB_BRACKET={R:4,S:3,P:3,O:2,C:2,E:1,B:null};
const COMBO_RED=0x6e1610,COMBO_PX=5,COMBO_HOVER_PX=8;
const combo={key:"",timer:null,cache:new Map(),seen:new Set(),primed:false,fetched:new Set(),lastMeasured:null,overAim:false};
const comboNames=()=>lit().map(c=>c.name).sort();
const lc=s=>String(s||"").toLowerCase();
/* A card on the table by name, the Commander included. */
const tableIndex=n=>lc(n)===lc(CMD.name)?-1:(c=>c&&active(c.i)?c.i:null)(byName(n));
const comboText=x=>x.cards.join(" + ")+". "+x.produces.slice(0,3).join(", ")+".";
/* The result worth naming first: winning outright, then damage or life loss, then cards, then mana, then whatever it lists first. */
const HEADLINE=[/win the game/i,/damage|life loss|lose/i,/card draw/i,/mana/i,/infinite/i];
const headline=x=>{for(const re of HEADLINE){const p=x.produces.find(f=>re.test(f));if(p)return p.toLowerCase();}return (x.produces[0]||"a loop").toLowerCase();};

function scheduleCombos(){
  if(phase!=="build"&&phase!=="plan")return;
  const names=comboNames(),key=names.join("|");
  if(key===combo.key)return;
  clearTimeout(combo.timer);
  const cached=combo.cache.get(key);
  if(cached){combo.key=key;applyCombos(cached);return;}
  combo.timer=setTimeout(async()=>{
    combo.key=key;sbBusy=true;comboUI();
    try{
      const r=await fetch("/api/store/"+encodeURIComponent(CFG.slug||"the-game-lodge")+"/professor/combos",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({commander:CMD.name,cards:names})});
      const j=await r.json();
      if(key===combo.key){if(j&&j.report){combo.cache.set(key,j.report);sbUnavailable=false;applyCombos(j.report);}else sbUnavailable=true;}
    }catch(e){if(key===combo.key)sbUnavailable=true;}
    if(key===combo.key){sbBusy=false;comboUI();bracketUI();}
  },600);
}

function applyCombos(rep){
  sbReport=rep;
  comboPieces=new Set();rep.included.forEach(x=>x.cards.forEach(n=>comboPieces.add(lc(n))));
  // A pick that completes a combo is named then and there; the first answer after loading only takes stock.
  // A combo that was broken and is made again counts as new again.
  const now=new Set(rep.included.map(x=>x.id));[...combo.seen].forEach(id=>{if(!now.has(id))combo.seen.delete(id);});
  const fresh=rep.included.filter(x=>!combo.seen.has(x.id));rep.included.forEach(x=>combo.seen.add(x.id));
  const lines=[];
  // A completed combo is a moment: its line draws itself in, the Combos chip pulses, and the Professor names it.
  if(combo.primed&&fresh.length&&phase==="build"&&performance.now()-lastAddedT<10000){
    const x=fresh[0],now=performance.now();fresh.forEach(f=>comboBorn.set(f.id,now));
    lines.push({t:"Combo complete, "+comboLabel(x)+". "+x.cards.join(" + ")+": "+x.produces.slice(0,3).join(", ").toLowerCase()+".",syn:1});
    if(fresh.length>1)lines.push("And "+plural(fresh.length-1,"more combo")+" besides; Combos in the top bar lists them.");
    stamp("Combo");
    const chip=$("comboBox");chip.classList.remove("pulse");void chip.offsetWidth;chip.classList.add("pulse");clearTimeout(combo.pulseT);combo.pulseT=setTimeout(()=>chip.classList.remove("pulse"),2600);
  }
  combo.primed=true;
  // Over the aim: say what lifts it and offer the swap, once each time the measured bracket rises above the aim.
  const m=rep.measured,n=m&&m.bracket;
  const over=n!=null&&target<=4&&n>target;
  if(over&&combo.lastMeasured!==n&&phase==="build"&&auto===null)
    lines.push("Measured "+n+" is above your aim of "+target+". "+(overAimReason()||""),"I can swap those for cards that keep the plan: press \"Bring it to bracket "+target+"\".");
  combo.overAim=over;combo.lastMeasured=n;
  if(lines.length)say(lines);
  prefetchMissing(rep);
  buildComboLinks();syncComboMarks();
  comboUI();bracketUI();if(bracketTag)drawBracketTag();
  if(ready3d)refreshData();
  ui();
}

/* The pieces that would complete a combo are fetched ahead, so the hand and "Add" can use them at once. */
async function prefetchMissing(rep){
  const want=rep.almost.map(x=>x.missing).filter(n=>n&&!byName(n)&&!combo.fetched.has(n));
  if(!want.length)return;
  want.forEach(n=>combo.fetched.add(n));
  const ds=await scryNames(want);if(!ds)return;
  ds.filter(legal).forEach(adopt);
  comboUI();ui();
}

/* The combo a card would complete, if it is the missing piece of one. */
function comboFor(c){
  if(!sbReport||!c||deck.has(c.i))return null;
  return sbReport.almost.find(x=>lc(x.missing)===lc(c.name))||null;
}
/* The best combo piece to offer: the most played combo one card away whose bracket fits the aim. */
function comboOffer(){
  if(!sbReport)return null;
  for(const x of sbReport.almost){
    const c=byName(x.missing);if(!c||deck.has(c.i)||!offerable(c))continue;
    const b=SB_BRACKET[x.bracketTag];if(b===null||(b!=null&&b>Math.max(target,1)&&target<5))continue;
    return {c,x};
  }
  return null;
}

/* Combo lines on the table: solid dark red ink over the cream halo, thicker than the synergy lines, chained through each
   combo's cards, with a paper tag at the middle naming the combo. They show only while the Combos panel is open, the Combos
   lens is on, or a combo card is pointed at or selected, and for a few seconds when a combo is completed, drawing themselves
   in. The rest of the time each combo card carries a small "Combo" stamp. */
const DRAW_IN=1200,SHOW_NEW=5200;
let comboGroups=[];
const comboBorn=new Map();
/* "Curiosity: infinite card draw": the combo's own card (not the commander) and what it does. */
function comboLabel(x){const own=x.cards.filter(n=>lc(n)!==lc(CMD.name)),lead=own.length?own[0]:x.cards[0];
  return lead+(own.length>1?" +"+(own.length-1):"")+": "+headline(x);}
function comboPoint(p0,p1,t,out){const d=p0.distanceTo(p1),h=.4+d*.24;out.set(p0.x+(p1.x-p0.x)*t,.16+4*h*t*(1-t),p0.z+(p1.z-p0.z)*t);return out;}
function comboTag(text){
  const c=document.createElement("canvas"),x=c.getContext("2d"),font="700 30px 'Alegreya Sans', sans-serif";x.font=font;
  const w=Math.min(720,Math.ceil(x.measureText(text).width)+40),h=56;c.width=w;c.height=h;
  paperTag(x,w,h);x.strokeStyle="#6e1610";x.lineWidth=3;rr(x,3,3,w-6,h-6,8);x.stroke();
  x.font=font;x.fillStyle="#6e1610";x.textAlign="center";x.textBaseline="middle";x.fillText(text,w/2,h/2+1);
  const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false,depthWrite:false,sizeAttenuation:false,transparent:true}));
  s.renderOrder=-8;s.frustumCulled=false;s.userData.aspect=w/h;uiScene.add(s);return s;
}
function buildComboLinks(){
  comboLinks.forEach(L=>dropInk(L.ink));comboGroups.forEach(g=>{uiScene.remove(g.tag);g.tag.material.map.dispose();g.tag.material.dispose();});
  comboLinks=[];comboGroups=[];
  if(!sbReport||!ready3d)return;
  sbReport.included.forEach(x=>{
    const ids=x.cards.map(tableIndex);if(ids.some(i=>i===null))return;
    const g={x,ids,links:[],names:new Set(x.cards.map(lc)),tag:comboTag(comboLabel(x)),born:comboBorn.get(x.id)||0};
    for(let k=0;k+1<ids.length;k++){const a=pos(ids[k]),b=pos(ids[k+1]);if(!a||!b)continue;
      const L={a,b,ia:ids[k],ib:ids[k+1],k,g,why:"Combo: "+comboText(x),ink:inkPath(ARC_N,true,true,COMBO_RED)};g.links.push(L);comboLinks.push(L);}
    comboGroups.push(g);
  });
}
/* Which combos are on show right now. */
function comboShown(g,now){
  if(phase!=="plan"&&phase!=="build")return false;
  if($("comboBox").open||lens==="combo"||now-g.born<SHOW_NEW)return true;
  const subj=hoverPiece&&isComboPiece(hoverPiece)?hoverPiece:sel!=null&&isComboPiece(C[sel])?C[sel]:null;
  return !!subj&&g.names.has(lc(subj.name));
}
/* Each frame, from the table's loop: follow the cards, draw a new combo in link by link, report the nearest line for hovering. */
function drawComboLinks(now,near,free){
  const inBox=i=>{const P=i>=0&&pieces.get(i);return !!(P&&P.boxed);};
  comboGroups.forEach(g=>{
    const show=comboShown(g,now)&&!g.ids.some(inBox),n=Math.max(1,g.links.length),f=still?1:Math.min(1,Math.max(0,(now-g.born)/DRAW_IN));
    g.links.forEach(L=>{
      const part=Math.min(1,Math.max(0,f*n-L.k)),on=show&&part>0;
      L.ink.halo.visible=L.ink.ink.visible=on;L.ink.dots[0].visible=on;L.ink.dots[1].visible=on&&part>=1;if(!on)return;
      for(let k=0;k<=ARC_N;k++)comboPoint(L.a,L.b,k/ARC_N*part,L.ink.pts[k]);
      if(free&&part>=1)near(L.ink.pts,L);
    });
    const mid=g.links[Math.floor((g.links.length-1)/2)];
    g.tag.visible=show&&f>=1&&!!mid;
    if(g.tag.visible){comboPoint(mid.a,mid.b,.5,g.tag.position);g.tag.position.y+=.12;const h=pxScale(24);g.tag.scale.set(h*g.tag.userData.aspect,h,1);}
  });
}
function strokeComboLinks(now){comboLinks.forEach(L=>{if(L.ink.ink.visible)strokeInk(L.ink,L===hoverArc?COMBO_HOVER_PX:COMBO_PX,now);});}
/* The small stamp on every combo card, on show from any distance. */
let stampTex=null;
function syncComboMarks(){
  if(!ready3d)return;
  if(!stampTex)stampTex=canvasTex(160,56,x=>{x.fillStyle="#efe3c4";rr(x,3,3,154,50,10);x.fill();x.strokeStyle="#6e1610";x.lineWidth=5;rr(x,4,4,152,48,10);x.stroke();
    x.fillStyle="#6e1610";x.font="700 30px 'Alegreya Sans', sans-serif";x.textAlign="center";x.textBaseline="middle";x.fillText("COMBO",80,30);});
  pieces.forEach(P=>{const want=isComboPiece(P.c);
    if(want&&!P.mark){P.mark=new THREE.Mesh(new THREE.PlaneGeometry(.24,.084),new THREE.MeshBasicMaterial({map:stampTex,transparent:true,depthWrite:false}));
      P.mark.rotation.set(-Math.PI/2,0,.12);P.mark.position.set(TC.w/2-.13,TC.t+.004,.2);P.card.add(P.mark);}
    if(P.mark)P.mark.visible=want;});
}

/* The top bar chip and its panel: what is in the deck, and what is one card away. */
function comboUI(){
  const rep=sbReport,n=rep?rep.included.length:null,N=$("comboN"),body=$("comboBody");
  N.textContent=n==null?(sbBusy?"…":"–"):String(n);
  $("comboBox").classList.toggle("has",!!n);
  $("comboBox").title=sbUnavailable?"Combo check unavailable":n?plural(n,"combo")+" in this deck":"No combos yet";
  body.textContent="";
  const src=el("p","note");src.append("Combo data from ");const a=el("a","","Commander Spellbook");a.href="https://commanderspellbook.com/";a.target="_blank";a.rel="noopener";src.append(a,".");
  if(!rep){body.append(el("p","note",sbUnavailable?"Combo check unavailable right now. Everything else keeps working.":sbBusy?"Checking the deck for combos…":"The combo check runs once cards are on the table."),src);return;}
  body.appendChild(el("h3","","In this deck"));
  if(!rep.included.length)body.appendChild(el("p","note","No complete combos yet."));
  rep.included.forEach(x=>{const row=el("div","combo-row");row.append(el("b","",x.cards.join(" + ")),el("span","",cap1(x.produces.slice(0,3).join(", ").toLowerCase())+"."));
    const l=el("a","","Steps");l.href=x.url;l.target="_blank";l.rel="noopener";row.appendChild(l);body.appendChild(row);});
  body.appendChild(el("h3","","One card away"));
  if(!rep.almost.length)body.appendChild(el("p","note","Nothing is one card from a combo."));
  rep.almost.forEach(x=>{const row=el("div","combo-row");
    row.append(el("b","","Add "+x.missing),el("span","","with "+x.cards.filter(c=>lc(c)!==lc(x.missing)).join(" + ")+": "+x.produces.slice(0,2).join(", ").toLowerCase()+"."));
    const b=el("button","act","Add");b.type="button";b.disabled=busy||flying;b.onclick=()=>addComboPiece(x.missing);row.appendChild(b);body.appendChild(row);});
  if(rep.almostTotal>rep.almost.length)body.appendChild(el("p","note","The "+rep.almost.length+" most played of "+rep.almostTotal+"."));
  body.appendChild(src);
  if(typeof planSentence==="function"&&(phase==="plan"||phase==="build"))$("cmdSub").textContent=planLine();
}
/* The battle plan names the combo win when the deck has one. */
function planLine(){
  const base=planSentence(planNow),x=sbReport&&sbReport.included[0];
  return x?base+" The combo win: "+x.cards.join(" + ")+" ("+headline(x)+").":base;
}

/* Adding a missing piece: fetched from the catalogue if the pool does not have it, then laid on the table like any pick. */
async function addComboPiece(name){
  if(busy||flying)return;
  stopAuto();
  let c=byName(name);
  if(!c){const ds=await scryNames([name]),d=ds&&ds.find(legal);if(!d){say(["I could not fetch "+name+" from the catalogue just now."]);return;}c=adopt(d);}
  if(deck.has(c.i))return;
  if(phase!=="build"){if(phase!=="plan")presentPlan();begin();}
  snap();armSwap(c);add(c.i,false);
}

/* Bringing the deck down to the aim: cut the extra Game Changers and one piece of each early two-card combo, each swapped for the
   best card of its own area that is neither. */
function lowerBracket(){
  const m=sbReport&&sbReport.measured;if(!m||busy)return;
  const out=new Set(),allowed=target>=4?99:target===3?3:0;
  m.twoCardCombos.forEach(s=>{const cut=s.split(" + ").map(byName).filter(c=>c&&deck.has(c.i)).sort((a,b)=>keepScore(a)-keepScore(b))[0];if(cut)out.add(cut.i);});
  const gcs=m.gameChangers.map(byName).filter(c=>c&&deck.has(c.i)).sort((a,b)=>keepScore(a)-keepScore(b));
  gcs.slice(0,Math.max(0,gcs.length-allowed)).forEach(c=>out.add(c.i));
  if(!out.size){say(["Nothing I can cut from here; the measure comes from the cards Spellbook counts."]);return;}
  stopAuto();snap();const done=[];
  [...out].forEach(i=>{const c=C[i];
    const rep=C.filter(o=>o.r===c.r&&!deck.has(o.i)&&offerable(o)&&!o.gc&&!isComboPiece(o)&&onPlan(o)).sort((a,b)=>keepScore(b)-keepScore(a))[0];
    if(rep){swapOut=i;add(rep.i,true,true);done.push(c.name+" for "+rep.name);}else{remove(i,true);done.push(c.name+" out");}});
  swapOut=null;combo.lastMeasured=null;
  say(["Swapped to bring it toward bracket "+target+": "+done.join("; ")+". I will measure it again."]);stamp("");ui();
}
function comboActs(act){if(combo.overAim&&sbReport)act("Bring it to bracket "+target,lowerBracket);}

/* The Professor answers combo questions from Spellbook's data only, never from memory. */
function comboQuestion(text){
  const asksCombos=/\bcombos?\b|\binfinite\b/i.test(text),asksAlmost=/one card (?:away|from|short)|almost|close to a combo/i.test(text);
  if(!asksCombos&&!asksAlmost)return false;
  const rep=sbReport;
  if(!rep){say([{q:text},sbUnavailable?"The combo check is unavailable right now, so I will not guess.":"I am still checking the deck with Commander Spellbook. Ask me again in a moment."]);return true;}
  const lines=[{q:text}];
  if(asksAlmost&&!/\bin (?:this|my) deck\b/i.test(text)){
    lines.push(rep.almost.length?"One card away: "+rep.almost.slice(0,3).map(x=>x.missing+" (with "+x.cards.filter(c=>lc(c)!==lc(x.missing)).join(" + ")+")").join("; ")+".":"Nothing is one card from a combo.");
  }else{
    lines.push(rep.included.length?"This deck has "+plural(rep.included.length,"combo")+": "+rep.included.map(x=>x.cards.join(" + ")+" ("+headline(x)+")").join("; ")+".":"There are no complete combos in this deck yet.");
    if(rep.almost.length)lines.push("Closest to another: add "+rep.almost[0].missing+".");
  }
  lines.push({t:"From Commander Spellbook.",syn:1});
  say(lines);stamp("");openCombos();return true;
}
function openCombos(){const d=$("comboBox");if(!d.open)d.open=true;}

if(phase==="build"||phase==="plan")scheduleCombos();
