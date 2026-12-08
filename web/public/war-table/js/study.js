/* The study's furnishings: the hearth with its pixel fire and the Lodge emblem, pilasters with three-candle sconces over the
   room model's mirror seams, merlot curtains, the parquet floor with its five-colour ring, the black lotus under glass, the
   display sword on the hearth wall and the ceiling beams. The cases and binders are in shop.js. Loaded after world.js. */
const PIXF=[];
/* A classic cellular fire on a small canvas, drawn with nearest-neighbour filtering so the pixels show. */
function mkPixFire(w,h,srcFn,decay){const c=document.createElement("canvas");c.width=w;c.height=h;const t=new THREE.CanvasTexture(c);t.magFilter=t.minFilter=THREE.NearestFilter;t.generateMipmaps=false;t.encoding=THREE.sRGBEncoding;
  const F={c,ctx:c.getContext("2d"),w,h,buf:new Uint8Array(w*h),tex:t,srcFn,decay,img:null};F.img=F.ctx.createImageData(w,h);PIXF.push(F);for(let k=0;k<h*2;k++)stepPixFire(F);return F;}
const PIXPAL=(()=>{const P=[];for(let i=0;i<37;i++){const t=i/36;P.push(i<2?[0,0,0,0]:[Math.min(255,60+t*520),Math.max(0,Math.min(255,(t-.25)*400)),Math.max(0,Math.min(255,(t-.72)*700)),Math.min(255,90+t*400)]);}return P;})();
function stepPixFire(F){const w=F.w,h=F.h,b=F.buf;for(let x=0;x<w;x++)b[(h-1)*w+x]=F.srcFn(x,w);
  for(let y=0;y<h-1;y++)for(let x=0;x<w;x++){const rn=Math.floor(Math.random()*3),v=b[(y+1)*w+x],dx=Math.max(0,Math.min(w-1,x-rn+1));b[y*w+dx]=Math.max(0,v-(Math.random()<F.decay?1+(rn&1):0));}
  if(F.inject)F.inject(F);
  const d=F.img.data;for(let i=0;i<w*h;i++){const p=PIXPAL[Math.min(36,b[i])];d[i*4]=p[0];d[i*4+1]=p[1];d[i*4+2]=p[2];d[i*4+3]=p[3];}if(F.overlay)F.overlay(F,d);F.ctx.putImageData(F.img,0,0);F.tex.needsUpdate=true;}
/* A wax candle on a brass cup with a pixel flame. */
function pixCandle(G,x,y,z,candF,h){const wax=new THREE.MeshStandardMaterial({color:0xe9dfc2,roughness:.6,emissive:0x5a3410,emissiveIntensity:.5});
  const c=new THREE.Mesh(new THREE.CylinderGeometry(.15,.17,h,12),wax);c.position.set(x,y+h/2,z);G.add(c);const p=new THREE.Mesh(new THREE.CylinderGeometry(.34,.24,.1,14),brassM);p.position.set(x,y,z);G.add(p);
  const f=new THREE.Sprite(new THREE.SpriteMaterial({map:candF.tex,color:new THREE.Color(1.9,1.6,1.2),transparent:true,depthWrite:false}));f.scale.set(.62,1.1,1);f.position.set(x,y+h+.5,z);G.add(f);}
/* A Sol Ring made of the fire's own pixels, drawn into its heat buffer so flames lick off it: it turns about its upright axis
   (near half bright, far half orange) and every 6.5 seconds it flares, swells, burns hotter and throws sparks. */
