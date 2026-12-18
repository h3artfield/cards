"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, Line, Html } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import type { SemanticMapCompareResult, SemanticMapInventoryOverlay, SemanticMapPoint } from "@/lib/semantic-visualization/types";
import { colorIdentityMask } from "./semantic-map-mana-colors";
import { createManaPointMaterial, ensureManaInstanceAttributes } from "./semantic-map-point-material";

const SELECTED_COLOR = "#fbbf24";
const HOVER_COLOR = "#ffffff";

/** Disable raycast so decorative markers never steal clicks from the point cloud. */
function disableRaycast(obj: THREE.Object3D) {
  obj.raycast = () => undefined;
}

function instanceDim(p: SemanticMapPoint, selectedOracleId: string | null): number {
  if (p.qualityStatus === "quarantined") return 0.35;
  if (p.qualityStatus === "needs_review") return 0.75;
  if (selectedOracleId && p.oracleId !== selectedOracleId) return 0.55;
  return 1;
}

function nearestPointToRay(
  points: SemanticMapPoint[],
  ray: THREE.Ray,
  maxDistance: number,
): SemanticMapPoint | null {
  let best: SemanticMapPoint | null = null;
  let bestDist = maxDistance;
  const tmp = new THREE.Vector3();
  for (const p of points) {
    tmp.set(p.x, p.y, p.z);
    const dist = ray.distanceToPoint(tmp);
    if (dist < bestDist) {
      bestDist = dist;
      best = p;
    }
  }
  return best;
}

function pickDistanceThreshold(camera: THREE.Camera, span: number): number {
  if (!(camera instanceof THREE.PerspectiveCamera)) return span * 0.02;
  const dist = camera.position.length();
  return Math.max(span * 0.012, dist * 0.025);
}

function SemanticPoints({
  points,
  selectedOracleId,
  hoverOracleId,
  highlightOracleIds,
  meshRef,
}: {
  points: SemanticMapPoint[];
  selectedOracleId: string | null;
  hoverOracleId: string | null;
  highlightOracleIds: string[];
  inventoryMap: Map<string, SemanticMapInventoryOverlay>;
  meshRef: React.RefObject<THREE.InstancedMesh | null>;
}) {
  const tempObj = useMemo(() => new THREE.Object3D(), []);
  const material = useMemo(() => createManaPointMaterial(), []);
  const geometry = useMemo(() => new THREE.SphereGeometry(0.045, 8, 6), []);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || points.length === 0) return;

    const { colorMask, dim } = ensureManaInstanceAttributes(geometry, points.length);

    const highlighted = new Set(highlightOracleIds);
    points.forEach((p, i) => {
      const isSelected = p.oracleId === selectedOracleId;
      const isHighlighted = highlighted.has(p.oracleId);
      const scale = isSelected ? 0.01 : isHighlighted ? 1.8 : hoverOracleId === p.oracleId ? 1.5 : 1;
      tempObj.position.set(p.x, p.y, p.z);
      tempObj.scale.setScalar(scale);
      tempObj.updateMatrix();
      mesh.setMatrixAt(i, tempObj.matrix);
      colorMask.setX(i, colorIdentityMask(p.colorIdentity));
      dim.setX(i, isHighlighted ? 1 : instanceDim(p, selectedOracleId) * (highlighted.size ? 0.38 : 1));
    });
    mesh.count = points.length;
    mesh.instanceMatrix.needsUpdate = true;
    colorMask.needsUpdate = true;
    dim.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [points, selectedOracleId, hoverOracleId, highlightOracleIds, tempObj, meshRef, geometry]);

  if (points.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, points.length]}
      frustumCulled={false}
    />
  );
}

