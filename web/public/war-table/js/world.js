/* The Lodge around the war table: a study built from four mirrored quarters of the owner's room model, a doorway broken
   through one window, a rock passage and a cave with an altar and the ancient book. One scene, two modes: on foot ("walk")
   and at the table ("table", the deck-building camera and panels). Loaded after table.js, combos.js, box.js and lodge.js,
   whose globals it uses. Units are table units (7 = one metre); the tabletop is y 0. */
const FLOORY=-7.54, EYE=11.5, RS=52, CVS=90;
/* The broken-through window: the whole window, floor to the crown of its arch, is cut away. */
const DOOR={z0:(.222-.5)*RS,z1:(.392-.5)*RS,top:FLOORY+(.3665-.025)*RS-1.0,x:(.384+.346)*RS};
const TUN={x0:DOOR.x+1.5,x1:95,zc:(DOOR.z0+DOOR.z1)/2}, CAVE={px:TUN.x1+.40*CVS,py:FLOORY-.7,pz:(DOOR.z0+DOOR.z1)/2};
const XR=(.384+.346)*RS-1.0, ZR=(.5+.467)*RS-.9, ROOMH=(.455-.025)*RS-1.3;
const tunZ=x=>{const t=Math.max(0,Math.min(1,(x-TUN.x0)/(TUN.x1-TUN.x0)));return TUN.zc+3.2*Math.sin(2*Math.PI*t)*Math.sin(Math.PI*t);};
const c2w=(x,y,z)=>new THREE.Vector3(CAVE.px-z*CVS,CAVE.py+y*CVS,CAVE.pz+x*CVS);
const ALTAR=c2w(-.04,.082,-.27);
/* The scanned stone arch (Poly Haven's Modular Fort gate), in its own metres: the slab is 2.68 thick (x) and 7.42 wide (z);
   the opening runs from a 0.28 threshold to a 5.74 apex and is 3.48 wide. door and cave are the scales used at each end:
   in the study the arch fills the window it replaces, as wide as the window and up into its arch. */
const ARCH={half:1.34,threshold:.28,apex:5.74,halfOpen:1.74,
  door:{x:2.6,y:(DOOR.top-FLOORY)/(5.74-.28),z:(DOOR.z1-DOOR.z0-.2)/(2*1.74)},cave:4};
let archTpl=null;
/* Set an arch with its room-side face at x=face, its threshold on the floor (or the given floor height). s is a scale or {x,y,z}. */
function placeArch(obj,s,face,z,floorY,dir){const S=typeof s==="number"?{x:s,y:s,z:s}:s;obj.scale.set(S.x,S.y,S.z);
  obj.position.set(face+(dir||1)*ARCH.half*S.x,(floorY==null?FLOORY:floorY)-ARCH.threshold*S.y,z);
  obj.traverse(o=>{if(o.isMesh){o.castShadow=o.receiveShadow=true;[].concat(o.material).forEach(m=>{m.envMapIntensity=.25;if(m.map)m.map.anisotropy=maxAniso;});}});scene.add(obj);return obj;}
/* How far the room model's wall surface is from the centre line along one axis, sampled across a span and at several
   heights. The nearest point wins, so furniture backed against the wall never sinks into it. */
function wallAt(axis,sign,from,to,heights){
  const rc=new THREE.Raycaster(),Q=roomSet.quarters||[];let best=Infinity;
  for(let t=0;t<=8;t++){const a=from+(to-from)*t/8;for(const h of heights){
    rc.set(axis==="x"?new THREE.Vector3(0,FLOORY+h,a):new THREE.Vector3(a,FLOORY+h,0),axis==="x"?new THREE.Vector3(sign,0,0):new THREE.Vector3(0,0,sign));rc.far=120;
    const hit=rc.intersectObjects(Q,false)[0];if(hit)best=Math.min(best,Math.abs(axis==="x"?hit.point.x:hit.point.z));}}
  return best===Infinity?(axis==="x"?XR+1:ZR+.9):best;
}
/* The table's own footprint on the floor, and furniture that blocks walking: [x0,x1,z0,z1]. */
const TABLE_HALF={x:14.6,z:13.6},TABLE_EDGE={x:12.6,z:11.75};
const OBST=[];
/* Furniture set against a wall, for the model check: {name, obj, axis, sign}. */
const wallPieces=[];
let mode="table", worldReady=false, caveH=null, caveState="none", roomSet={}, beamsG=null, glowBits=[], motes=null, bookG=null;
const caveLights=[];
const WK={x:0,z:40,y:FLOORY,yaw:0,pitch:-.06,bob:0,step:0};
window.WT_MODE="table";

/* ----- where you can stand ----- */
function caveHeight(wx,wz){
  if(!caveH)return null;const mz=(CAVE.px-wx)/CVS,mx=(wz-CAVE.pz)/CVS,fi=(mx+.5)*96-.5,fj=(mz+.5)*96-.5,i=Math.floor(fi),j=Math.floor(fj);
  if(i<0||j<0||i>94||j>94)return null;const a=caveH[j*96+i],b=caveH[j*96+i+1],c=caveH[(j+1)*96+i],d=caveH[(j+1)*96+i+1];
  if(a===255||b===255||c===255||d===255)return null;const u=fi-i,v=fj-j;return CAVE.py+((a*(1-u)+b*u)*(1-v)+(c*(1-u)+d*u)*v)/254*.45*CVS;
}
/* The floor height at a spot, or null if you cannot stand there. `step` is how far up you may climb from `fromY`. */
function groundAt(x,z,fromY,step){
  const m=1.6;
  if(Math.abs(x)<=DOOR.x-m&&Math.abs(z)<=(.5+.467)*RS-m){
    if(Math.abs(x)<TABLE_HALF.x&&Math.abs(z)<TABLE_HALF.z)return null;
    if(OBST.some(o=>x>o[0]-.9&&x<o[1]+.9&&z>o[2]-.9&&z<o[3]+.9))return null;
    return FLOORY;
  }
  if(x>DOOR.x-m-.1&&x<=TUN.x1+2){const hw=x<DOOR.x+3?(DOOR.z1-DOOR.z0)/2-m:4.6;if(Math.abs(z-(x<DOOR.x+3?TUN.zc:tunZ(x)))<hw)return FLOORY;}
  // The cave-mouth arch's slab: only its opening can be walked through.
  if(x>TUN.x1-1.2&&x<TUN.x1-1+2*ARCH.half*ARCH.cave+.2&&Math.abs(z-TUN.zc)>ARCH.halfOpen*ARCH.cave-1)return null;
  if(x>TUN.x1-3){const h=caveHeight(x,z);if(h!==null&&h-fromY<=(step||0)*1.15+.06)return h;}
  return null;
}
function vnoise(a,b){const s=Math.sin(a*127.1+b*311.7)*43758.5453;return s-Math.floor(s);}
function snoise(a,b){const i=Math.floor(a),j=Math.floor(b),u=a-i,v=b-j,f=t=>t*t*(3-2*t);return (vnoise(i,j)*(1-f(u))+vnoise(i+1,j)*f(u))*(1-f(v))+(vnoise(i,j+1)*(1-f(u))+vnoise(i+1,j+1)*f(u))*f(v);}
const boxClip=(x0,x1,y0,y1,z0,z1)=>[new THREE.Plane(new THREE.Vector3(-1,0,0),x0),new THREE.Plane(new THREE.Vector3(1,0,0),-x1),new THREE.Plane(new THREE.Vector3(0,-1,0),y0),new THREE.Plane(new THREE.Vector3(0,1,0),-y1),new THREE.Plane(new THREE.Vector3(0,0,-1),z0),new THREE.Plane(new THREE.Vector3(0,0,1),-z1)];
/* The table's own wood, recoloured and retiled, for furniture, floor and trim. Cooled a little so the room is not all red-brown. */
function mkWood(col,rx,ry,rough){const m=deskMat.clone();m.color=new THREE.Color(col);m.roughness=rough||.7;m.roughnessMap=null;m.envMapIntensity=.3;
  ["map","normalMap"].forEach(n=>{if(m[n]){m[n]=m[n].clone();m[n].repeat.set(rx||1,ry||1);m[n].needsUpdate=true;}});return m;}
