/* The shop floor: the Lodge's real stock, each card in the case shelf or binder it really sits in, the store's real cart and
   checkout, the deck's cards glowing where they can be found, every Sol Ring for sale in the fire, and the ancient book's
   ledger of saved decks. Loaded after world.js and study.js. */
const SHELVES=[["1-1","White"],["1-2","Blue"],["2-1","Black"],["2-2","Red"],["3-1","Green"],["3-2","Multicolor"],["4-1","Colorless & artifacts"],["4-2","Lands"]];
const BINDERS=[["W","White",0xe6dfcc],["U","Blue",0x2a549c],["B","Black",0x1a1a20],["R","Red",0xa52b26],["G","Green",0x2a7a45],["Guilds","Two-color (guilds)",0x6d4490],["Wedges","Three+ colors",0xb09a62],["Colorless","Colorless & artifacts",0x8f8a82],["Lands","Lands",0x7c5128]];
const SHOP_SLUG=CFG.slug||"the-game-lodge";
const CART_KEY="cs9k-cart:"+SHOP_SLUG;
let shopRows=[],shopByName=new Map(),shopState="none",shelves=[],binderObjs=new Map(),invPicks=[],hoverInv=null,binderOpen=null,binderPage=0,lodgeReady=false;
const caseGroups=[];
const cash=v=>v==null||!(v>0)?"price on request":"$"+Number(v).toFixed(2);
/* "Solitude (Borderless)" and "Kefka, Court Mage (0543) (Surge Foil)" are printings of the card the deck names. */
const nameKey=n=>String(n||"").split(" // ")[0].replace(/(\s*\([^)]*\))+\s*$/,"").trim().toLowerCase();
const binderRows=id=>id==="__sol"?solRows():shopRows.filter(r=>r.loc==="Binder "+id).sort((a,b)=>a.name.localeCompare(b.name));
const solRows=()=>(shopByName.get("sol ring")||[]).slice().sort((a,b)=>(a.price||0)-(b.price||0));
const rowLine=r=>[r.set,r.cond,r.finish].filter(Boolean).join(" · ");

/* ----- the store's stock ----- */
async function loadShop(){
  shopState="loading";
  try{const r=await fetch("/api/store/"+encodeURIComponent(SHOP_SLUG)+"/war-table/shop",{headers:{Accept:"application/json"}});
    const j=await r.json();if(!r.ok||!j||!Array.isArray(j.rows))throw new Error("no rows");
    shopRows=j.rows.filter(r=>r.qty>0);shopByName=new Map();shopRows.forEach(r=>{const k=nameKey(r.name);if(!shopByName.has(k))shopByName.set(k,[]);shopByName.get(k).push(r);});
    shopState="ready";
  }catch(e){shopState="failed";shopRows=[];}
}
/* A card face for a shelf: drawn in paper first, the real image painted over it as soon as it arrives. */
const invTexCache=new Map();
function invTex(row){
  if(invTexCache.has(row.id))return invTexCache.get(row.id);
  const t=canvasTex(320,446,(x,W,H)=>{x.fillStyle="#1d140c";rr(x,0,0,W,H,16);x.fill();x.fillStyle="#efe3c4";rr(x,12,12,W-24,H-24,10);x.fill();
    x.fillStyle="#2b1c0a";x.font="italic 26px 'IM Fell English', Georgia, serif";x.textAlign="center";x.textBaseline="middle";wrapText(x,row.name,W/2,H/2-20,W-50,30);});
  t.anisotropy=maxAniso;invTexCache.set(row.id,t);
  if(row.img){const im=new Image();im.crossOrigin="anonymous";im.onload=()=>{const x=t.image.getContext("2d");x.clearRect(0,0,320,446);x.save();rr(x,0,0,320,446,16);x.clip();x.drawImage(im,0,0,320,446);x.restore();t.needsUpdate=true;};im.src=row.img;}
  return t;
}