function PointCloudInteraction({
  points,
  meshRef,
  span,
  onHover,
  onSelect,
}: {
  points: SemanticMapPoint[];
  meshRef: React.RefObject<THREE.InstancedMesh | null>;
  span: number;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}) {
  const { camera, raycaster, gl } = useThree();
  const idByIndex = useMemo(() => points.map((p) => p.oracleId), [points]);
  const dragRef = useRef<{ x: number; y: number; dragging: boolean }>({ x: 0, y: 0, dragging: false });

  const resolvePick = useCallback(
    (clientX: number, clientY: number, allowNearestFallback: boolean): string | null => {
      const rect = gl.domElement.getBoundingClientRect();
      const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1);
      raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

      const mesh = meshRef.current;
      if (mesh) {
        const hits = raycaster.intersectObject(mesh, false);
        if (hits.length > 0 && hits[0].instanceId != null) {
          const id = idByIndex[hits[0].instanceId];
          if (id) return id;
        }
      }

      if (!allowNearestFallback) return null;
      const nearest = nearestPointToRay(points, raycaster.ray, pickDistanceThreshold(camera, span));
      return nearest?.oracleId ?? null;
    },
    [points, camera, gl.domElement, idByIndex, meshRef, raycaster, span],
  );

  useEffect(() => {
    const el = gl.domElement;
    const onPointerDown = (e: PointerEvent) => {
      dragRef.current = { x: e.clientX, y: e.clientY, dragging: false };
    };
    const onPointerMove = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - dragRef.current.x, e.clientY - dragRef.current.y) > 4) {
        dragRef.current.dragging = true;
      }
      const id = resolvePick(e.clientX, e.clientY, false);
      onHover(id);
      (e.currentTarget as HTMLElement).style.cursor = id ? "pointer" : "grab";
    };
    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - dragRef.current.x, e.clientY - dragRef.current.y);
      if (!dragRef.current.dragging && moved < 6) {
        const id = resolvePick(e.clientX, e.clientY, true);
        if (id) onSelect(id);
      }
      dragRef.current.dragging = false;
    };
    const onPointerLeave = (e: PointerEvent) => {
      onHover(null);
      (e.currentTarget as HTMLElement).style.cursor = "grab";
    };

    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointerleave", onPointerLeave);


    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointerleave", onPointerLeave);

    };
  }, [gl.domElement, onHover, onSelect, resolvePick]);

  return null;
}

function PointMarker({
  point,
  color,
  innerRadius,
  outerRadius,
  pulse = false,
}: {
  point: SemanticMapPoint;
  color: string;
  innerRadius: number;
  outerRadius: number;
  pulse?: boolean;
}) {
  const innerRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const groupRef = useRef<THREE.Group>(null);

  useEffect(() => {
    if (groupRef.current) disableRaycast(groupRef.current);
  }, []);

  useFrame(({ clock }) => {
    if (!pulse) return;
    const s = 1 + Math.sin(clock.elapsedTime * 5) * 0.12;
    if (innerRef.current) innerRef.current.scale.setScalar(s);
    if (ringRef.current) ringRef.current.scale.setScalar(s);
  });

  return (
    <group ref={groupRef} position={[point.x, point.y, point.z]}>
      <mesh ref={innerRef}>
        <sphereGeometry args={[innerRadius, 20, 20]} />
        <meshBasicMaterial color={color} toneMapped={false} depthTest={false} transparent opacity={0.95} />
      </mesh>
      <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[outerRadius * 0.85, outerRadius, 48]} />
        <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} transparent opacity={0.85} depthTest={false} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[outerRadius * 1.15, outerRadius * 1.35, 48]} />
        <meshBasicMaterial color={color} side={THREE.DoubleSide} transparent opacity={0.35} depthTest={false} />
      </mesh>
    </group>
  );
}

function CompareLine({ compare, points }: { compare: SemanticMapCompareResult | null; points: SemanticMapPoint[] }) {
  const a = compare ? points.find((p) => p.oracleId === compare.cardA.oracleId) : undefined;
  const b = compare ? points.find((p) => p.oracleId === compare.cardB.oracleId) : undefined;
  if (!a || !b) return null;
  return (
    <Line
      points={[
        [a.x, a.y, a.z],
        [b.x, b.y, b.z],
      ]}
      color="#f472b6"
      lineWidth={2}
    />
  );
}