let rockTex=null;
const rock=(rx,ry,col)=>{const t=rockTex?rockTex.clone():null;if(t){t.repeat.set(rx,ry);t.needsUpdate=true;}return new THREE.MeshStandardMaterial({map:t,color:col||0x8a8078,roughness:1,metalness:0,envMapIntensity:.04,side:THREE.DoubleSide});};

/* What you see through a window: a painted landscape on a plane outside the wall, with the moon and stars fixed to the
   sky, so walking past a window slides the trees across the moon. The broken-through window is sky only, above the arch. */
function paintOutside(ctx,W,H){
  ctx.clearRect(0,0,W,H);
  let sd=11;const rnd=()=>(sd=(sd*16807)%2147483647)/2147483647;
  ctx.beginPath();ctx.moveTo(0,H);
  for(let x=0;x<=W;x+=8)ctx.lineTo(x,H*(.50+.045*Math.sin(x*.0075)+.028*Math.sin(x*.019+1.4)+.012*Math.sin(x*.047+4)));
  ctx.lineTo(W,H);ctx.closePath();
  const ridge=ctx.createLinearGradient(0,H*.42,0,H);ridge.addColorStop(0,"#6d82a4");ridge.addColorStop(.45,"#3c4a64");ridge.addColorStop(1,"#1a201c");
  ctx.fillStyle=ridge;ctx.fill();
  const pine=(x,base,h,w,col)=>{ctx.fillStyle=col;ctx.beginPath();ctx.moveTo(x,base-h);ctx.lineTo(x+w*.55,base-h*.46);ctx.lineTo(x+w*.22,base-h*.42);ctx.lineTo(x+w,base);ctx.lineTo(x-w,base);ctx.lineTo(x-w*.22,base-h*.42);ctx.lineTo(x-w*.55,base-h*.46);ctx.closePath();ctx.fill();ctx.fillRect(x-w*.07,base-h*.02,w*.14,h*.1);
    if(x<w*2)pine.draw(x+W,base,h,w,col);if(x>W-w*2)pine.draw(x-W,base,h,w,col);};
  pine.draw=(x,base,h,w,col)=>{ctx.fillStyle=col;ctx.beginPath();ctx.moveTo(x,base-h);ctx.lineTo(x+w*.55,base-h*.46);ctx.lineTo(x+w*.22,base-h*.42);ctx.lineTo(x+w,base);ctx.lineTo(x-w,base);ctx.lineTo(x-w*.22,base-h*.42);ctx.lineTo(x-w*.55,base-h*.46);ctx.closePath();ctx.fill();};
  for(let i=0;i<40;i++){const h=H*(.07+rnd()*.08);pine(rnd()*W,H*(.50+rnd()*.05),h,h*.36,"#465472");}
  for(let i=0;i<22;i++){const h=H*(.14+rnd()*.16);pine(rnd()*W,H*(.60+rnd()*.1),h,h*.4,"#232a38");}
  for(let i=0;i<8;i++){const x=rnd()*W,base=H*(.66+rnd()*.08),r=H*(.05+rnd()*.04);ctx.fillStyle="#1a2030";ctx.beginPath();ctx.arc(x,base-r,r,0,7);ctx.fill();ctx.fillRect(x-r*.12,base-r*.2,r*.24,r*1.1);
    if(x<r*2){ctx.beginPath();ctx.arc(x+W,base-r,r,0,7);ctx.fill();}if(x>W-r*2){ctx.beginPath();ctx.arc(x-W,base-r,r,0,7);ctx.fill();}}
  const cx=W*.63,cy=H*.575;ctx.fillStyle="#2a221c";ctx.fillRect(cx,cy,54,30);ctx.beginPath();ctx.moveTo(cx-8,cy);ctx.lineTo(cx+27,cy-18);ctx.lineTo(cx+62,cy);ctx.fill();
  ctx.fillStyle="#ffb15a";ctx.fillRect(cx+10,cy+10,11,9);ctx.fillRect(cx+32,cy+10,11,9);
}
let landTex=null;
const WIN_VERT="varying vec3 vWorld;varying vec2 vUv;\n#include <clipping_planes_pars_vertex>\nvoid main(){vUv=uv;vec4 world=modelMatrix*vec4(position,1.0);vWorld=world.xyz;vec4 mvPosition=viewMatrix*world;gl_Position=projectionMatrix*mvPosition;\n#include <clipping_planes_vertex>\n}";
const WIN_FRAG="uniform sampler2D tLand;uniform float uDoor;uniform vec3 uP;uniform vec3 uN;uniform vec3 uU;varying vec3 vWorld;varying vec2 vUv;\n#include <clipping_planes_pars_fragment>\n"+
  "float hash13(vec3 p){p=fract(p*vec3(443.897,441.423,437.195));p+=dot(p,p.yzx+19.19);return fract((p.x+p.y)*p.z);} "+
  "vec3 skyOf(vec3 d){vec3 sky=mix(vec3(.11,.14,.22),vec3(.015,.028,.08),smoothstep(-.02,.75,d.y));sky=mix(sky,vec3(.04,.045,.05),smoothstep(.04,-.4,d.y));"+
  "vec3 cell=floor(d*150.0);float n=hash13(cell);if(n>.975){float s=smoothstep(.18,0.,length(fract(d*150.0)-.5));sky+=s*(.4+n)*vec3(.8,.86,1.);}"+
  "vec3 moon=normalize(vec3(.62,.5,.22));float md=dot(d,moon);sky+=pow(max(md,0.),26.)*.22*vec3(.9,.8,.55);sky+=smoothstep(.9978,.9988,md)*vec3(1.2,1.08,.82);return sky;} "+
  "void main(){\n#include <clipping_planes_fragment>\nvec3 dir=normalize(vWorld-cameraPosition);vec3 sky=skyOf(dir);vec3 col=sky;"+
  "if(uDoor<.5){float denom=dot(dir,uN);if(denom>.0001){float t=dot(uP-cameraPosition,uN)/denom;if(t>0.){vec3 hit=cameraPosition+dir*t;vec2 uv=vec2(dot(hit-uP,uU)/64.,clamp((hit.y+8.)/26.,0.,1.));vec4 land=texture2D(tLand,uv);vec3 rgb=pow(max(land.rgb,vec3(0.)),vec3(2.2));rgb=mix(rgb,sky,smoothstep(14.,52.,t)*.55);col=mix(sky,rgb,land.a);}vec3 nearP=uP-uN*12.;float tn=dot(nearP-cameraPosition,uN)/denom;if(tn>0.4){vec3 hn=cameraPosition+dir*tn;vec2 un=vec2(dot(hn-nearP,uU)/22.,clamp((hn.y+4.)/16.,0.,1.));vec4 pine=texture2D(tLand,un);float dark=smoothstep(.45,.18,dot(pine.rgb,vec3(.3,.5,.2)));float band=smoothstep(.22,.38,un.y)*(1.-smoothstep(.6,.74,un.y));col=mix(col,pow(max(pine.rgb,vec3(0.)),vec3(2.2))*vec3(.45,.5,.6),pine.a*dark*band);}}"+
  "float muntin=max(smoothstep(.022,.008,abs(vUv.x-.5)),max(smoothstep(.016,.006,abs(vUv.y-.36)),smoothstep(.016,.006,abs(vUv.y-.68))));col=mix(col,vec3(.015,.01,.008),muntin*.92);}"+
  "float ndv=abs(dot(normalize(cameraPosition-vWorld),normalize(uN)));col=mix(col,col*vec3(.75,.82,.96)+vec3(.02,.03,.045),pow(1.-ndv,1.5)*.2);gl_FragColor=vec4(col,1.);}";
