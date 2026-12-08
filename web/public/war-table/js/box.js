/* The deck box: a box wrapped in the Commander's art, standing on the map to the right of the Plinth.
   Saving sweeps every card on the table into it, runs the real save, and deals the cards back out so the build carries on.
   Opening a deck from My decks shows the closed box with no areas; the Professor reads the list, inks its areas in one at a
   time while he calls out the counts, then the lid opens and the cards are dealt out of the box into their slots.
   Loaded after table.js and combos.js, whose globals it uses. */
const BOXP=new THREE.Vector3(2.6,0,5.05),BOXS=1.5;
const BOX_KEY="wartable.box:"+CMD.name.toLowerCase();
let boxG=null,boxLid=null,boxTag=null,boxArt=null,boxBusy=false;
let boxCount=(()=>{try{return Number(localStorage.getItem(BOX_KEY))||0;}catch(e){return 0;}})();
const boxMouth=()=>new THREE.Vector3(BOXP.x,.7*BOXS+.3,BOXP.z);
const lcName=s=>String(s||"").toLowerCase();

function buildBox(){
  if(boxG||!scene)return;
  const W=.6,D=.46,HB=.7,HL=.1,HT=HB+HL,cut=HB/HT;
  const cloth=TEXI.cloth?new THREE.MeshStandardMaterial({map:imgTex(TEXI.cloth,true,1.5,1.5),color:0x6a5646,roughness:.9}):new THREE.MeshStandardMaterial({color:0x3a2416,roughness:.9});
  // One canvas per face shape, filled from the Commander's art crop and redrawn when that image arrives.
  const face=(w,h)=>{const c=document.createElement("canvas");c.width=Math.round(512*w/Math.max(w,h));c.height=Math.round(512*h/Math.max(w,h));
    const x=c.getContext("2d");x.fillStyle="#2a1a10";x.fillRect(0,0,c.width,c.height);return c;};
  boxArt={cv:[face(W,HT),face(D,HT),face(W,D)],tex:[]};
  const mk=(c,ry,oy)=>{const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.anisotropy=8;t.repeat.set(1,ry);t.offset.set(0,oy);boxArt.tex.push(t);
    const o={map:t,roughness:.72,metalness:0,envMapIntensity:.6};
    if(TEXI.clothN){o.normalMap=imgTex(TEXI.clothN,false,2,2*ry);o.normalScale=new THREE.Vector2(.5,.5);}
    return new THREE.MeshStandardMaterial(o);};
  const fB=mk(boxArt.cv[0],cut,0),fL=mk(boxArt.cv[0],1-cut,cut),sB=mk(boxArt.cv[1],cut,0),sL=mk(boxArt.cv[1],1-cut,cut),tp=mk(boxArt.cv[2],1,0);
  boxG=new THREE.Group();boxG.position.copy(BOXP);boxG.rotation.y=-.22;boxG.scale.setScalar(BOXS);
  const body=new THREE.Mesh(new THREE.BoxGeometry(W,HB,D),[sB,sB,cloth,cloth,fB,fB]);body.position.y=HB/2;boxG.add(body);
  // The inside, seen when the lid is up: a dark well with the edges of stacked cards.
  const inside=new THREE.Mesh(new THREE.PlaneGeometry(W-.06,D-.06),new THREE.MeshBasicMaterial({map:canvasTex(128,128,(x,w,h)=>{x.fillStyle="#120a05";x.fillRect(0,0,w,h);
    for(let k=0;k<26;k++){x.fillStyle=k%2?"#cfc3a4":"#8d8268";x.fillRect(8,18+k*3.6,w-16,2.2);}})}));
  inside.rotation.x=-Math.PI/2;inside.position.y=HB+.001;boxG.add(inside);
  boxLid=new THREE.Group();boxLid.position.set(0,HB,-D/2);
  const lid=new THREE.Mesh(new THREE.BoxGeometry(W+.02,HL,D+.02),[sL,sL,tp,cloth,fL,fL]);lid.position.set(0,HL/2,D/2);boxLid.add(lid);
  const clasp=new THREE.Mesh(new THREE.BoxGeometry(.09,.09,.02),brassM);clasp.position.set(0,.01,D+.02);boxLid.add(clasp);
  boxG.add(boxLid);shade(boxG);inside.castShadow=false;scene.add(boxG);
  boxTag=canvasPlane(1.5,.4,450,120);boxTag.mesh.position.set(BOXP.x+.1,.012,BOXP.z+.8);scene.add(boxTag.mesh);
  drawBox();loadBoxArt();
}
/* Scryfall's art crop of the Commander, wrapped round all four sides and the lid, with darkened, rubbed edges. */
function loadBoxArt(){
  const u=CMD.img||IMG[CMD.name];if(!u||!boxArt)return;
  const im=new Image();im.crossOrigin="anonymous";im.onload=()=>drawBoxArt(im);im.src=imgSize(u,"art_crop");
}
function drawBoxArt(im){
  const iw=im.naturalWidth||im.width,ih=im.naturalHeight||im.height;
  boxArt.cv.forEach(c=>{const x=c.getContext("2d"),W=c.width,H=c.height,ar=W/H;let sw=iw,sh=iw/ar;if(sh>ih){sh=ih;sw=ih*ar;}
    x.drawImage(im,(iw-sw)/2,(ih-sh)/2,sw,sh,0,0,W,H);
    const e=Math.max(W,H)*.09;
    [[0,0,W,e,0,1],[0,H-e,W,e,0,-1],[0,0,e,H,1,0],[W-e,0,e,H,-1,0]].forEach(q=>{const g=q[4]?x.createLinearGradient(q[4]>0?0:W,0,q[4]>0?e:W-e,0):x.createLinearGradient(0,q[5]>0?0:H,0,q[5]>0?e:H-e);
      g.addColorStop(0,"rgba(30,18,8,.55)");g.addColorStop(1,"rgba(30,18,8,0)");x.fillStyle=g;x.fillRect(q[0],q[1],q[2],q[3]);});});
  boxArt.tex.forEach(t=>{t.needsUpdate=true;});
}
/* The paper tag in front: "Deck box", and how many cards were last saved into it. */
function drawBox(){
  if(!boxTag)return;const x=boxTag.ctx;paperTag(x,450,120);x.textAlign="center";x.textBaseline="middle";x.fillStyle=PAPER_INK;
  x.font="italic 40px 'IM Fell English', Georgia, serif";x.fillText("Deck box",225,38);
  x.font="700 25px 'Alegreya Sans', sans-serif";x.fillText(boxCount?plural(boxCount,"card")+" saved":"Empty. Save the deck to fill it.",225,84);
  boxTag.tex.needsUpdate=true;
}
function lidTo(open,done){const a0=boxLid.rotation.x,a1=open?-1.95:0;tween(open?380:460,k=>{boxLid.rotation.x=a0+(a1-a0)*(open?ease(k):bounce(k));},done);}
const tableIds=()=>order.filter(i=>{const P=pieces.get(i);return P&&!P.gone;});