function solFire(F){const cx=31.5,cy=24,R0=12.5,pts=[];
  F.inject=F=>{const t=performance.now(),a=t*.0013,ph=(t%6500)/6500,flare=ph<.12?Math.sin(ph/.12*Math.PI):0,rr=R0*(1+.16*flare);pts.length=0;
    for(let k=0;k<150;k++){const th=k/150*Math.PI*2,x=cx+rr*Math.cos(th)*Math.cos(a),y=cy+rr*Math.sin(th),front=Math.cos(th)*Math.sin(a)>0;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(dx&&dy)continue;const X=Math.round(x+dx),Y=Math.round(y+dy);if(X<0||Y<0||X>=F.w||Y>=F.h)continue;
        F.buf[Y*F.w+X]=Math.max(F.buf[Y*F.w+X],front?15+Math.round(21*flare):9+Math.round(14*flare));pts.push(X,Y,front?1:0);}}
    if(flare>.5)for(let k=0;k<5;k++){const th=Math.random()*6.283,X=Math.round(cx+(rr+3+Math.random()*7)*Math.cos(th)),Y=Math.round(cy+(rr+3+Math.random()*7)*Math.sin(th));if(X>=0&&Y>=0&&X<F.w&&Y<F.h)F.buf[Y*F.w+X]=36;}};
  F.overlay=(F,d)=>{for(let pass=0;pass<2;pass++)for(let k=0;k<pts.length;k+=3){if(pts[k+2]!==pass)continue;const i=(pts[k+1]*F.w+pts[k])*4;if(pass){d[i]=255;d[i+1]=248;d[i+2]=196;}else{d[i]=255;d[i+1]=150;d[i+2]=36;}d[i+3]=255;}};}
function profileBar(pts,len){const sh=new THREE.Shape();pts.forEach((p,i)=>sh[i?"lineTo":"moveTo"](p[0],p[1]));sh.closePath();const g=new THREE.ExtrudeGeometry(sh,{depth:len,bevelEnabled:false});g.translate(0,0,-len/2);g.rotateY(Math.PI/2);return g;}
function turned(h,r){const P=[[0,0],[r*1.5,0],[r*1.5,h*.04],[r*1.1,h*.06],[r*1.25,h*.1],[r*.8,h*.14],[r,h*.5],[r*.8,h*.86],[r*1.25,h*.9],[r*1.1,h*.94],[r*1.5,h*.96],[r*1.5,h],[0,h]];return new THREE.LatheGeometry(P.map(p=>new THREE.Vector2(p[0],p[1])),18);}
const CORNICE=[[0,0],[.25,0],[.3,.12],[.5,.2],[.55,.38],[.8,.5],[.85,.72],[1.05,.8],[1.05,1.0],[0,1.0]], WAIST=[[0,0],[.3,0],[.42,.14],[.3,.28],[.18,.34],[0,.34]];
const addTo=(G,geo,mat,x,y,z)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x||0,y||0,z||0);m.castShadow=true;m.receiveShadow=true;G.add(m);return m;};
/* Darker, less red woods than the table's own, so the cool moonlight still reads as cool. */
let WOOD=null,candF=null,hearthF=null,fireLight=null,sheenTex=null,swordSmoke=null;
/* A puff of soot born somewhere along the blade (local y 8.8 at the guard to 16 at the point) and drifting up from there. */
function respawnSmoke(p){p.age=0;p.life=9+Math.random()*4;const along=Math.random();p.y=10.4+along*5.6;p.x=(Math.random()-.5)*(.25+(1-along)*.85);p.z=.55+Math.random()*.9;p.vy=.16+Math.random()*.12;p.sz=1.1+Math.random()*1.3;p.maxO=.55+Math.random()*.3;p.ph=Math.random()*6.3;}
const studyPicks=[];