function CameraFly({
  allPoints,
  flyTarget,
  controlsRef,
  onComplete,
}: {
  allPoints: SemanticMapPoint[];
  flyTarget: string | null;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  onComplete: () => void;
}) {
  const { camera } = useThree();
  const animRef = useRef<{ pos: THREE.Vector3; look: THREE.Vector3 } | null>(null);

  useEffect(() => {
    if (!flyTarget){animRef.current=null;return;}
    const p = allPoints.find((x) => x.oracleId === flyTarget);
    if (!p) return;

    const look = new THREE.Vector3(p.x, p.y, p.z);
    const offset = new THREE.Vector3(0.35, 0.35, 0.55).normalize().multiplyScalar(3.6);
    animRef.current = {
      pos: look.clone().add(offset),
      look,
    };
  }, [flyTarget, allPoints]);

  useFrame(() => {
    if (!animRef.current) return;
    camera.position.lerp(animRef.current.pos, 0.1);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(animRef.current.look, 0.12);
      controlsRef.current.update();
    } else {
      camera.lookAt(animRef.current.look);
    }
    if (camera.position.distanceTo(animRef.current.pos) < 0.02) {
      animRef.current = null;
      onComplete();
    }
  });

  return null;
}

function StoryArc({from,to}:{from:SemanticMapPoint;to:SemanticMapPoint}){
 const spark=useRef<THREE.Mesh>(null);
 const path=useMemo(()=>{
 const start=new THREE.Vector3(from.x,from.y,from.z),end=new THREE.Vector3(to.x,to.y,to.z);
 const mid=start.clone().lerp(end,.5);
 const dist=end.distanceTo(start);
 mid.y+=dist*.17;mid.z+=dist*.21;
 const curve=new THREE.QuadraticBezierCurve3(start,mid,end);
 return {curve,points:curve.getPoints(40)};
 },[from,to]);
 const still=useMemo(()=>typeof window!=="undefined"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches,[]);
 useFrame(({clock})=>{if(spark.current)spark.current.position.copy(path.curve.getPoint(still?.55:(clock.elapsedTime/3)%1))});
 return <><Line points={path.points} color="#fabb66" lineWidth={7} transparent opacity={.13} depthWrite={false}/>
 <Line points={path.points} color="#ffd696" lineWidth={1.8} transparent opacity={.95}/>
 <mesh ref={spark}><sphereGeometry args={[.075,12,12]}/><meshBasicMaterial color="#ffefc3" toneMapped={false}/></mesh></>
}
function FitPlay({span,center}:{span:number;center:[number,number,number]}){
 const {camera,size}=useThree();
 useEffect(()=>{const dist=span*(.55+1.45*Math.max(1,size.height/Math.max(size.width,1)));camera.position.set(center[0],center[1],center[2]+dist);camera.lookAt(...center);camera.updateProjectionMatrix()},[size.width,size.height,camera,span,center]);
 return null
}
// A compact, robust envelope ignores outliers. Screen-space collision
// checks prevent label piles while the user rotates or zooms the atlas.
function LocalNames({center,neighbors}:{center:SemanticMapPoint;neighbors:SemanticMapPoint[]}){
 const tags=useRef(new Map<string,HTMLDivElement>());
 const v=useMemo(()=>new THREE.Vector3(),[]);
 const list=[center,...neighbors.slice(0,8)];
 useFrame(({camera,size})=>{
   const placed:{x:number;y:number;width:number}[]=[];
   for(const p of list){
     const el=tags.current.get(p.oracleId);
     if(!el)continue;
     v.set(p.x,p.y,p.z).project(camera);
     const x=(v.x+1)*size.width*.5,y=(1-v.y)*size.height*.5;
     const width=el.offsetWidth;
     const offset=[-25,25,-46,46].find(dy=>x>width/2+3&&x<size.width-width/2-3&&y+dy>14&&y+dy<size.height-14&&!placed.some(other=>Math.abs(other.x-x)<(other.width+width)/2+5&&Math.abs(other.y-y-dy)<29));
     if(offset===undefined||Math.abs(v.z)>1){el.style.visibility="hidden";continue}
     placed.push({x,y:y+offset,width});el.style.visibility="visible";el.style.transform="translateY("+offset+"px)";
   }
 });
 return <>{list.map((p,i)=><Html key={p.oracleId} center position={[p.x,p.y,p.z]} zIndexRange={[4,1]} style={{pointerEvents:"none"}}>
   <div ref={e=>{if(e)tags.current.set(p.oracleId,e);else tags.current.delete(p.oracleId)}} style={{maxWidth:153,fontSize:i?11:13,background:i?"#061b23f2":"#392617fa",color:i?"#c1fffa":"#ffe0a4",border:"1px solid "+(i?"#417e78":"#ce9558"),borderRadius:7,padding:"4px 7px",whiteSpace:"nowrap",textOverflow:"ellipsis",overflow:"hidden"}}>{i?i+" · ":""}{p.name}</div>
 </Html>)}</>;
}