/* Every card on the table lifts, stands upright and drops into the box, one after another; then the lid shuts. */
function sweepIntoBox(done){
  const list=tableIds();
  if(!boxG||!list.length||still){done&&done();return;}
  boxBusy=true;stopAuto();clearHand();clearOpening();if(sel!=null)select(null);
  touchedCam();flyTo(new THREE.Vector3(1.4,0,3.0),10.5,50*DEG,0);
  const m=boxMouth();
  lidTo(true,()=>{
    list.forEach((i,k)=>{const P=pieces.get(i);if(!P)return;P.boxed=true;P.strip.mesh.visible=false;P.frame.visible=false;
      const p0=P.g.position.clone(),mid=p0.clone().lerp(m,.5);mid.y=2.2+(k%3)*.25;const a=new THREE.Vector3(),b=new THREE.Vector3();
      tween(560,t=>{const e=easeIO(t);a.lerpVectors(p0,mid,e);b.lerpVectors(mid,m,e);P.g.position.lerpVectors(a,b,e);
          P.card.rotation.x=Math.PI/2*e;P.g.rotation.y=boxG.rotation.y*e+Math.sin(e*Math.PI)*.6;P.g.scale.setScalar(1-.25*e);
          if(t>.9)P.g.position.y=m.y-(t-.9)/.1*.6;},
        ()=>{P.g.visible=false;boxG.position.y=.03;tween(140,q=>{boxG.position.y=.03*(1-q);});clack(120);},k*75);});
    tween(1,()=>{},()=>lidTo(false,()=>{boxBusy=false;done&&done();}),list.length*75+650);
  });
}
/* The lid opens and the cards come out of the box into their slots, one after another. A card not yet on the table is laid there. */
function dealOutOfBox(ids,done,gap){
  if(!boxG){done&&done();return;}
  boxBusy=true;const m=boxMouth(),step=gap||95;
  lidTo(true,()=>{
    ids.forEach((i,k)=>tween(1,()=>{},()=>{
      let P=pieces.get(i);
      if(!P){if(!deck.has(i)){deck.add(i);order.push(i);}P=spawnPiece(C[i],true);}
      P.g.visible=true;P.g.scale.setScalar(1);P.g.rotation.y=boxG.rotation.y;P.card.rotation.x=0;P.g.position.set(m.x,0,m.z);P.boxed=false;P.drop=.75;
      tween(520,t=>{P.drop=.75*(1-t)+Math.sin(t*Math.PI)*.5;P.g.rotation.y=boxG.rotation.y*(1-ease(t));});clack(150);
      if(k%6===0&&ready3d)refreshData();
    },k*step));
    tween(1,()=>{},()=>lidTo(false,()=>{boxBusy=false;done&&done();}),ids.length*step+700);
  });
}