function windowMat(door){
  if(!landTex){landTex=canvasTex(1024,512,paintOutside);landTex.wrapS=THREE.RepeatWrapping;landTex.wrapT=THREE.ClampToEdgeWrapping;}
  const m=new THREE.ShaderMaterial({uniforms:{tLand:{value:landTex},uDoor:{value:door?1:0},uP:{value:new THREE.Vector3()},uN:{value:new THREE.Vector3(1,0,0)},uU:{value:new THREE.Vector3(0,0,1)}},vertexShader:WIN_VERT,fragmentShader:WIN_FRAG,side:THREE.DoubleSide});
  // Shader materials ignore clipping planes unless clipping is switched on. The door pane keeps only the sliver above the arch.
  if(door){m.clipping=true;m.clippingPlanes=[new THREE.Plane(new THREE.Vector3(0,1,0),-(DOOR.top+.95))];}
  return m;
}
/* Point a window's view at a landscape plane just outside its glass, so each wall looks out its own way. */
function aimWindow(pane){pane.updateWorldMatrix(true,false);
  const p=new THREE.Vector3().setFromMatrixPosition(pane.matrixWorld),n=new THREE.Vector3(0,0,1).transformDirection(pane.matrixWorld);
  if(n.dot(p)<0)n.negate();n.normalize();const u=new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0),n).normalize(),un=pane.material.uniforms;
  un.uP.value.copy(p).addScaledVector(n,18);un.uN.value.copy(n);un.uU.value.copy(u);}