function AtlasClouds({points}:{points:SemanticMapPoint[]}) {
 const clouds=useMemo(()=>{
  const groups=new Map<number,SemanticMapPoint[]>();
  for(const p of points){const members=groups.get(p.clusterId)??[];members.push(p);groups.set(p.clusterId,members)}
  return [...groups].filter(([,members])=>members.length>=3).sort((a,b)=>b[1].length-a[1].length).map(([id,members])=>{
    const freq=new Map<string,number>();
    for(const p of members){
      const labels=p.derivedRoles.length?p.derivedRoles:(p.topActions.length?p.topActions:p.types);
      for(const role of labels)freq.set(role,(freq.get(role)??0)+1);
    }
    const label=[...freq].sort((a,b)=>b[1]-a[1])[0]?.[0].replaceAll("_"," ")??"Mixed";
    const center=new THREE.Vector3(), scale=new THREE.Vector3();
    for(const axis of ["x","y","z"] as const){
      const values=members.map(p=>p[axis]).sort((a,b)=>a-b);
      const lo=values[Math.floor(values.length*.1)],hi=values[Math.floor(values.length*.9)];
      center[axis]=(lo+hi)/2;scale[axis]=Math.max(.12,(hi-lo)*.68);
    }
    return {id,center,scale,label:label[0].toUpperCase()+label.slice(1)+" · "+members.length};
  });
 },[points]);
 const tags=useRef(new Map<number,HTMLDivElement>());
 const tmp=useMemo(()=>new THREE.Vector3(),[]);
 useFrame(({camera,size})=>{
    const seen:{x:number;y:number}[]=[];
    for(const c of clouds){
      const el=tags.current.get(c.id);
      if(!el)continue;
      tmp.copy(c.center).project(camera);
      const x=(tmp.x+1)*size.width*.5,y=(1-tmp.y)*size.height*.5;
      const show=Math.abs(tmp.z)<1&&x>85&&x<size.width-85&&y>26&&y<size.height-26&&
       !seen.some(p=>Math.abs(p.x-x)<165&&Math.abs(p.y-y)<40);
      if(show)seen.push({x,y});
      el.style.visibility=show?"visible":"hidden";
    }
 });
 return <>{clouds.map(c=><group key={c.id} position={c.center}>
   <mesh scale={c.scale} raycast={()=>{}}>
     <sphereGeometry args={[1,18,12]}/>
     <meshBasicMaterial color={["#90e5d4","#bb90f9","#f2b771","#80b5fa"][c.id%4]} transparent opacity={.085} depthWrite={false}/>
   </mesh>
   <Html center zIndexRange={[3,1]} style={{pointerEvents:"none"}}>
     <div ref={el=>{if(el)tags.current.set(c.id,el);else tags.current.delete(c.id)}} style={{padding:"3px 8px",visibility:"hidden",maxWidth:160,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",border:"1px solid #87d5c859",borderRadius:14,background:"#09121fdf",color:"#d9fff6",fontSize:11}}>{c.label}</div>
   </Html>
 </group>)}</>;
}

type Edges = { semanticNeighbors:boolean; sharedActions:boolean; zoneFlow:boolean; grantedAbility:boolean };
function SceneInner(props: {
  local?:boolean;
  showEdges:Edges;
  neighborMap:Map<string,Array<{oracleId:string;distance:number}>>;
  points: SemanticMapPoint[];
  allPoints: SemanticMapPoint[];
  center:[number,number,number];
  span: number;
  selectedOracleId: string | null;
  hoverOracleId: string | null;
  highlightOracleIds: string[];
  compare: SemanticMapCompareResult | null;
  play?:SemanticMapPoint[];
  deckEdge: { from: SemanticMapPoint; to: SemanticMapPoint } | null;
  inventoryMap: Map<string, SemanticMapInventoryOverlay>;
  flyTarget: string | null;
  onFlyComplete: () => void;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const meshRef = useRef<THREE.InstancedMesh | null>(null);

  const selectedPoint = props.points.find((p) => p.oracleId === props.selectedOracleId) ?? null;
  const hoverPoint =
    props.hoverOracleId && props.hoverOracleId !== props.selectedOracleId
      ? props.points.find((p) => p.oracleId === props.hoverOracleId) ?? null
      : null;

  const neighbors=useMemo(()=>{
    if(!selectedPoint)return [];
    const ids=new Map((props.neighborMap.get(selectedPoint.oracleId)??[]).map(n=>[n.oracleId,n.distance]));
    const enabled=props.showEdges;
    const sharing=(a:string[],b:string[])=>a.filter(k=>b.includes(k)).length;
    return props.points.flatMap(p=>{
      if(p===selectedPoint)return [];
      const near=ids.get(p.oracleId);
      if(enabled.semanticNeighbors&&near!=null)return [{p,color:"#81ede2",rank:20-near}];
      if(!enabled.sharedActions&&!enabled.zoneFlow&&!enabled.grantedAbility)return [];
      const action=enabled.sharedActions?sharing(p.topActions,selectedPoint.topActions):0;
      const zone=enabled.zoneFlow?sharing(p.zones,selectedPoint.zones):0;
      const granted=enabled.grantedAbility?sharing(p.semanticOwners.filter(o=>/grant/i.test(o)),selectedPoint.semanticOwners):0;
      if(!action&&!zone&&!granted)return [];
      return [{p,color:granted?"#eaa6ff":action?"#ffce89":"#92b9ff",rank:action+zone+granted}];
    }).sort((a,b)=>b.rank-a.rank).slice(0,12);
  },[props.points,props.neighborMap,props.showEdges,selectedPoint]);


  return (
    <>
      {!props.play&&<color attach="background" args={[props.local?"#08111d":"#080e18"]} />}
      <ambientLight intensity={0.8} />
      <pointLight position={[10, 10, 10]} intensity={1.4} />
      {!props.local&&!props.play?.length && <AtlasClouds points={props.points}/>}
      <SemanticPoints
        points={props.points}
        selectedOracleId={props.selectedOracleId}
        hoverOracleId={props.hoverOracleId}
        highlightOracleIds={props.highlightOracleIds}
        inventoryMap={props.inventoryMap}
        meshRef={meshRef}
      />
      <PointCloudInteraction
        points={props.points}
        meshRef={meshRef}
        span={props.span}
        onHover={props.onHover}
        onSelect={props.onSelect}
      />
      {selectedPoint && (
        <PointMarker point={selectedPoint} color={SELECTED_COLOR} innerRadius={0.14} outerRadius={0.24} pulse />
      )}
      {hoverPoint && (
        <PointMarker point={hoverPoint} color={HOVER_COLOR} innerRadius={0.08} outerRadius={0.14} />
      )}
      {selectedPoint&&neighbors.map(({p,color})=><Line key={p.oracleId} points={[[selectedPoint.x,selectedPoint.y,selectedPoint.z],[p.x,p.y,p.z]]} color={color} lineWidth={1.4} transparent opacity={.72}/>)}
      {props.local&&selectedPoint&&<>
        <LocalNames center={selectedPoint} neighbors={neighbors.map(n=>n.p)}/>
        <mesh raycast={()=>{}}><sphereGeometry args={[4,32,24]}/><meshBasicMaterial color="#62c8c6" transparent opacity={.05} depthWrite={false}/></mesh>
        <polarGridHelper args={[4,0,4,96,"#365357","#274451"]} rotation={[Math.PI/2,0,0]}/>
      </>}
      <CompareLine compare={props.compare} points={props.points} />
      {!!props.play?.length&&<>
        <FitPlay span={props.span} center={props.center}/>
        {props.play.slice(1).map((p,i)=><StoryArc key={p.oracleId} from={props.play![i]} to={p}/>)}
        {props.play.map((p,i)=><group key={p.oracleId}><PointMarker point={p} color="#ffcf74" innerRadius={0.12} outerRadius={0.21}/><Html position={[p.x,p.y,p.z]} center zIndexRange={[5,1]} style={{pointerEvents:"none",whiteSpace:"nowrap",transform:"translate(-50%,-145%)",background:"#0c1929ee",color:"#ffdb9d",border:"1px solid #927047",borderRadius:6,fontSize:11,padding:"3px 7px"}}>{i+1} · {p.name.split(",")[0]}</Html></group>)}
      </>}
      {props.deckEdge && (
        <Line
          points={[
            [props.deckEdge.from.x, props.deckEdge.from.y, props.deckEdge.from.z],
            [props.deckEdge.to.x, props.deckEdge.to.y, props.deckEdge.to.z],
          ]}
          color="#fbbf24"
          lineWidth={2}
        />
      )}
      <CameraFly
        allPoints={props.allPoints}
        flyTarget={props.flyTarget}
        controlsRef={controlsRef}
        onComplete={props.onFlyComplete}
      />
      <OrbitControls ref={controlsRef} target={props.center} makeDefault enableDamping dampingFactor={0.08} />

    </>
  );
}

function computeBounds(allPoints: SemanticMapPoint[]) {
  if (allPoints.length === 0) {
    return {
      center: [0, 0, 0] as [number, number, number],
      span: 8,
      position: [0, 0, 8] as [number, number, number],
    };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of allPoints) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1);
  return {
    center: [cx, cy, cz] as [number, number, number],
    span,
    position: [cx, cy, cz + span * 1.21] as [number, number, number],
  };
}

export function SemanticMapCanvas3D(props: {
  local?:boolean;
  points: SemanticMapPoint[];
  allPoints: SemanticMapPoint[];
  selectedOracleId: string | null;
  hoverOracleId: string | null;
  highlightOracleIds: string[];
  compare: SemanticMapCompareResult | null;
  play?:SemanticMapPoint[];
  deckEdge: { from: SemanticMapPoint; to: SemanticMapPoint } | null;
  showEdges: {
    semanticNeighbors: boolean;
    sharedActions: boolean;
    zoneFlow: boolean;
    grantedAbility: boolean;
  };
  neighborMap: Map<string, Array<{ oracleId: string; distance: number }>>;
  inventoryMap: Map<string, SemanticMapInventoryOverlay>;
  flyTarget: string | null;
  onFlyComplete: () => void;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}) {
  const bounds = useMemo(() => props.local?{center:[0,0,0] as [number,number,number],span:8,position:[0,0,12] as [number,number,number]}:computeBounds(props.play?.length?props.play:props.allPoints), [props.play,props.allPoints,props.local]);

  return (
    <Canvas style={{background:props.play?"radial-gradient(ellipse at 28% 25%,#153748,transparent 62%),radial-gradient(ellipse at 76% 78%,#251d3b,transparent 65%),#07101b":undefined}} key={props.play?.map(p=>p.oracleId).join(",")||"all"} camera={{ position: bounds.position, fov: 50 }} className="h-full w-full cursor-grab touch-none">
      <SceneInner local={props.local}
        showEdges={props.showEdges}
        neighborMap={props.neighborMap}
        points={props.points}
        allPoints={props.allPoints}
        center={bounds.center}
        span={bounds.span}
        selectedOracleId={props.selectedOracleId}
        hoverOracleId={props.hoverOracleId}
        highlightOracleIds={props.highlightOracleIds}
        compare={props.compare}
        play={props.play}
        deckEdge={props.deckEdge}
        inventoryMap={props.inventoryMap}
        flyTarget={props.flyTarget}
        onFlyComplete={props.onFlyComplete}
        onHover={props.onHover}
        onSelect={props.onSelect}
      />
    </Canvas>
  );
}