/* Saving: into the box, the real save, and back out again. realSave resolves true when the deck reached My decks. */
async function saveWithBox(realSave){
  if(boxBusy||busy)return;
  const list=tableIds();
  if(!list.length)return realSave();
  say(["Into the box they go: "+plural(list.length,"card")+", saved under "+CMDN+"."]);stamp("");
  await new Promise(r=>sweepIntoBox(r));
  boxBusy=true;let ok=false;try{ok=await realSave();}catch(e){ok=false;}
  if(ok){boxCount=list.length;try{localStorage.setItem(BOX_KEY,String(boxCount));}catch(e){}drawBox();}
  say([ok?"Saved to My decks. Out they come again so you can keep working.":"The save did not go through, so the cards come back out as they were."]);
  await new Promise(r=>dealOutOfBox(list,r,45));
  ui();
}

/* Opening a deck from My decks. The Professor arranges the areas for this deck: one for each job it fills, sized to its count,
   the largest laid out first. */
async function openFromMyDecks(deckId){
  const slug=CFG.slug||"the-game-lodge";
  let d=null;
  try{const r=await fetch("/api/store/"+encodeURIComponent(slug)+"/professor/deck-editor?deckId="+encodeURIComponent(deckId),{credentials:"include",headers:{Accept:"application/json"}});
    if(r.status===401){say(["Sign in to open your saved deck here."]);return;}
    const j=await r.json().catch(()=>null);d=j&&j.deck;if(!r.ok||!d)throw new Error("not found");
  }catch(e){say(["I could not open that deck just now. It is still safe in My decks."]);return;}
  if(d.commander&&lcName(d.commander.name)!==lcName(CMD.name)){say(["That deck is led by "+d.commander.name+", not "+CMDN+". Open it from My decks with its own commander."]);return;}
  const want=(d.cards||[]).filter(c=>c.board==="mainboard"&&!c.isLand).map(c=>String(c.name).split(" // ")[0]);
  // Cards the pool does not hold are fetched from the catalogue and given their area by what they do.
  const missing=want.filter(n=>!byName(n));
  for(let k=0;k<missing.length;k+=70){const ds=await scryNames(missing.slice(k,k+70));(ds||[]).filter(legal).forEach(adopt);}
  const list=[...new Set(want.map(n=>byName(n)).filter(Boolean).map(c=>c.i))];
  if(!list.length){say(["That deck has no spells I can lay out."]);return;}
  try{history.replaceState(null,"",location.pathname+location.search.replace(/([?&])deck=[^&]*&?/,"$1").replace(/[?&]$/,""));}catch(e){}

  // Clear the table and hide every area; the closed box waits on the map. No hand is dealt until the cards are out.
  boxBusy=true;stopAuto();clearHand();clearOpening();[...deck].forEach(i=>remove(i,true));paused.clear();order=[];sel=null;swapOut=null;fork=null;
  phase="build";begun=true;$("study").hidden=true;$("planActs").hidden=true;$("planBox").open=false;$("ranksPanel").open=false;
  if(d.deckName){cname=d.deckName.slice(0,26);$("cname").value=cname;}
  const need=R.map((g,r)=>list.filter(i=>C[i].r===r).length);
  R.forEach((g,r)=>{g.t=need[r];rv[r]=0;});TOTAL=need.reduce((a,b)=>a+b,0);
  const seq=R.map((g,r)=>r).filter(r=>need[r]).sort((a,b)=>need[b]-need[a]);
  layoutOrder=seq.map(r=>R[r].key).concat(LAYOUT_ORDER.filter(k=>!seq.some(r=>R[r].key===k)));
  layout();mapDirty=true;placeStations();ui();
  say(["Reading "+(d.deckName||"your deck")+": "+plural(list.length,"card")+". Give me a moment to see how it wants to be laid out."]);stamp("");
  touchedCam();flyTo(new THREE.Vector3(1.6,0,3.6),8.5,48*DEG,0);
  await new Promise(r=>tween(900,k=>{boxG.rotation.z=Math.sin(k*Math.PI*5)*.03*(1-k);},r));
  boxG.rotation.z=0;homeView();
  // The areas ink in one at a time, largest first, as he calls out each count.
  const counts=[];
  for(const r of seq){
    await new Promise(res=>setTimeout(res,still?0:330));
    tween(380,u=>{rv[r]=ease(u);mapDirty=true;});counts.push((counts.length?need[r]:plural(need[r],"card"))+" for "+R[r].n.toLowerCase());
    say(["I read it as "+counts.join(", ")+"."]);clack(120);
  }
  await new Promise(res=>setTimeout(res,still?0:600));
  say(["That is the layout. Dealing from the box."]);
  const sorted=seq.flatMap(r=>list.filter(i=>C[i].r===r));
  await new Promise(r=>dealOutOfBox(sorted,r));
  boxBusy=false;
  boxCount=sorted.length;try{localStorage.setItem(BOX_KEY,String(boxCount));}catch(e){}drawBox();
  focus=Math.max(0,R.findIndex((g,r)=>g.on&&count(r)<g.t));wasDone=done();
  say(["All "+plural(sorted.length,"card")+" are out and in their areas.","Hover any card, or ask me what to change."]);
  ui();
}

if(ready3d)buildBox();
if(CFG.deckId){const go=()=>{if(!ready3d||!boxG){setTimeout(go,250);return;}openFromMyDecks(CFG.deckId);};go();}