/* ----- building the study ----- */
async function buildWorld(){
  const [gT,gRoom,iRock,gArch]=await Promise.all([assetGlb("wartable.glb"),assetGlb("room.glb"),assetImg("rock.jpg"),assetGlb("arch.glb")]);
  archTpl=gArch;
  renderer.localClippingEnabled=true;
  rockTex=iRock?imgTex(iRock,true,1,1):null;if(rockTex)rockTex.wrapS=rockTex.wrapT=THREE.MirroredRepeatWrapping;TEXI.rock=rockTex;
  // The owner's war table replaces the plank desk; its top panel sits at the old tabletop height and the map lies in its carved rim.
  roomSet.models={wartable:gT};
  if(gT){if(deskMesh)scene.remove(deskMesh);gT.scale.set(25.2,12,23.5);gT.position.y=-.03-.6258*12;
    // Its top is an open surface, so it casts from both sides or the lamp would shine straight through onto the floor.
    gT.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.material.shadowSide=THREE.DoubleSide;o.material.roughness=.62;o.material.metalness=0;o.material.envMapIntensity=.35;if(o.material.map)o.material.map.anisotropy=maxAniso;}});scene.add(gT);
    // The table's real footprint: you can walk to within a stride of its edge.
    gT.updateMatrixWorld(true);{const tb=new THREE.Box3().setFromObject(gT);TABLE_EDGE.x=Math.max(-tb.min.x,tb.max.x);TABLE_EDGE.z=Math.max(-tb.min.z,tb.max.z);TABLE_HALF.x=TABLE_EDGE.x+.6;TABLE_HALF.z=TABLE_EDGE.z+.6;}
    // The props rest on the carved top itself, wherever its surface sits under them.
    const rc=new THREE.Raycaster(),down=new THREE.Vector3(0,-1,0),meshes=[];gT.traverse(o=>{if(o.isMesh)meshes.push(o);});
    PROPS.forEach(p=>{const b=new THREE.Box3().setFromObject(p),c=b.getCenter(new THREE.Vector3());rc.set(new THREE.Vector3(c.x,6,c.z),down);const hit=rc.intersectObjects(meshes,false)[0];
      if(!hit)return;const dy=hit.point.y-b.min.y;p.position.y+=dy;if(p===PROPS[0]&&flame){flame.position.y+=dy;candle.position.y+=dy;}});}
  // The room light from the last round projected a photo around the desk; the real room replaces it.
  if(roomWalls){scene.remove(roomWalls);}
  if(gRoom){let src=null;gRoom.traverse(o=>{if(o.isMesh&&!src)src=o;});
    // The geometry is quantized: its node carries the transform back to model units, so every copy keeps that transform.
    gRoom.updateMatrixWorld(true);const srcMatrix=src.matrixWorld.clone();
    const base=src.material;base.roughness=1;base.metalness=0;base.envMapIntensity=.1;base.color.setRGB(.74,.74,.8);if(base.map)base.map.anisotropy=maxAniso;
    roomSet.base=base;roomSet.cut=new THREE.Plane(new THREE.Vector3(0,-1,0),FLOORY+(.455-.025)*RS-2.2);
    const doorMat=base.clone();roomSet.doorMat=doorMat;doorMat.clippingPlanes=boxClip(DOOR.x-8,DOOR.x+8,FLOORY-3,DOOR.top,DOOR.z0,DOOR.z1);doorMat.clipIntersection=true;
    [[1,1],[-1,1],[1,-1],[-1,-1]].forEach((s,k)=>{const q=new THREE.Group();q.scale.set(s[0]*RS,RS,s[1]*RS);q.position.y=FLOORY-.025*RS-1.0;
      const inner=new THREE.Group();inner.position.set(.384,0,-.5);q.add(inner);
      const m=new THREE.Mesh(src.geometry,k===0?doorMat:base);m.matrix.copy(srcMatrix);m.matrixAutoUpdate=false;m.receiveShadow=true;inner.add(m);if(k===0)roomSet.door=m;
      roomSet.quarters=(roomSet.quarters||[]).concat(m);
      // Glass in each window. The picture used to be painted on the pane; now the pane looks out at a landscape that
      // parallax-shifts as you walk. The broken-through window keeps only whatever night still shows above the arch.
      [[-.392,-.212],[.215,.398]].forEach((w,wi)=>{const isDoor=k===0&&wi===1,sh=new THREE.Shape(),rad=(w[1]-w[0])/2;sh.moveTo(w[0],.098);sh.lineTo(w[0],.275);sh.absarc(w[0]+rad,.275,rad,Math.PI,0,true);sh.lineTo(w[1],.098);sh.closePath();
        const g=new THREE.ShapeGeometry(sh,16),p=g.attributes.position,uv=g.attributes.uv;for(let i=0;i<p.count;i++)uv.setXY(i,(p.getX(i)-w[0])/(w[1]-w[0]),(p.getY(i)-.098)/.27);
        const pane=new THREE.Mesh(g,windowMat(isDoor));pane.rotation.y=-Math.PI/2;pane.position.x=.3585;pane.userData.win=1;inner.add(pane);});
      {const pane=new THREE.Mesh(new THREE.PlaneGeometry(.142,.212),windowMat(false));pane.position.set(.29,.195,-.472);pane.userData.win=1;inner.add(pane);}
      scene.add(q);q.traverse(o=>{if(o.userData.win)aimWindow(o);});});
    const W=2*(.384+.346)*RS,D=2*(.5+.467)*RS;
    const floor=new THREE.Mesh(new THREE.PlaneGeometry(W,D),mkWood(0x5e4230,W/12,D/6,.86));floor.rotation.x=-Math.PI/2;floor.position.y=FLOORY+.02;floor.receiveShadow=true;scene.add(floor);roomSet.floor=floor;
    const ceil=new THREE.Mesh(new THREE.PlaneGeometry(W,D),mkWood(0x1c120c,W/16,D/8,1));ceil.material.envMapIntensity=.05;roomSet.ceil=ceil;ceil.rotation.x=Math.PI/2;ceil.position.y=FLOORY+ROOMH;scene.add(ceil);
    // Where the wall was broken through: a scanned stone arch set into it, its face just proud of the wall, covering every
    // edge of the cut. Its arch apex meets the top of the cut; its threshold sits at floor level.
    scene.updateMatrixWorld(true);
    const doorWall=wallAt("x",1,DOOR.z0-3,DOOR.z1+3,[3,8,13]);
    // The arch fills the window it replaces, and is cut off just above the keystone so the battlements do not climb the wall.
    if(archTpl){const a=placeArch(archTpl.clone(true),ARCH.door,doorWall-.1,TUN.zc),cap=new THREE.Plane(new THREE.Vector3(0,-1,0),DOOR.top+.7);
      a.traverse(o=>{if(o.isMesh)o.material=[].concat(o.material).map(m=>{const c=m.clone();c.clippingPlanes=[cap];return c;});});}
    // Cool night fill through the windows, strong enough that the walls and corners still read; the warmth comes only from
    // the candles and the fire.
    scene.add(new THREE.HemisphereLight(0xb4c2f2,0x2a2420,.62));
    [1,-1].forEach(d=>{const l=new THREE.DirectionalLight(0x8ea6ff,.3);l.position.set(d*40,26,6*d);scene.add(l);});
  }
  scene.background=new THREE.Color(0x030405);
  if(typeof buildStudy==="function")await buildStudy();
  worldReady=true;
}