/* ----- building the cases and the binder tables ----- */
function brassLabel(w,h,lines){const t=canvasTex(Math.round(w*90),Math.round(h*90),(x,W,H)=>{const g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,"#d9bb72");g.addColorStop(.5,"#b8954a");g.addColorStop(1,"#8f6f30");x.fillStyle=g;x.fillRect(0,0,W,H);x.strokeStyle="#4a3814";x.lineWidth=4;x.strokeRect(4,4,W-8,H-8);
    x.fillStyle="#2a1c08";x.textAlign="center";x.textBaseline="middle";lines.forEach((l,i)=>{x.font=(i?"500 ":"700 ")+Math.round(H*(lines.length>1?(i?.26:.36):.5))+"px 'Alegreya Sans', sans-serif";x.fillText(l,W/2,H*(lines.length>1?(i?.7:.34):.54));});});
  return new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:t,color:new THREE.Color(.82,.82,.82)}));}
const glowTex=()=>canvasTex(128,180,(x,W,H)=>{x.clearRect(0,0,W,H);for(let k=0;k<14;k++){x.strokeStyle="rgba(255,214,120,"+(.05+k*.045)+")";x.lineWidth=(14-k)*1.6;rr(x,14,14,W-28,H-28,10);x.stroke();}});
async function buildShop(){
  await loadShop();
  const {D:WD,L:WL,K:WK2}=WOOD,add=addTo,gTex=glowTex();
  const glass=new THREE.MeshPhysicalMaterial({color:0xffffff,transparent:true,opacity:.07,roughness:0,metalness:0,envMapIntensity:.9,depthWrite:false});
  // The reflections on the doors stay faint, so the glass never makes a card hard to read.
  const sheen=new THREE.MeshBasicMaterial({map:sheenTex,transparent:true,opacity:.45,depthWrite:false});
  const arrowTex=d=>canvasTex(96,96,(x,W,H)=>{x.clearRect(0,0,W,H);const g=x.createRadialGradient(48,40,6,48,48,46);g.addColorStop(0,"#e6c984");g.addColorStop(1,"#8f6f30");x.fillStyle=g;x.beginPath();x.arc(48,48,44,0,7);x.fill();x.strokeStyle="#3a2a10";x.lineWidth=4;x.stroke();x.fillStyle="#2a1c08";x.beginPath();x.moveTo(48+d*20,48);x.lineTo(48-d*12,26);x.lineTo(48-d*12,70);x.closePath();x.fill();});
  const felt=new THREE.MeshStandardMaterial({color:0x1c0a10,roughness:1,envMapIntensity:.02});if(TEXI.clothN){felt.normalMap=imgTex(TEXI.clothN,false,6,4);felt.normalScale=new THREE.Vector2(.5,.5);}
  const empty=shopState==="failed"?"The shop's stock could not be read just now":null;
  /* Four wood-and-glass cases on the long walls, two shelves each, in the store's shelf numbers. */
  [[1,-26,0],[1,26,1],[-1,-26,2],[-1,26,3]].forEach(def=>{const sx=def[0],zc=def[1],n=def[2],G=new THREE.Group();
    // Backed against the room model's own wall, wherever its surface is nearest behind the case.
    const wx=wallAt("x",sx,zc-8.4,zc+8.4,[1,5,10,15,17]);
    G.position.set(sx*(wx-.05),FLOORY,zc);G.rotation.y=sx>0?-Math.PI/2:Math.PI/2;G.userData.wall=wx;
    add(G,new THREE.BoxGeometry(16.9,.7,3.7),WK2,0,.35,1.85);add(G,new THREE.BoxGeometry(16,3.4,3.1),WD,0,2.4,1.55);
    for(let k=0;k<4;k++){add(G,new THREE.BoxGeometry(3.3,2.3,.14),WL,-6+k*4,2.4,3.14);add(G,new THREE.BoxGeometry(2.5,1.5,.1),WD,-6+k*4,2.4,3.22);add(G,new THREE.SphereGeometry(.11,12,8),brassM,-6+k*4,2.4,3.32);}
    add(G,profileBar(WAIST,16.6),WK2,0,4.1,3.1);
    add(G,new THREE.BoxGeometry(16,11.1,.25),felt,0,9.75,.13);[-7.75,7.75].forEach(x=>add(G,new THREE.BoxGeometry(.5,11.1,3.1),WD,x,9.75,1.55));
    [-7.75,7.75].forEach(x=>add(G,turned(11.1,.24),WL,x,4.2,3.15));
    add(G,new THREE.BoxGeometry(15.5,.25,2.9),WD,0,4.32,1.6);add(G,new THREE.BoxGeometry(15.5,.25,2.9),WD,0,9.72,1.6);add(G,new THREE.BoxGeometry(15.5,.7,.2),WL,0,9.5,3.0);
    [-3.8,3.8].forEach(hx=>{const gl=add(G,new THREE.BoxGeometry(7.0,10.2,.05),glass,hx,9.75,3.12);gl.castShadow=false;gl.renderOrder=4;const sh=add(G,new THREE.PlaneGeometry(7.0,10.2),sheen,hx,9.75,3.16);sh.castShadow=false;sh.renderOrder=5;
      [[hx-3.62],[hx+3.62]].forEach(q=>add(G,new THREE.BoxGeometry(.3,10.8,.22),WD,q[0],9.75,3.12));[4.5,15.0].forEach(y=>add(G,new THREE.BoxGeometry(7.5,.3,.22),WD,hx,y,3.12));
      add(G,new THREE.SphereGeometry(.13,12,8),brassM,hx-Math.sign(hx)*3.3,9.2,3.3);});
    {const strip=add(G,new THREE.BoxGeometry(14.4,.1,.28),new THREE.MeshBasicMaterial({color:new THREE.Color(1.7,1.45,1.15)}),0,15.12,2.5);strip.castShadow=false;}
    add(G,new THREE.BoxGeometry(16.4,.5,3.5),WD,0,15.5,1.7);add(G,profileBar(CORNICE,17),WK2,0,15.7,3.2);
    {const sh=new THREE.Shape();sh.moveTo(-6.5,0);sh.quadraticCurveTo(0,3.0,6.5,0);sh.closePath();add(G,new THREE.ExtrudeGeometry(sh,{depth:.5,bevelEnabled:false}),WD,0,16.7,2.6);add(G,new THREE.CylinderGeometry(.55,.55,.18,24).rotateX(Math.PI/2),brassM,0,17.45,3.15);}
    [0,1].forEach(s=>{const [code,label]=SHELVES[n*2+s],baseY=s?9.85:4.45,SH={code,label,page:0,slots:[],arrows:[],all:shopRows.filter(r=>r.loc===code).sort((a,b)=>(b.price||0)-(a.price||0))};
      const pl=brassLabel(4.4,.56,[code+" · "+label]);pl.position.set(0,s?9.5:4.02,s?3.27:3.36);pl.renderOrder=7;G.add(pl);
      // Four large cards per shelf, each about 2.7 units wide, with its price and stock under it. Unlit, so the glass never dims them.
      for(let k=0;k<4;k++){const x=[-5.0,-1.95,1.95,5.0][k],card=new THREE.Mesh(cardGeo,[new THREE.MeshBasicMaterial({toneMapped:false}),edgeMat,new THREE.MeshBasicMaterial({map:backTex,toneMapped:false})]);
        card.scale.setScalar(5.0);card.position.set(x,baseY+2.45,1.1);card.rotation.x=-.1;card.renderOrder=1;G.add(card);invPicks.push(card);
        const glow=new THREE.Mesh(new THREE.PlaneGeometry(3.7,5.0),new THREE.MeshBasicMaterial({map:gTex,color:new THREE.Color(2.2,1.7,.8),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));glow.position.set(x,baseY+2.45,.98);glow.rotation.x=-.1;glow.visible=false;G.add(glow);
        const tg=canvasPlane(2.5,.55,228,50);tg.mesh.rotation.x=-.35;tg.mesh.position.set(x,baseY+.3,2.6);tg.mesh.material=new THREE.MeshBasicMaterial({map:tg.tex,toneMapped:false});G.add(tg.mesh);
        SH.slots.push({card,glow,tg,row:null});}
      [-1,1].forEach(d=>{const a=new THREE.Mesh(new THREE.CircleGeometry(.52,28),new THREE.MeshBasicMaterial({map:arrowTex(d),transparent:true,color:new THREE.Color(.9,.9,.9)}));a.position.set(d*7.42,baseY+2.45,3.3);a.userData.arrow={SH,d};a.renderOrder=6;G.add(a);invPicks.push(a);SH.arrows.push(a);});
      if(!SH.all.length){const e=canvasPlane(6.4,.7,512,56);e.ctx.fillStyle="rgba(239,228,200,.85)";e.ctx.textAlign="center";e.ctx.textBaseline="middle";e.ctx.font="italic 28px 'IM Fell English', Georgia, serif";
        e.ctx.fillText(empty||"Nothing on this shelf right now",256,30);e.tex.needsUpdate=true;e.mesh.rotation.x=0;e.mesh.material=new THREE.MeshBasicMaterial({map:e.tex,transparent:true,toneMapped:false});e.mesh.position.set(0,baseY+2.4,.4);G.add(e.mesh);}
      shelves.push(SH);setShelfPage(SH,0,true);});
    scene.add(G);caseGroups.push(G);wallPieces.push({name:"case "+SHELVES[n*2][0],obj:G,axis:"x",sign:sx});OBST.push(sx>0?[wx-4.2,wx+1,zc-8.9,zc+8.9]:[-wx-1,-wx+4.2,zc-8.9,zc+8.9]);});
  /* Two tables holding the nine binders. */
  [[-17,30,BINDERS.slice(0,5)],[17,30,BINDERS.slice(5)]].forEach(t=>{const G=new THREE.Group();G.position.set(t[0],FLOORY,t[1]);
    add(G,new THREE.BoxGeometry(15.4,.45,5.8),WL,0,6.0,0);add(G,profileBar(WAIST,15),WK2,0,5.45,2.6);add(G,new THREE.BoxGeometry(14.2,.9,4.6),WD,0,5.35,0);
    [[-6.9,-2.2],[6.9,-2.2],[-6.9,2.2],[6.9,2.2]].forEach(p=>add(G,turned(5.8,.3),WD,p[0],0,p[1]));
    t[2].forEach((b,k)=>{const n=t[2].length,B=new THREE.Group(),cm=new THREE.MeshStandardMaterial({color:new THREE.Color(b[2]),roughness:.85,envMapIntensity:.2,emissive:new THREE.Color(1,.72,.3),emissiveIntensity:0});if(TEXI.clothN){cm.normalMap=imgTex(TEXI.clothN,false,1.5,1.5);cm.normalScale=new THREE.Vector2(.8,.8);}
      add(B,new THREE.BoxGeometry(2.5,.6,3.2),cm,0,.3,0);add(B,new THREE.BoxGeometry(2.36,.46,3.0),new THREE.MeshStandardMaterial({color:0xe6dcc2,roughness:.95}),.09,.3,0);add(B,new THREE.BoxGeometry(2.5,.07,3.2),cm,0,.6,0);add(B,new THREE.CylinderGeometry(.32,.32,3.2,14).rotateX(Math.PI/2),cm,-1.25,.32,0);
      const cnt=binderRows(b[0]).length,lb=brassLabel(1.9,.9,["Binder "+b[0],plural(cnt,"card")]);lb.rotation.x=-Math.PI/2;lb.position.set(0,.65,.4);B.add(lb);
      const halo=new THREE.Mesh(new THREE.PlaneGeometry(4.2,5),new THREE.MeshBasicMaterial({map:gTex,color:new THREE.Color(2.2,1.7,.8),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));halo.rotation.x=-Math.PI/2;halo.position.y=.03;halo.visible=false;B.add(halo);
      const pk=add(B,new THREE.BoxGeometry(2.7,1.2,3.4),new THREE.MeshBasicMaterial({visible:false}),0,.6,0);pk.userData.binder=b[0];pk.castShadow=false;invPicks.push(pk);
      B.position.set(-6+(n>1?k*12/(n-1):6),6.23,.2);B.rotation.y=(vnoise(k,t[0])-.5)*.3;G.add(B);binderObjs.set(b[0],{mat:cm,halo,def:b,on:false});});
    scene.add(G);OBST.push([t[0]-8.4,t[0]+8.4,t[1]-3.6,t[1]+3.6]);});
  studyPicks.forEach(p=>invPicks.push(p));
  $("cartChip").onclick=()=>toggleCart();
  $("binderClose").onclick=closeBinder;$("binderPrev").onclick=()=>flipBinder(-1);$("binderNext").onclick=()=>flipBinder(1);
  $("ledgerClose").onclick=()=>{$("ledgerUI").hidden=true;};
  window.addEventListener("storage",e=>{if(e.key===CART_KEY)drawCart();});
  lodgeReady=true;drawCart();updateStock();
}
/* Bring a row of four onto a shelf; the arrows show whether there is a row before or after. */
function setShelfPage(SH,p,instant){
  const pages=Math.max(1,Math.ceil(SH.all.length/4));SH.page=Math.max(0,Math.min(pages-1,p));
  SH.slots.forEach((sl,k)=>{const row=SH.all[SH.page*4+k]||null;sl.row=row;sl.card.visible=!!row;sl.tg.mesh.visible=!!row;sl.card.userData.inv=row;
    if(row){sl.card.material[0].map=invTex(row);sl.card.material[0].needsUpdate=true;const x=sl.tg.ctx;paperTag(x,228,50);x.fillStyle="#2b1c0a";x.textAlign="center";x.textBaseline="middle";
      let f=24;x.font="700 "+f+"px 'Alegreya Sans', sans-serif";const t=cash(row.price)+" · "+row.qty+" left";while(x.measureText(t).width>212&&f>14){f--;x.font="700 "+f+"px 'Alegreya Sans', sans-serif";}x.fillText(t,114,26);sl.tg.tex.needsUpdate=true;
      if(!instant&&!still)tween(240,u=>{sl.card.scale.set(5.0*Math.max(.04,ease(u)),5.0,5.0);},null,k*45);}
    sl.glow.visible=!!(row&&inDeckName(row.name));});
  SH.arrows.forEach(a=>{a.visible=pages>1;a.material.opacity=(a.userData.arrow.d<0?SH.page>0:SH.page<pages-1)?1:.3;});
}

/* ----- what the deck wants, and where it can be found ----- */
function deckNames(){const s=new Set();deck.forEach(i=>s.add(nameKey(C[i].name)));return s;}
let deckNameSet=new Set();
const inDeckName=n=>deckNameSet.has(nameKey(n));
function updateStock(){
  deckNameSet=deckNames();
  const names=[...deckNameSet],have=shopState==="ready"?names.filter(n=>shopByName.has(n)).length:[...deck].filter(i=>C[i].stock).length;
  const el_=$("stockN"),text=deck.size?"Lodge has "+have+" of "+deck.size:"";
  if(el_&&el_.textContent!==text){el_.textContent=text;if(typeof fitTitle==="function")fitTitle();}
  if(!lodgeReady)return;
  shelves.forEach(SH=>SH.slots.forEach(sl=>{sl.glow.visible=!!(sl.row&&inDeckName(sl.row.name));}));
  binderObjs.forEach((b,id)=>{const on=binderRows(id).some(r=>inDeckName(r.name));b.on=on;b.halo.visible=on;if(!on)b.mat.emissiveIntensity=0;});
}
/* Stepping away from the table: each shelf turns to the row that holds a deck card. */
function onShopMode(m){
  updateStock();
  if(m==="walk"&&lodgeReady)shelves.forEach(SH=>{const i=SH.all.findIndex(r=>inDeckName(r.name));if(i>=0&&Math.floor(i/4)!==SH.page)setShelfPage(SH,Math.floor(i/4),true);});
  if(m==="table"){closeShopOverlay(true);tip.style.display="none";}
}

/* ----- the store's real cart (the same one the inventory page uses) ----- */
function readCartLines(){try{const v=JSON.parse(localStorage.getItem(CART_KEY)||"[]");return Array.isArray(v)?v.filter(l=>l&&typeof l.inventoryItemId==="string"&&typeof l.quantity==="number"):[];}catch(e){return [];}}
function writeCartLines(lines){try{if(lines.length)localStorage.setItem(CART_KEY,JSON.stringify(lines));else localStorage.removeItem(CART_KEY);}catch(e){}}
function addToCart(row){
  const lines=readCartLines(),max=Math.max(1,row.qty|0),ex=lines.find(l=>l.inventoryItemId===row.id);
  if(ex){if(ex.quantity>=max){flash(row.name+": only "+(max===1?"one copy":max+" copies")+" in stock, and "+(max===1?"it is":"they are all")+" in your cart.");return;}ex.quantity++;ex.maxQuantity=max;ex.onlineQty=row.online;}
  else lines.push({inventoryItemId:row.id,name:row.name,setName:row.set,imageUrl:row.img,unitPrice:row.price||0,quantity:1,maxQuantity:max,onlineQty:row.online,gameKey:"magic",typeLine:row.type,colorIdentity:(row.ci||"").split("").filter(Boolean)});
  writeCartLines(lines);flash(row.name+" added to your cart."+(row.qty>1?"":" That was the last copy."));drawCart();clack(220);
}
function setCartQty(id,q){let lines=readCartLines();const l=lines.find(x=>x.inventoryItemId===id);if(!l)return;if(q<=0)lines=lines.filter(x=>x!==l);else l.quantity=Math.min(q,Math.max(1,l.maxQuantity||1));writeCartLines(lines);drawCart();}
function flash(t){setPrompt(t,2400);}
let cartError="",checkoutAttempt;
function drawCart(){
  const lines=readCartLines(),n=lines.reduce((a,l)=>a+l.quantity,0),tot=Math.round(lines.reduce((a,l)=>a+l.quantity*(l.unitPrice||0),0)*100)/100;
  $("cartChip").textContent="Cart "+n+(n?" · $"+tot.toFixed(2):"");
  const P=$("cartPanel");if(P.hidden)return;P.textContent="";P.appendChild(el("h3","","Your cart"));
  if(!lines.length)P.appendChild(el("p","cart-note","Empty. Click a card in a case or a binder, or a Sol Ring in the fire, to add it."));
  lines.forEach(l=>{const r=el("div","cart-row");r.append(el("span","",l.name),el("span","meta",[l.setName,"$"+(l.unitPrice||0).toFixed(2)+" each",l.maxQuantity>1?l.maxQuantity+" in stock":"last copy"].filter(Boolean).join(" · ")));
    const q=el("span","qty"),minus=el("button","act","−"),plus=el("button","act","+");minus.type=plus.type="button";minus.setAttribute("aria-label","One fewer "+l.name);plus.setAttribute("aria-label","One more "+l.name);
    minus.onclick=()=>setCartQty(l.inventoryItemId,l.quantity-1);plus.onclick=()=>setCartQty(l.inventoryItemId,l.quantity+1);plus.disabled=l.quantity>=(l.maxQuantity||1);
    q.append(minus,el("b","",String(l.quantity)),plus);r.appendChild(q);P.appendChild(r);});
  if(lines.length){const t=el("div","cart-total");t.append(el("span","","Total"),el("b","","$"+tot.toFixed(2)));P.appendChild(t);}
  const acts=el("div","cart-acts");
  if(lines.length){const pay=el("button","act go","Check out");pay.type="button";pay.onclick=()=>checkout(pay);acts.appendChild(pay);}
  const full=el("a","act","Open the full cart");full.href="/s/"+encodeURIComponent(SHOP_SLUG)+"/inventory#store-cart";acts.appendChild(full);
  const close=el("button","act ghost","Close");close.type="button";close.onclick=()=>toggleCart(false);acts.appendChild(close);P.appendChild(acts);
  if(cartError)P.appendChild(el("p","cart-error",cartError));
  P.appendChild(el("p","cart-note","The same cart as the Lodge's inventory page. Prices are checked again at checkout."));
}
function toggleCart(on){const P=$("cartPanel");P.hidden=on==null?!P.hidden:!on;$("cartChip").setAttribute("aria-expanded",String(!P.hidden));cartError="";drawCart();}
async function checkout(btn){
  const lines=readCartLines();if(!lines.length)return;btn.disabled=true;btn.textContent="Opening checkout…";cartError="";
  checkoutAttempt ??= globalThis.crypto?.randomUUID?.();
  try{const r=await fetch("/api/store/"+encodeURIComponent(SHOP_SLUG)+"/cart/checkout",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({attempt:checkoutAttempt,items:lines.map(l=>({inventoryItemId:l.inventoryItemId,quantity:l.quantity,expectedPriceCents:Math.round(l.unitPrice*100)}))})});
    const j=await r.json().catch(()=>({}));
    if(j&&j.checkoutUrl){location.assign(j.checkoutUrl);return;}
    cartError=(j&&(j.error||(j.rejected&&j.rejected.length?j.rejected.map(x=>x.message).filter(Boolean).join(" "):"")))||"Checkout could not start. Open the full cart to finish there.";
  }catch(e){cartError="Checkout could not be reached. Open the full cart to finish there.";}
  drawCart();
}

/* ----- the binder window: nine pockets a page, also used for every Sol Ring for sale ----- */
function openBinder(id){binderOpen=id;binderPage=0;$("binderUI").hidden=false;drawBinder();$("binderClose").focus({preventScroll:true});}
function closeBinder(){binderOpen=null;$("binderUI").hidden=true;}
function flipBinder(d){const L=binderRows(binderOpen),pages=Math.max(1,Math.ceil(L.length/9)),n=Math.max(0,Math.min(pages-1,binderPage+d));if(n===binderPage)return;binderPage=n;
  const g=$("binderGrid");g.classList.remove("flipL","flipR");void g.offsetWidth;g.classList.add(d>0?"flipL":"flipR");drawBinder();}
function drawBinder(){
  const sol=binderOpen==="__sol",b=BINDERS.find(b=>b[0]===binderOpen),L=binderRows(binderOpen),pages=Math.max(1,Math.ceil(L.length/9));
  $("binderTitle").textContent=sol?"Every Sol Ring for sale":"Binder "+b[0]+" · "+b[1];
  $("binderPageN").textContent=L.length?"Page "+(binderPage+1)+" of "+pages+" · "+plural(L.length,sol?"listing":"card"):sol?"No Sol Ring is in stock right now.":shopState==="failed"?"The shop's stock could not be read just now.":"This binder is empty right now.";
  $("binderPrev").disabled=binderPage===0;$("binderNext").disabled=binderPage>=pages-1;
  const g=$("binderGrid");g.textContent="";
  for(let k=0;k<9;k++){const r=L[binderPage*9+k],want=r&&inDeckName(r.name),cell=el("button","pocket"+(want?" want":""));cell.type="button";
    if(r){if(r.img){const im=el("img");im.src=r.img;im.alt=r.name;im.loading="lazy";cell.appendChild(im);}else cell.appendChild(el("span","ph",r.name));
      cell.append(el("b","",r.name),el("span","sub",rowLine(r)),el("span","",cash(r.price)+" · "+r.qty+" left"+(want?" · in your deck":"")));
      cell.title="Add "+r.name+" to your cart";cell.onclick=()=>addToCart(r);}
    else cell.disabled=true;
    g.appendChild(cell);}
}

/* ----- the ancient book: the Professor's ledger of this player's saved decks ----- */
async function openLedger(){
  const U=$("ledgerUI"),B=$("ledgerBody");U.hidden=false;B.textContent="";B.appendChild(el("p","cart-note","Turning the pages…"));
  try{const r=await fetch("/api/store/"+encodeURIComponent(SHOP_SLUG)+"/decks",{credentials:"include",headers:{Accept:"application/json"}});
    B.textContent="";
    if(r.status===401||r.status===403){B.appendChild(el("p","","The ledger only opens for its owner. Sign in to see your saved decks."));
      const a=el("a","act go","Sign in");a.href="/sign-in?store="+encodeURIComponent(SHOP_SLUG)+"&return=1&redirect="+encodeURIComponent(location.pathname+location.search);B.appendChild(a);return;}
    const j=await r.json();const decks=(j&&j.decks)||[];
    if(!decks.length){B.appendChild(el("p","","No decks are written in the ledger yet. Build one at the war table and save it."));return;}
    const ul=el("ul");decks.forEach(d=>{const li=el("li"),name=d.deckName||d.name||d.title||"Untitled deck",cmdr=d.commanderName||(d.commander&&d.commander.name)||"";
      const t=el("span");t.append(document.createTextNode(name),el("small","",cmdr||"No commander set"));li.appendChild(t);
      const acts=el("span","cart-acts");
      if(cmdr&&d.deckId){const a=el("a","act go","Open at the war table");a.href="/s/"+encodeURIComponent(SHOP_SLUG)+"/table?commander="+encodeURIComponent(cmdr)+"&deck="+encodeURIComponent(d.deckId);acts.appendChild(a);}
      if(d.href){const a=el("a","act","My decks");a.href=d.href;acts.appendChild(a);}
      li.appendChild(acts);ul.appendChild(li);});
    B.appendChild(ul);if(j.partialFailure)B.appendChild(el("p","cart-note",j.partialFailure));
  }catch(e){B.textContent="";B.appendChild(el("p","","The ledger could not be read just now."));}
}

/* ----- pointing and clicking on foot ----- */
function invHover(force){
  if(!lodgeReady||shopOverlayOpen()||(!ptr.inside&&!force&&!walkLook.locked)){hoverInv=null;tip.style.display="none";return;}
  if(walkLook.locked)ndc.set(0,0);
  ray.setFromCamera(ndc,camera);ray.far=40;const h=ray.intersectObjects(invPicks.filter(o=>o.visible&&o.parent&&isShown(o)),false)[0];ray.far=Infinity;
  hoverInv=h?h.object:null;
  if(hoverInv){const u=hoverInv.userData,row=u.inv,ar=u.arrow,bid=u.binder,b=bid&&BINDERS.find(x=>x[0]===bid);
    tip.textContent=u.sol?"The Sol Ring in the fire. Click to see every Sol Ring for sale.":u.note?u.note:u.book?"The ancient book. Click to read your saved decks.":
      ar?(ar.d>0?"Next row of ":"Previous row of ")+ar.SH.label.toLowerCase()+" cards":row?row.name+" · "+rowLine(row)+" · "+cash(row.price)+" · "+row.qty+" in stock"+(inDeckName(row.name)?" · in your deck":"")+". Click to add to your cart.":
      "Binder "+b[0]+" · "+b[1]+": "+plural(binderRows(bid).length,"card")+". Click to flip through it.";
    tip.style.display="block";const x=walkLook.locked?stage.clientWidth/2:ptr.x,y=walkLook.locked?stage.clientHeight/2:ptr.y;
    tip.style.left=Math.max(10,Math.min(x+14,stage.clientWidth-320))+"px";tip.style.top=Math.min(y+18,stage.clientHeight-70)+"px";}
  else tip.style.display="none";
  renderer.domElement.style.cursor=hoverInv?"pointer":walkLook.locked?"none":"grab";
}
const isShown=o=>{for(let p=o;p;p=p.parent)if(p.visible===false)return false;return true;};
function invClick(){
  if(!hoverInv)return false;const u=hoverInv.userData;
  if(u.sol){openBinder("__sol");return true;}
  if(u.note){flash(u.note);return true;}
  if(u.book){openLedger();return true;}
  if(u.arrow){setShelfPage(u.arrow.SH,u.arrow.SH.page+u.arrow.d);clack(160);return true;}
  if(u.inv){addToCart(u.inv);return true;}
  if(u.binder){openBinder(u.binder);return true;}
  return false;
}
const shopOverlayOpen=()=>!$("binderUI").hidden||!$("cartPanel").hidden||!$("ledgerUI").hidden;
function closeShopOverlay(all){let closed=false;
  if(!$("binderUI").hidden){closeBinder();closed=true;if(!all)return true;}
  if(!$("ledgerUI").hidden){$("ledgerUI").hidden=true;closed=true;if(!all)return true;}
  if(!$("cartPanel").hidden){toggleCart(false);closed=true;}
  return closed;}
function lodgeTick(now){
  if(typeof studyTick==="function")studyTick(now);
  if(!lodgeReady||mode!=="walk")return;
  const pulse=.65+.35*Math.sin(now*.004);shelves.forEach(SH=>SH.slots.forEach(s=>{if(s.glow.visible)s.glow.material.opacity=pulse;}));
  binderObjs.forEach(b=>{if(b.on){b.mat.emissiveIntensity=.35*pulse;b.halo.material.opacity=pulse;}});
}