async function buildStudy(){
  const [iEm,iEmB,gLotus,gSword]=await Promise.all([assetImg("emblem.jpg"),assetImg("emblem_bump.jpg"),assetGlb("lotus.glb"),assetGlb("sword.glb")]);
  WOOD={D:mkWood(0x3b2a22,2,1,.62),L:mkWood(0x5a4636,2,1,.6),K:mkWood(0x221913,1,1,.7)};
  candF=mkPixFire(9,16,(x,w)=>Math.abs(x-(w-1)/2)<1.6?36:0,.92);
  hearthF=mkPixFire(64,60,(x,w)=>{const e=Math.min(x,w-1-x);return e<5?e*6:36-(Math.random()<.25?14:0);},.97);
  solFire(hearthF);
  // The oil lamp on the table burns with the same pixel flame as every candle.
  if(flame&&flame.visible){flame.material.map=candF.tex;flame.material.blending=THREE.NormalBlending;flame.material.color.setRGB(1.9,1.6,1.2);flame.scale.set(.32,.56,1);flame.material.needsUpdate=true;}
  sheenTex=canvasTex(256,256,(x,W,H)=>{x.clearRect(0,0,W,H);[[30,26,.10],[84,10,.07],[170,40,.05]].forEach(b=>{const g=x.createLinearGradient(b[0],0,b[0]+b[1],0);g.addColorStop(0,"rgba(255,255,255,0)");g.addColorStop(.5,"rgba(235,242,255,"+b[2]+")");g.addColorStop(1,"rgba(255,255,255,0)");x.save();x.transform(1,0,-.45,1,60,0);x.fillStyle=g;x.fillRect(b[0],0,b[1],H);x.restore();});});
  const {D:WD,L:WL,K:WK2}=WOOD;
  // Every piece that stands against a wall is set against the room model's own wall surface, measured, not assumed.
  scene.updateMatrixWorld(true);
  const W_HEARTH=wallAt("z",-1,-9.5,9.5,[2,8,14,18]),W_BACK=wallAt("z",1,-2,2,[4,12,18]),W_PX=wallAt("x",1,-2,2,[4,12,18]),W_NX=wallAt("x",-1,-2.5,2.5,[2,6,12,18]);
  roomSet.walls={hearth:W_HEARTH,back:W_BACK,px:W_PX,nx:W_NX};
  /* --- the hearth on the far wall, over the seam, with the Lodge emblem in wood above the mantel --- */
  {const G=new THREE.Group();G.position.set(0,FLOORY,-W_HEARTH);
    const stone=(rx,ry)=>{const m=new THREE.MeshStandardMaterial({color:0xa79c90,roughness:1,envMapIntensity:.05});if(TEXI.rock){m.map=TEXI.rock.clone();m.map.wrapS=m.map.wrapT=THREE.MirroredRepeatWrapping;m.map.repeat.set(rx,ry);m.map.needsUpdate=true;}return m;};
    const soot=new THREE.MeshBasicMaterial({color:0x070504});
    addTo(G,new THREE.BoxGeometry(18,.5,6.4),stone(2.2,.8),0,.25,3.2);[-6.5,6.5].forEach(x=>addTo(G,new THREE.BoxGeometry(3.4,8.6,3.8),stone(.45,1.1),x,4.8,1.9));addTo(G,new THREE.BoxGeometry(16.4,2.3,3.8),stone(2.1,.3),0,10.25,1.9);
    addTo(G,new THREE.BoxGeometry(9.8,8.6,.3),soot,0,4.8,.3);[-4.75,4.75].forEach(x=>addTo(G,new THREE.BoxGeometry(.1,8.6,3.4),soot,x,4.8,1.9));
    addTo(G,new THREE.BoxGeometry(18.4,.6,4.8),WD,0,11.7,2.4);addTo(G,profileBar(CORNICE,17.6),WK2,0,10.7,3.8);
    addTo(G,new THREE.BoxGeometry(13.4,ROOMH-12,2.4),stone(1.7,1.15),0,12+(ROOMH-12)/2,1.2);
    const em=new THREE.MeshStandardMaterial({map:imgTex(iEm,true,1,1),bumpMap:imgTex(iEmB,false,1,1),bumpScale:.09,roughness:.55,envMapIntensity:.4});
    const disc=addTo(G,new THREE.CylinderGeometry(3.9,3.9,.5,72),[WK2,em,WK2],0,12+(ROOMH-12)/2,2.65);disc.rotation.x=Math.PI/2;disc.rotation.y=Math.PI/2;
    addTo(G,new THREE.TorusGeometry(3.95,.16,10,72),WK2,0,12+(ROOMH-12)/2,2.9);
    [[-1.6,1.1,.3],[1.5,1.15,-.25],[0,2.0,.1]].forEach(l=>{const lg=addTo(G,new THREE.CylinderGeometry(.5,.55,6.4,12),new THREE.MeshBasicMaterial({color:0x1a0d06}),l[0]*.3,l[1],1.9+l[0]*.25);lg.rotation.set(0,l[2],Math.PI/2);});
    const fp=new THREE.Mesh(new THREE.PlaneGeometry(9.2,8.4),new THREE.MeshBasicMaterial({map:hearthF.tex,color:new THREE.Color(1.9,1.5,1.15),transparent:true,depthWrite:false}));fp.position.set(0,4.7,1.7);fp.renderOrder=3;fp.userData.sol=true;G.add(fp);studyPicks.push(fp);
    [-7.4,7.4].forEach(x=>pixCandle(G,x,12.05,2.6,candF,1.5));
    fireLight=new THREE.PointLight(0xff7b2e,1.15,62,1.5);fireLight.position.set(0,3.6,6.5);G.add(fireLight);
    scene.add(G);wallPieces.push({name:"hearth",obj:G,axis:"z",sign:-1});OBST.push([-9.6,9.6,-W_HEARTH-1,-W_HEARTH+7.2]);}
  /* --- pilasters with three-candle sconces over the other three seams; one small warm light each --- */
  [[W_PX,0,-Math.PI/2],[-W_NX,0,Math.PI/2],[0,W_BACK,Math.PI]].forEach(p=>{const G=new THREE.Group();G.position.set(p[0],FLOORY,p[1]);G.rotation.y=p[2];
    addTo(G,new THREE.BoxGeometry(2.7,ROOMH,.9),WD,0,ROOMH/2,.45);addTo(G,new THREE.BoxGeometry(3.3,1.4,1.3),WK2,0,.7,.6);addTo(G,new THREE.BoxGeometry(3.3,1.0,1.3),WK2,0,ROOMH-.5,.6);addTo(G,new THREE.BoxGeometry(1.5,ROOMH-5,.14),WL,0,ROOMH/2,.95);
    addTo(G,new THREE.CylinderGeometry(.5,.5,.14,20).rotateX(Math.PI/2),brassM,0,12.2,1.0);addTo(G,new THREE.CylinderGeometry(.07,.07,1.3,8).rotateX(Math.PI/2),brassM,0,12.2,1.6);addTo(G,new THREE.CylinderGeometry(.34,.2,.3,16),brassM,0,12.35,2.2);
    addTo(G,new THREE.BoxGeometry(1.9,.1,.5),brassM,0,12.5,2.2);[-.7,0,.7].forEach((x,k)=>pixCandle(G,x,12.6,2.2,candF,k===1?1.7:1.3));
    const l=new THREE.PointLight(0xffb070,.3,60,1.3);l.position.set(0,14.4,3.2);G.add(l);scene.add(G);wallPieces.push({name:"pilaster",obj:G,axis:p[1]?"z":"x",sign:p[1]?1:Math.sign(p[0])});});
  /* --- merlot velvet curtains, drawn back from every arched window --- */
  {const cur=new THREE.MeshPhysicalMaterial({color:0x3c0a19,roughness:.92,metalness:0,sheen:.8,sheenColor:new THREE.Color(0x8a2a44),sheenRoughness:.45,envMapIntensity:.15,side:THREE.DoubleSide});
    if(TEXI.clothN){cur.normalMap=imgTex(TEXI.clothN,false,3,12);cur.normalScale=new THREE.Vector2(.55,.55);}
    const zs=[(-.5-.302)*RS,(.3065-.5)*RS];[1,-1].forEach(sx=>[zs[0],zs[1],-zs[1],-zs[0]].forEach((zc,wi)=>{if(sx>0&&wi===1)return;
      // Hung from the wall face either side of the window, at rod height.
      const w=wallAt("x",sx,zc-5,zc+5,[17.4,18.8]);
      const G=new THREE.Group();G.position.set(sx*(w-.1),FLOORY,zc);G.rotation.y=sx>0?-Math.PI/2:Math.PI/2;
      const rod=addTo(G,new THREE.CylinderGeometry(.15,.15,13.6,12),brassM,0,18.1,.5);rod.rotation.z=Math.PI/2;[-6.9,6.9].forEach(x=>addTo(G,new THREE.SphereGeometry(.3,14,10),brassM,x,18.1,.5));
      [-1,1].forEach(s=>{const g=new THREE.PlaneGeometry(3.6,17.7,30,26),pp=g.attributes.position;
        for(let i=0;i<pp.count;i++){const x=pp.getX(i),y=pp.getY(i),u=(x+1.8)/3.6,v=(y+8.85)/17.7,gt=1-.55*Math.exp(-Math.pow((v-.42)/.17,2));
          pp.setXYZ(i,x*gt+s*(1-gt)*1.3,y,.34*Math.sin(u*Math.PI*8+s)*(.55+.45*gt)+(v<.42?(.42-v)*.9:0)+.08*Math.sin(v*9+u*5));}
        g.computeVertexNormals();addTo(G,g,cur,s*5.7,18.1-8.85,.5);
        const tb=addTo(G,new THREE.TorusGeometry(.62,.07,8,20),brassM,s*6.9,18.1-17.7*(1-.42)+.1,.7);tb.rotation.y=Math.PI/2;});
      scene.add(G);wallPieces.push({name:"curtains",obj:G,axis:"x",sign:sx});}));}
  /* --- the floor: basket-weave parquet cut from the wood photo, with a five-colour marquetry ring around the table
     (ivory, blue, ebony, red and green stains, in colour-wheel order). An original pattern: no mana symbols. --- */
  if(roomSet.floor&&TEXI.wood){const tile=document.createElement("canvas");tile.width=tile.height=1024;const x=tile.getContext("2d"),im=TEXI.wood;let sd=17;const rnd=()=>(sd=(sd*16807)%2147483647)/2147483647;
    for(let cy=0;cy<4;cy++)for(let cx=0;cx<4;cx++){const horiz=(cx+cy)%2===0;for(let k=0;k<4;k++){x.save();x.translate(cx*256,cy*256);if(!horiz){x.translate(256,0);x.rotate(Math.PI/2);}
        x.beginPath();x.rect(0,k*64,256,64);x.clip();x.drawImage(im,rnd()*(im.width-300),rnd()*(im.height-90),280,70,0,k*64,256,64);
        x.fillStyle="rgba("+(rnd()<.5?"40,20,8":"255,220,170")+","+(rnd()*.16)+")";x.fillRect(0,k*64,256,64);x.strokeStyle="rgba(20,10,4,.75)";x.lineWidth=2.5;x.strokeRect(0,k*64,256,64);x.restore();}}
    const t=new THREE.CanvasTexture(tile);t.encoding=THREE.sRGBEncoding;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(2*XR/9,2*ZR/9);t.anisotropy=maxAniso;
    const fm=roomSet.floor.material;fm.map=t;fm.normalMap=null;fm.color.set(0x7d6152);fm.roughness=.5;fm.envMapIntensity=.5;fm.needsUpdate=true;
    const S=2048,A=document.createElement("canvas");A.width=A.height=S;const a=A.getContext("2d"),u=S/60,c0=S/2,r1=20.2*u,r2=24.2*u,T=-Math.PI/2,stain=["#e6d6b4","#5c7f9a","#3a2f29","#9a5a44","#6a8a5c"];
    for(let k=0;k<5;k++){const a0=T+k*Math.PI*.4-Math.PI*.2,a1=a0+Math.PI*.4,mid=(a0+a1)/2;a.fillStyle=stain[k];a.beginPath();a.arc(c0,c0,r2,a0+.02,a1-.02);a.arc(c0,c0,r1,a1-.02,a0+.02,true);a.closePath();a.fill();
      a.beginPath();a.moveTo(c0+Math.cos(mid)*(r2+3.6*u),c0+Math.sin(mid)*(r2+3.6*u));a.lineTo(c0+Math.cos(mid-.13)*(r2+.4*u),c0+Math.sin(mid-.13)*(r2+.4*u));a.lineTo(c0+Math.cos(mid+.13)*(r2+.4*u),c0+Math.sin(mid+.13)*(r2+.4*u));a.closePath();a.fill();
      a.fillStyle="#d9c08a";a.beginPath();a.moveTo(c0+Math.cos(a0)*(r1-1.6*u),c0+Math.sin(a0)*(r1-1.6*u));a.lineTo(c0+Math.cos(a0-.035)*(r2+1.2*u),c0+Math.sin(a0-.035)*(r2+1.2*u));a.lineTo(c0+Math.cos(a0+.035)*(r2+1.2*u),c0+Math.sin(a0+.035)*(r2+1.2*u));a.closePath();a.fill();
      for(let d=1;d<8;d++){const an=a0+d*Math.PI*.05;a.fillStyle="#d9c08a";a.beginPath();a.arc(c0+Math.cos(an)*(r1+r2)/2,c0+Math.sin(an)*(r1+r2)/2,(d===4?.32:.14)*u,0,7);a.fill();}}
    a.strokeStyle="#1d1512";a.lineWidth=.42*u;[r1,r2].forEach(r=>{a.beginPath();a.arc(c0,c0,r,0,7);a.stroke();});a.strokeStyle="#d9c08a";a.lineWidth=.14*u;[r1-.5*u,r2+.5*u].forEach(r=>{a.beginPath();a.arc(c0,c0,r,0,7);a.stroke();});
    const B=document.createElement("canvas");B.width=B.height=S;const b=B.getContext("2d");b.drawImage(A,0,0);b.globalCompositeOperation="multiply";b.globalAlpha=.9;b.fillStyle=b.createPattern(im,"repeat");b.fillRect(0,0,S,S);b.globalAlpha=1;b.globalCompositeOperation="destination-in";b.drawImage(A,0,0);
    const mt=new THREE.CanvasTexture(B);mt.encoding=THREE.sRGBEncoding;mt.anisotropy=maxAniso;
    const med=new THREE.Mesh(new THREE.PlaneGeometry(60,60),new THREE.MeshStandardMaterial({map:mt,transparent:true,roughness:.45,envMapIntensity:.5,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));med.rotation.x=-Math.PI/2;med.position.y=FLOORY+.05;med.receiveShadow=true;scene.add(med);
    const band=mkWood(0x24150d,6,1,.5);[[0,-ZR+6.5,2*XR-13,.9],[0,ZR-6.5,2*XR-13,.9],[-XR+6.5,0,.9,2*ZR-13],[XR-6.5,0,.9,2*ZR-13]].forEach(q=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(q[2],q[3]),band);m.rotation.x=-Math.PI/2;m.position.set(q[0],FLOORY+.045,q[1]);m.receiveShadow=true;scene.add(m);});}
  /* --- the black lotus under a glass dome, on a turned pedestal beneath the left wall's candles. The bell stops short of
     the sconce, so the glass no longer swallows the candles. Display only. --- */
  {const G=new THREE.Group();G.position.set(-(W_NX-2.2),FLOORY,0);G.rotation.y=Math.PI/2;
    addTo(G,new THREE.CylinderGeometry(1.75,1.95,.5,8),WK2,0,.25,0);addTo(G,turned(6.2,.62),WD,0,.5,0);addTo(G,new THREE.CylinderGeometry(1.72,1.4,.45,8),WK2,0,6.9,0);addTo(G,new THREE.CylinderGeometry(1.5,1.5,.14,40),brassM,0,7.2,0);
    if(gLotus&&roomSet.models)roomSet.models.lotus=gLotus;
    if(gLotus){fitModel(gLotus,2.45);gLotus.traverse(o=>{if(o.isMesh){o.castShadow=true;o.material.roughness=.7;o.material.metalness=0;o.material.envMapIntensity=.35;if(o.material.map)o.material.map.anisotropy=maxAniso;}});gLotus.position.y+=7.28;G.add(gLotus);}
    const dp=[[1.38,0],[1.38,1.85]];for(let k=1;k<=10;k++){const an=k/10*Math.PI/2;dp.push([1.38*Math.cos(an),1.85+1.38*Math.sin(an)]);}
    const dome=addTo(G,new THREE.LatheGeometry(dp.map(p=>new THREE.Vector2(p[0],p[1])),48),new THREE.MeshPhysicalMaterial({color:0xffffff,transparent:true,opacity:.1,roughness:0,metalness:0,envMapIntensity:1.6,side:THREE.DoubleSide,depthWrite:false}),0,7.28,0);dome.castShadow=false;dome.renderOrder=5;
    const hl=addTo(G,new THREE.CylinderGeometry(1.39,1.39,2.15,48,1,true,-.5,.5),new THREE.MeshBasicMaterial({map:sheenTex,transparent:true,opacity:.9,depthWrite:false,side:THREE.DoubleSide}),0,8.4,0);hl.castShadow=false;hl.renderOrder=6;
    addTo(G,new THREE.SphereGeometry(.14,14,10),brassM,0,10.55,0);
    const ll=new THREE.PointLight(0xb9a8ff,.55,16,1.6);ll.position.set(0,9.5,1.8);G.add(ll);
    const pk=addTo(G,new THREE.CylinderGeometry(2.1,2.1,6,12),new THREE.MeshBasicMaterial({visible:false}),0,10,0);pk.castShadow=false;pk.userData.note="Black Lotus, under glass. Not for sale.";studyPicks.push(pk);
    scene.add(G);wallPieces.push({name:"lotus pedestal",obj:G,axis:"x",sign:-1});OBST.push([-W_NX-1,-W_NX+4.6,-2.5,2.5]);}
  /* --- a display sword on the hearth wall, left of the fireplace as you face it. Tip up, sunk to its midplane in the
     wall, with slow black smoke rising off the blade. --- */
  if(gSword){const G=new THREE.Group();G.position.set(-12.6,FLOORY,-W_HEARTH);
    fitModel(gSword,11);gSword.updateMatrixWorld(true);const bb=new THREE.Box3().setFromObject(gSword);
    gSword.position.sub(new THREE.Vector3((bb.min.x+bb.max.x)/2,bb.min.y,(bb.min.z+bb.max.z)/2));
    const hold=new THREE.Group();hold.add(gSword);hold.rotation.x=Math.PI;hold.position.set(0,16.5,-.85);G.add(hold);
    gSword.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;[].concat(o.material).forEach(m=>{if(m.map)m.map.anisotropy=maxAniso;m.envMapIntensity=.45;});}});
    const puff=canvasTex(64,64,(x,W,H)=>{const g=x.createRadialGradient(32,32,1,32,32,31);g.addColorStop(0,"rgba(8,8,10,.95)");g.addColorStop(.28,"rgba(22,22,26,.8)");g.addColorStop(.55,"rgba(48,48,54,.45)");g.addColorStop(.8,"rgba(70,70,76,.16)");g.addColorStop(1,"rgba(0,0,0,0)");x.fillStyle=g;x.fillRect(0,0,W,H);});
    swordSmoke=[];for(let i=0;i<48;i++){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:puff,transparent:true,depthWrite:false,opacity:0}));s.center.set(.5,.5);G.add(s);
      const p={s};respawnSmoke(p);p.age=Math.random()*p.life;p.y+=p.vy*p.age;swordSmoke.push(p);}
    scene.add(G);wallPieces.push({name:"sword",obj:G,axis:"z",sign:-1});}
  /* --- ceiling beams (hidden at the table, where the ceiling is cut away) --- */
  beamsG=new THREE.Group();for(let z=-42;z<=42;z+=14){const b=new THREE.Mesh(new THREE.BoxGeometry(2*XR,1.1,1.5),WK2);b.position.set(0,FLOORY+ROOMH-.55,z);beamsG.add(b);}
  [-13,13].forEach(x=>{const b=new THREE.Mesh(new THREE.BoxGeometry(1.5,1.4,2*ZR),WK2);b.position.set(x,FLOORY+ROOMH-.7,0);beamsG.add(b);});beamsG.visible=mode==="walk";scene.add(beamsG);
  if(typeof buildShop==="function")await buildShop();
}
/* Every frame: step the pixel fires (every 80 ms) and flicker the hearth light. */
function studyTick(now){
  if(now-(studyTick.t||0)>80){studyTick.t=now;PIXF.forEach(stepPixFire);}
  if(fireLight)fireLight.intensity=1.1+.18*Math.sin(now*.011)+.12*Math.sin(now*.027+1);
  if(swordSmoke){const dt=Math.min(.05,(now-(studyTick.s||now))/1000);studyTick.s=now;swordSmoke.forEach(p=>{p.age+=dt;p.y+=p.vy*dt;p.x+=Math.sin(now*.0007+p.ph)*.12*dt;p.z+=Math.cos(now*.0005+p.ph)*.05*dt;
    const u=p.age/p.life;p.s.position.set(p.x,p.y,p.z);p.s.material.opacity=(u<.12?u/.12:Math.max(0,1-(u-.12)/.88))*p.maxO;p.s.scale.setScalar(p.sz*(.65+u*1.6));if(p.age>=p.life)respawnSmoke(p);});}
}