/* ----- the passage and the cave, built when the player first nears the doorway ----- */
async function buildCave(){
  if(caveState!=="none")return;caveState="loading";
  const [gCave,gBook,hb]=await Promise.all([assetGlb("cave.glb"),assetGlb("book.glb"),assetBuf("caveH.bin")]);
  if(hb)caveH=new Uint8Array(hb);
  // The passage: a noise-displaced tube that bends between the doorway and the cave mouth.
  // It ends against the back of the stone arch at the cave mouth, so neither of its rims is ever seen.
  {const K=28,xs=[];for(let x=DOOR.x+2.5;x<=TUN.x1-.6;x+=.8)xs.push(x);const pos=[],uv=[],idx=[];
    // Near the cave it widens so its end stays larger than the cave arch's opening, and the arch's slab hides its rim.
    xs.forEach((x,r)=>{const grow=Math.min(1,Math.max(0,(x-DOOR.x-3)/8)),flare=Math.max(0,(x-TUN.x1+5)/12),cz=x<DOOR.x+3?TUN.zc:tunZ(x);
      for(let k=0;k<=K;k++){const a=k/K*Math.PI*2,n=snoise(x*.16,k*.5)-.5,n2=snoise(x*.4+9,k*1.1)-.5;
        const hw=(DOOR.z1-DOOR.z0)/2+1.7+grow*.6+flare*10,ht=(DOOR.top-FLOORY)/2+1.3+grow*.4+flare*10;
        let oy=ht+Math.sin(a)*ht*(1+grow*(n*.2+n2*.08)),oz=Math.cos(a)*hw*(1+grow*(n*.2+n2*.08));
        if(oy<0)oy=grow*(snoise(x*.6,oz*.6)-.5)*.5;
        pos.push(x+grow*n2*.4,FLOORY+oy,cz+oz);uv.push(x/16,k/K*3);}
      if(r<xs.length-1)for(let k=0;k<K;k++){const o=r*(K+1)+k;idx.push(o,o+1,o+K+1,o+1,o+K+2,o+K+1);}});
    const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
    scene.add(new THREE.Mesh(g,rock(1,1,0x8d8379)));
    const tl=new THREE.PointLight(0x2fd6c4,1.3,46,1.6);tl.position.set(72,FLOORY+9,tunZ(72));scene.add(tl);caveLights.push(tl);glowCluster(new THREE.Vector3(71,FLOORY+.2,tunZ(71)-4.6),0x2fd6c4,.8);}
  if(roomSet.models){roomSet.models.cave=gCave;roomSet.models.book=gBook;}
  if(gCave){gCave.scale.setScalar(CVS);gCave.rotation.y=-Math.PI/2;gCave.position.set(CAVE.px,CAVE.py,CAVE.pz);
    gCave.traverse(o=>{if(o.isMesh){o.material.roughness=.95;o.material.metalness=0;o.material.envMapIntensity=.05;o.material.side=THREE.DoubleSide;o.material.color.setRGB(.62,.8,1);if(o.material.map)o.material.map.anisotropy=maxAniso;}});scene.add(gCave);
    // An outer cavern wall so no void shows past the model's open side, with a hole where the passage comes in.
    const dg=new THREE.SphereGeometry(1,56,36),dp=dg.attributes.position;for(let k=0;k<dp.count;k++){const n=1+(snoise(dp.getX(k)*3+dp.getY(k)*2,dp.getZ(k)*3)-.5)*.22;dp.setXYZ(k,dp.getX(k)*n,dp.getY(k)*n,dp.getZ(k)*n);}dg.computeVertexNormals();
    // The cave mouth: a second stone arch, its back against the end of the passage. The hole in the outer cavern wall is
    // cut no larger than this arch's slab, so the slab hides every edge of it from inside the cave.
    const mouthFloor=Math.max(FLOORY,caveHeight(TUN.x1+3,TUN.zc)||FLOORY);
    // Trimmed flat above the arch (no battlements in a cave) and cooled like the cave rock around it.
    if(archTpl){const a=placeArch(archTpl.clone(true),ARCH.cave,TUN.x1-1,TUN.zc,mouthFloor),top=new THREE.Plane(new THREE.Vector3(0,-1,0),a.position.y+7.2*a.scale.y);
      a.traverse(o=>{if(o.isMesh)o.material=[].concat(o.material).map(m=>{const c=m.clone();c.clippingPlanes=[top];c.color.setRGB(.62,.8,1);return c;})[0];});}
    const dm=rock(7,5,0x5d5650);dm.clippingPlanes=boxClip(TUN.x1-26,TUN.x1+3,FLOORY-4,FLOORY+28,TUN.zc-13.5,TUN.zc+13.5);dm.clipIntersection=true;
    const dome=new THREE.Mesh(dg,dm);dome.scale.set(CVS*.53,CVS*.62,CVS*.53);dome.position.copy(c2w(0,.28,0));scene.add(dome);
    const fl=new THREE.Mesh(new THREE.CircleGeometry(CVS*.53,48),rock(8,8,0x4a443f));fl.rotation.x=-Math.PI/2;fl.position.copy(c2w(0,0,0)).setY(CAVE.py-.6);scene.add(fl);
    // Glowing colour: crystal clusters in cyan, teal, blue and violet, each lighting its corner.
    [[.22,.059,.30,0x2fc4ff,1.5],[-.30,.128,.05,0x9a5cff,1.25],[.34,.095,.12,0x2fe6c8,1.3],[-.12,.081,-.38,0x4f8dff,1.3],[.30,.085,-.10,0xc060ff,1.0]].forEach(c=>{
      const w=c2w(c[0],c[1],c[2]);glowCluster(w,c[3],1.5);const l=new THREE.PointLight(c[3],c[4],75,1.5);l.position.copy(w).setY(w.y+7);scene.add(l);caveLights.push(l);});
    // Drifting motes of light.
    {const n=260,a=new Float32Array(n*3);for(let k=0;k<n;k++){const r=Math.sqrt(vnoise(k,1))*.42,t=vnoise(k,2)*6.283,w=c2w(Math.cos(t)*r,.03+vnoise(k,3)*.3,Math.sin(t)*r);a[k*3]=w.x;a[k*3+1]=w.y;a[k*3+2]=w.z;}
      const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.BufferAttribute(a,3));
      motes=new THREE.Points(g,new THREE.PointsMaterial({size:.5,map:canvasTex(32,32,(x,W,H)=>{const g=x.createRadialGradient(16,16,0,16,16,15);g.addColorStop(0,"rgba(255,255,255,1)");g.addColorStop(.3,"rgba(255,255,255,.5)");g.addColorStop(1,"rgba(255,255,255,0)");x.fillStyle=g;x.fillRect(0,0,W,H);}),color:new THREE.Color(.5,1.5,1.8),transparent:true,opacity:.75,depthWrite:false,blending:THREE.AdditiveBlending,sizeAttenuation:true}));scene.add(motes);}
    // The altar at the top of the stairs, and the book on it.
    {const am=rock(1.2,1.2,0x9a9088),A=new THREE.Group(),bx=(w,h,d,y)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),am);m.position.set(0,y,0);A.add(m);return m;};
      bx(9.5,.9,6.6,.45);bx(8.3,.8,5.6,1.3);bx(6.2,4.4,4.0,3.9);bx(8.6,.8,5.8,6.5);
      if(gBook){fitModel(gBook,4.6);gBook.traverse(o=>{if(o.isMesh){o.material.roughness=.85;o.material.envMapIntensity=.1;o.material.side=THREE.DoubleSide;}});gBook.position.y+=6.75;gBook.position.z+=.5;A.add(gBook);bookG=gBook;}
      const pick=new THREE.Mesh(new THREE.BoxGeometry(7,4,6),new THREE.MeshBasicMaterial({visible:false}));pick.position.y=8.5;pick.userData.book=true;A.add(pick);if(typeof invPicks!=="undefined")invPicks.push(pick);
      A.position.copy(ALTAR);A.rotation.y=-Math.PI/2;scene.add(A);
      const bl=new THREE.PointLight(0xffd9a0,1.5,34,1.6);bl.position.copy(ALTAR).add(new THREE.Vector3(-4,13,0));scene.add(bl);caveLights.push(bl);
      const halo=new THREE.Sprite(new THREE.SpriteMaterial({map:canvasTex(64,64,(x,W,H)=>{const g=x.createRadialGradient(32,32,2,32,32,30);g.addColorStop(0,"rgba(255,235,190,.9)");g.addColorStop(1,"rgba(255,200,120,0)");x.fillStyle=g;x.fillRect(0,0,W,H);}),color:new THREE.Color(1.6,1.3,.9),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:.32}));halo.scale.set(10,10,1);halo.position.copy(ALTAR).add(new THREE.Vector3(3,9.5,0));scene.add(halo);glowBits.push({halo});}
  }
  caveState="ready";
}
/* Model check: every loaded model's world bounds against the reference build's (assets/model-bounds.json, the uncompressed
   models' own bounds) put through the same placement. Off by more than 2% means a transform was lost, as when a quantized
   mesh is rebuilt from its raw geometry without its node's dequantizing transform. */
async function checkModelBounds(){
  const ref=await fetch(ASSET_DIR+"model-bounds.json").then(r=>r.ok?r.json():null).catch(()=>null);if(!ref)return [{name:"model-bounds.json",ok:false,why:"missing"}];
  scene.updateMatrixWorld(true);const out=[];
  const test=(name,label,obj,frame)=>{const r=ref[name];if(!r||!obj)return;
    const want=new THREE.Box3(new THREE.Vector3(...r.min),new THREE.Vector3(...r.max)).applyMatrix4(frame),got=new THREE.Box3().setFromObject(obj);
    const ws=want.getSize(new THREE.Vector3()).toArray(),big=Math.max(...ws);
    const worst=Math.max(...[0,1,2].map(k=>Math.max(Math.abs(got.min.getComponent(k)-want.min.getComponent(k)),Math.abs(got.max.getComponent(k)-want.max.getComponent(k)))/Math.max(ws[k],big*.25)));
    out.push({name:label,ok:worst<=.02,off:+(worst*100).toFixed(2),got:[got.min.toArray(),got.max.toArray()].map(a=>a.map(v=>+v.toFixed(2))),want:[want.min.toArray(),want.max.toArray()].map(a=>a.map(v=>+v.toFixed(2)))});};
  (roomSet.quarters||[]).forEach((m,k)=>test("room.glb","room quarter "+k,m,m.parent.matrixWorld));
  const M=roomSet.models||{};
  [["wartable.glb",M.wartable],["cave.glb",M.cave],["book.glb",M.book],["lotus.glb",M.lotus]].forEach(([f,o])=>{if(o)test(f,f,o,o.matrixWorld);});
  const bad=out.filter(x=>!x.ok);if(bad.length&&window.console)console.error("War Table: model bounds differ from the reference build",bad);
  return out;
}
window.WT_checkBounds=async()=>{if(caveState!=="ready")await buildCave();return checkModelBounds();};
function glowCluster(at,col,s){const c=new THREE.Color(col),m=new THREE.MeshStandardMaterial({color:c.clone().multiplyScalar(.12),emissive:c,emissiveIntensity:1.0,roughness:.15,metalness:0,flatShading:true,transparent:true,opacity:.93,envMapIntensity:.6}),G=new THREE.Group();
  for(let k=0;k<8;k++){const h=(1.2+vnoise(k,at.x)*2.6)*s,rad=(.16+vnoise(k,3)*.14)*s,o=new THREE.Mesh(new THREE.LatheGeometry([[0,0],[rad,0],[rad*.92,h*.72],[0,h]].map(p=>new THREE.Vector2(p[0],p[1])),6),m);
    o.position.set((vnoise(k,2+at.z)-.5)*2.4*s,-.1,(vnoise(k,5+at.x)-.5)*2.4*s);o.rotation.set((vnoise(k,7)-.5)*.9,vnoise(k,8)*3,(vnoise(k,9)-.5)*.9);G.add(o);}
  G.position.copy(at);scene.add(G);glowBits.push({mat:m,ph:at.x});}

/* ----- the two modes ----- */
const WALK_FOV=62;
function setMode(m){
  if(m==="walk"&&!worldReady)return;
  if(m===mode)return;mode=m;window.WT_MODE=m;
  document.body.classList.toggle("walking",m==="walk");$("walkHud").hidden=m!=="walk";$("stepAway").hidden=m==="walk";
  if(beamsG)beamsG.visible=m==="walk";
  // The deck-building camera sits above the ceiling line, so the ceiling and the tops of the walls are cut away at the table.
  if(roomSet.base){roomSet.base.clippingPlanes=m==="walk"?[]:[roomSet.cut];roomSet.base.needsUpdate=true;roomSet.door.material=m==="walk"?roomSet.doorMat:roomSet.base;if(roomSet.ceil)roomSet.ceil.visible=m==="walk";}
  if(typeof onShopMode==="function")onShopMode(m);
  if(m==="walk"){
    if(typeof closeOverlays==="function")closeOverlays();stopAuto();if(sel!=null)select(null);showInspect(null);tip.style.display="none";
    camera.fov=WALK_FOV;camera.near=.45;camera.far=520;camera.updateProjectionMatrix();
    if(ssao){ssao.enabled=false;renderPass.enabled=true;}
    // Stepping back from the table: you stand at its front edge, facing the hearth.
    if(Math.abs(WK.x)<TABLE_HALF.x+4&&Math.abs(WK.z)<TABLE_HALF.z+4){WK.x=0;WK.z=TABLE_HALF.z+9;WK.yaw=0;WK.pitch=-.18;}
    WK.y=FLOORY;lockLook(false);
  }else{
    exitLock();
    camera.fov=34;camera.near=.1;camera.far=160;camera.updateProjectionMatrix();postQuality();
    // From where the walker stood, the camera rises to the whole-table view.
    const p=camera.position,d=Math.max(6,Math.hypot(p.x,p.y,p.z));CAM.t.set(0,0,0);CAM.d=d;CAM.yaw=Math.atan2(p.x,p.z);CAM.pitch=Math.max(14*DEG,Math.asin(Math.min(1,Math.max(0,p.y)/d)));
    GOAL.t.copy(CAM.t);GOAL.d=d;GOAL.yaw=CAM.yaw;GOAL.pitch=CAM.pitch;owCache=null;touchedCam();
    if(phase==="study")flyToStudy();else glide(homePose(),still?0:1200,null);
    setPrompt("");ui();measureHud();if(typeof fitTitle==="function")fitTitle();
  }
}
/* At the table: within about three units of its edge, and facing it (the table's middle within 55 degrees of your view). */
function nearTable(){
  if(mode!=="walk")return false;
  const d=Math.hypot(Math.max(0,Math.abs(WK.x)-TABLE_EDGE.x),Math.max(0,Math.abs(WK.z)-TABLE_EDGE.z));if(d>3.2)return false;
  const fx=-Math.sin(WK.yaw),fz=-Math.cos(WK.yaw),l=Math.hypot(WK.x,WK.z)||1;
  return (fx*-WK.x+fz*-WK.z)/l>Math.cos(55*DEG);
}
const nearBook=()=>caveState==="ready"&&Math.hypot(WK.x-ALTAR.x,WK.z-ALTAR.z)<15;
function interact(){
  if(mode!=="walk")return;
  if(nearTable()){setMode("table");return;}
  if(nearBook()){if(typeof openLedger==="function")openLedger();}
}
$("stepAway").onclick=()=>setMode("walk");

/* ----- input on foot: keys, drag or pointer-lock to look, touch stick ----- */
const wkKeys={};
const MOVE_KEYS=new Set(["w","a","s","d","arrowup","arrowdown","arrowleft","arrowright","shift","q","e"," "]);
document.addEventListener("keydown",e=>{
  if(mode!=="walk")return;
  const tag=e.target&&e.target.tagName||"",key=e.key.toLowerCase();
  if(/INPUT|TEXTAREA|SELECT/.test(tag))return;
  if(e.key==="Escape"){if(typeof closeShopOverlay==="function"&&closeShopOverlay())return;return;}
  if(typeof shopOverlayOpen==="function"&&shopOverlayOpen())return;
  if(key==="e"){e.preventDefault();interact();return;}
  if(MOVE_KEYS.has(key)){e.preventDefault();wkKeys[key]=true;}
},true);
document.addEventListener("keyup",e=>{wkKeys[e.key.toLowerCase()]=false;if(e.key==="Shift")wkKeys.shift=false;},true);
window.addEventListener("blur",()=>{Object.keys(wkKeys).forEach(k=>{wkKeys[k]=false;});});
const walkLook={drag:null,locked:false,stick:null,run:false};
function lookBy(dx,dy){WK.yaw-=dx*.0042;WK.pitch=Math.max(-1.25,Math.min(1.1,WK.pitch-dy*.0036));}
function lockLook(on){const cv=renderer.domElement;if(on){if(cv.requestPointerLock)cv.requestPointerLock();}else exitLock();}
function exitLock(){if(document.pointerLockElement)document.exitPointerLock();}
document.addEventListener("pointerlockchange",()=>{walkLook.locked=!!document.pointerLockElement;$("lookLock").setAttribute("aria-pressed",String(walkLook.locked));});
function walkPointer(){
  const cv=renderer.domElement;
  cv.addEventListener("pointerdown",e=>{if(mode!=="walk"||e.pointerType==="touch"&&walkLook.stick&&walkLook.stick.id===e.pointerId)return;
    walkLook.drag={id:e.pointerId,x:e.clientX,y:e.clientY,x0:e.clientX,y0:e.clientY,moved:false};try{cv.setPointerCapture(e.pointerId);}catch(err){}});
  cv.addEventListener("pointermove",e=>{if(mode!=="walk")return;
    if(walkLook.locked){lookBy(e.movementX,e.movementY);return;}
    const d=walkLook.drag;if(!d||d.id!==e.pointerId)return;const dx=e.clientX-d.x,dy=e.clientY-d.y;d.x=e.clientX;d.y=e.clientY;
    if(!d.moved&&Math.hypot(e.clientX-d.x0,e.clientY-d.y0)>5)d.moved=true;if(d.moved)lookBy(dx*(e.pointerType==="touch"?1.4:1),dy*(e.pointerType==="touch"?1.4:1));});
  const up=e=>{if(mode!=="walk")return;const d=walkLook.drag;walkLook.drag=null;
    // A click that did not drag uses what is under the pointer (or under the centre, with mouse look).
    if(d&&!d.moved&&e.type==="pointerup"&&typeof invClick==="function"){if(typeof invHover==="function")invHover(true);invClick();}};
  cv.addEventListener("pointerup",up);cv.addEventListener("pointercancel",up);
  cv.addEventListener("click",()=>{if(mode==="walk"&&walkLook.wantLock&&!walkLook.locked)lockLook(true);});
  $("lookLock").onclick=()=>{walkLook.wantLock=!walkLook.locked;$("walkHelp").textContent=walkLook.wantLock?"Click the room to look with the mouse · Escape to stop":"W A S D walk · drag to look · Shift run · E use";if(!walkLook.wantLock)exitLock();};
  // Touch: the stick moves you, the right side of the screen looks, Use and Run sit under the right thumb.
  const stick=$("stick"),knob=$("stickKnob");
  stick.addEventListener("pointerdown",e=>{e.preventDefault();const b=stick.getBoundingClientRect();walkLook.stick={id:e.pointerId,cx:b.left+b.width/2,cy:b.top+b.height/2,x:0,y:0};try{stick.setPointerCapture(e.pointerId);}catch(err){}});
  stick.addEventListener("pointermove",e=>{const s=walkLook.stick;if(!s||s.id!==e.pointerId)return;let x=(e.clientX-s.cx)/50,y=(e.clientY-s.cy)/50;const l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}s.x=x;s.y=y;knob.style.transform="translate("+x*34+"px,"+y*34+"px)";});
  const end=()=>{walkLook.stick=null;knob.style.transform="";};stick.addEventListener("pointerup",end);stick.addEventListener("pointercancel",end);
  $("touchUse").onclick=()=>{if(nearTable()||nearBook())interact();else if(typeof invClick==="function"){ptr.x=stage.clientWidth/2;ptr.y=stage.clientHeight/2;ndc.set(0,0);if(typeof invHover==="function")invHover(true);invClick();}};
  $("touchRun").onclick=()=>{walkLook.run=!walkLook.run;$("touchRun").setAttribute("aria-pressed",String(walkLook.run));};
}

/* ----- one step of walking, every frame on foot ----- */
let promptHold=0;
function setPrompt(t,hold){const p=$("prompt");p.textContent=t||"";if(hold)promptHold=performance.now()+hold;}
function walkFrame(now,dtMs){
  const dt=Math.min(.05,dtMs/1000||.016),busyUI=typeof shopOverlayOpen==="function"&&shopOverlayOpen();
  let f=busyUI?0:(wkKeys.w||wkKeys.arrowup?1:0)-(wkKeys.s||wkKeys.arrowdown?1:0),s=busyUI?0:(wkKeys.d?1:0)-(wkKeys.a?1:0);
  if(walkLook.stick){f-=walkLook.stick.y;s+=walkLook.stick.x;}
  const turn=(wkKeys.arrowleft?1:0)-(wkKeys.arrowright?1:0);
  WK.yaw+=turn*1.9*dt;const run=wkKeys.shift||walkLook.run,sp=(run?24:11.5)*dt,fx=-Math.sin(WK.yaw),fz=-Math.cos(WK.yaw);
  if(Math.abs(f)>.05||Math.abs(s)>.05){const l=Math.max(1,Math.hypot(f,s)),dx=(fx*f-fz*s)/l*sp,dz=(fz*f+fx*s)/l*sp;
    const cur=groundAt(WK.x,WK.z,1e9,0),c0=cur===null?WK.y:cur;let g=groundAt(WK.x+dx,WK.z+dz,c0,sp);
    if(g!==null){WK.x+=dx;WK.z+=dz;}else{g=groundAt(WK.x+dx,WK.z,c0,sp);if(g!==null)WK.x+=dx;else{g=groundAt(WK.x,WK.z+dz,c0,sp);if(g!==null)WK.z+=dz;}}
    const was=Math.floor(WK.bob/Math.PI);WK.bob+=sp*.55;if(Math.floor(WK.bob/Math.PI)!==was&&typeof footstep==="function")footstep(run,WK.x>DOOR.x);}
  const g=groundAt(WK.x,WK.z,1e9,0);if(g!==null)WK.y+=(g-WK.y)*Math.min(1,dt*10);
  camera.position.set(WK.x,WK.y+EYE+Math.sin(WK.bob)*.12,WK.z);camera.rotation.set(WK.pitch,WK.yaw,0,"YXZ");
  // The cave is loaded when you near the doorway; its lights only burn while you are in the passage or beyond.
  if(caveState==="none"&&WK.x>DOOR.x-22)buildCave();
  const out=WK.x>DOOR.x-6;caveLights.forEach(l=>{l.visible=out;});
  // Mist and colour take over as you leave the room.
  const k=Math.max(0,Math.min(1,(WK.x-DOOR.x)/30));if(!scene.fog)scene.fog=new THREE.FogExp2(0x061016,0);scene.fog.density=k*.0085;
  if(now>promptHold){setPrompt(nearTable()?"Press E to step up to the war table":nearBook()?"Press E to read the ancient book":"");}
  if(typeof invHover==="function")invHover();
  if(typeof walkSound==="function")walkSound(now);
}
function worldTick(now){
  if(mode==="table"&&scene.fog)scene.fog.density=0;
  glowBits.forEach(b=>{if(b.mat)b.mat.emissiveIntensity=.95+.3*Math.sin(now*.0017+b.ph);else b.halo.material.opacity=.28+.08*Math.sin(now*.002);});
  if(motes&&mode==="walk"&&WK.x>DOOR.x){const p=motes.geometry.attributes.position;for(let k=0;k<p.count;k++)p.setY(k,p.getY(k)+Math.sin(now*.0006+k)*.006);p.needsUpdate=true;}
  if(bookG)bookG.position.y+=Math.sin(now*.0015)*.0008;
  if(typeof lodgeTick==="function")lodgeTick(now);
}

/* ----- sound: footsteps on wood or stone, and the fire's crackle, louder near the hearth. Off until the player turns it on. ----- */
let sfx=null;
function sfxInit(){if(sfx)return sfx;try{const A=new (window.AudioContext||window.webkitAudioContext)(),noise=A.createBuffer(1,A.sampleRate*2,A.sampleRate),d=noise.getChannelData(0);
  for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
  const master=A.createGain();master.gain.value=0;master.connect(A.destination);
  const fire=A.createBufferSource();fire.buffer=noise;fire.loop=true;const lp=A.createBiquadFilter();lp.type="lowpass";lp.frequency.value=900;const fg=A.createGain();fg.gain.value=0;fire.connect(lp);lp.connect(fg);fg.connect(master);fire.start();
  sfx={A,noise,master,fireGain:fg,on:false,nextPop:0};}catch(e){sfx=null;}return sfx;}
function setSound(on){const s=sfxInit();if(!s)return;s.on=on;if(on&&s.A.state==="suspended")s.A.resume();s.master.gain.setTargetAtTime(on?.8:0,s.A.currentTime,.1);
  $("walkSound").textContent=on?"Sound on":"Sound off";$("walkSound").setAttribute("aria-pressed",String(on));const t=$("soundOn");if(t)t.checked=on;soundOn=on;}
$("walkSound").onclick=()=>setSound(!(sfx&&sfx.on));
function footstep(run,stone){const s=sfx;if(!s||!s.on)return;const A=s.A,t=A.currentTime,src=A.createBufferSource();src.buffer=s.noise;
  const bp=A.createBiquadFilter();bp.type="bandpass";bp.frequency.value=stone?1400:260+Math.random()*80;bp.Q.value=stone?.9:1.6;const g=A.createGain();
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(run?.55:.38,t+.008);g.gain.exponentialRampToValueAtTime(.001,t+(stone?.09:.16));
  src.connect(bp);bp.connect(g);g.connect(s.master);src.start(t,Math.random()*1.5,.2);}
function walkSound(now){const s=sfx;if(!s||!s.on)return;const A=s.A,d=Math.hypot(WK.x,WK.z+ZR),near=mode==="walk"?Math.max(0,1-d/70):.15;
  s.fireGain.gain.setTargetAtTime(.05+.25*near*near,A.currentTime,.3);
  if(now>s.nextPop){s.nextPop=now+80+Math.random()*420;const t=A.currentTime,src=A.createBufferSource();src.buffer=s.noise;const hp=A.createBiquadFilter();hp.type="highpass";hp.frequency.value=2200;const g=A.createGain();
    g.gain.setValueAtTime(.5*near*Math.random(),t);g.gain.exponentialRampToValueAtTime(.001,t+.03+Math.random()*.05);src.connect(hp);hp.connect(g);g.connect(s.master);src.start(t,Math.random()*1.8,.1);}}

/* ----- start: the player starts on foot in the study, unless they came to open a saved deck (or asked for ?mode=table).
   The table's panels stay out of sight while the room loads; if the room cannot load, the table is all there is. ----- */
const startOnFoot=!(CFG&&CFG.deckId)&&!/[?&]mode=table\b/.test(location.search);
if(startOnFoot){document.body.classList.add("walking");$("walkHud").hidden=false;}
(function go(){
  if(typeof ready3d==="undefined"||!ready3d||!deskMat||typeof buildStudy!=="function"||typeof buildShop!=="function"){setTimeout(go,200);return;}
  walkPointer();
  buildWorld().then(()=>{
    $("walkLoading").hidden=true;$("stepAway").hidden=mode==="walk";checkModelBounds();
    if(startOnFoot){WK.x=0;WK.z=TABLE_HALF.z+22;WK.yaw=0;WK.pitch=-.16;setMode("walk");}
  }).catch(e=>{if(window.console)console.error("War Table: the Lodge could not be built",e);
    document.body.classList.remove("walking");$("walkHud").hidden=true;});
})();
$("walkBack").href=$("backLink").href;
