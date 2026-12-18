import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { SEMANTIC_VISUALIZATION_DIR } from "./artifact-paths";
import type {SemanticMapPoint} from "./types";

type Geometry={ids:string[];coords:number[][];clusters:number[]};
type Sparse={ptr:number[];column:number[];value:number[]};
const file=(name:string)=>join(SEMANTIC_VISUALIZATION_DIR,"professor-v2-"+name+".gz");
const read=<T>(name:string):T=>JSON.parse(gunzipSync(readFileSync(file(name))).toString("utf8"));
let positions:Geometry|undefined, index:Map<string,number>|undefined, vectors:Sparse|undefined;
export function atlasAvailable(){return process.env.PROFESSOR_ATLAS_BUILD!=="1" && ["geometry","neighbors","features","terms"].every(k=>existsSync(file(k)))}
function coordinates(){
  if(!positions){
    positions=read<Geometry>("geometry");
    index=new Map(positions.ids.map((id,i)=>[id,i]));
  }
  return positions;
}
export function placeCards(points:SemanticMapPoint[]){
  if(!positions&&!atlasAvailable())return;
  const {coords,clusters}=coordinates();
  for(const p of points){
    const i=index!.get(p.oracleId);
    if(i===undefined)throw Error("Atlas and card catalog disagree. Rebuild the projection.");
    [p.x,p.y,p.z,p.x2,p.y2]=coords[i];p.clusterId=clusters[i];
  }
}
export function atlasNeighbors(){
  const {ids}=coordinates();
  const {index:rows,distances}=read<{index:number[][];distances:number[][]}>("neighbors");
  return new Map(ids.map((id,i)=>[id,rows[i].map((j,k)=>({oracleId:ids[j],distance:distances[i][k]/1e6}))]));
}
let terms:string[]|undefined;
export function sharedSignals(a:string,b:string){
  if(!positions&&!atlasAvailable())return [];
  coordinates();
  const i=index!.get(a),j=index!.get(b);
  if(i===undefined||j===undefined)return [];
  vectors??=read<Sparse>("features");
  terms??=read<string[]>("terms");
  const {ptr,column,value}=vectors;
  const common:{feature:string;weight:number}[]=[];
  let x=ptr[i],y=ptr[j];
  while(x<ptr[i+1]&&y<ptr[j+1]){
    if(column[x]===column[y]){common.push({feature:terms[column[x]],weight:value[x]*value[y]/1e12});x++;y++}
    else if(column[x]<column[y])x++;else y++;
  }
  return common.sort((a,b)=>b.weight-a.weight).slice(0,6);
}
export function vectorDistance(a:string,b:string){
  if(!positions&&!atlasAvailable())return null;
  coordinates();
  const i=index!.get(a),j=index!.get(b);
  if(i===undefined||j===undefined)return null;
  vectors??=read<Sparse>("features");
  const {ptr,column,value}=vectors;
  let x=ptr[i],y=ptr[j],dot=0,aa=0,bb=0;
  for(let k=x;k<ptr[i+1];k++)aa+=value[k]**2;
  for(let k=y;k<ptr[j+1];k++)bb+=value[k]**2;
  while(x<ptr[i+1]&&y<ptr[j+1]){
    if(column[x]===column[y])dot+=value[x++]*value[y++];
    else if(column[x]<column[y])x++;else y++;
  }
  return aa&&bb?Math.max(0,1-dot/Math.sqrt(aa*bb)):null;
}
export function releaseAtlas(){positions=undefined;index=undefined;vectors=undefined;terms=undefined}

// For a selected unit vector u, the Gram matrix of offsets v_i-u is
// d(u,i)+d(u,j)-d(i,j), where d is cosine distance. Truncate to three
// principal directions and restore each exact center radius.
export function localProjection(center:string,near:{oracleId:string}[]){
 if(!atlasAvailable()||!near.length)return;
 const ids=near.map(n=>n.oracleId);
 const d=ids.map(id=>vectorDistance(id,center));
 if(d.some(x=>x==null))return;
 const radii=d.map(v=>Math.sqrt(2*v!));
 const pair=ids.map(a=>ids.map(b=>vectorDistance(a,b)!));
 const gram=pair.map((row,i)=>row.map((v,j)=>d[i]!+d[j]!-v));

 let coords=ids.map(()=>[0,0,0]);
 for(let axis=0;axis<3;axis++){
   let v=ids.map((_,i)=>Math.cos((axis+1)*(i+.42)));
   for(let pass=0;pass<80;pass++){
     const next=gram.map(r=>r.reduce((s,x,j)=>s+x*v[j],0));
     const l=Math.hypot(...next);
     if(l<1e-10)break;
     v=next.map(x=>x/l);
   }
   const eigen=Math.max(0,gram.reduce((s,r,i)=>s+v[i]*r.reduce((a,x,j)=>a+x*v[j],0),0));
   for(let i=0;i<v.length;i++){
     coords[i][axis]=v[i]*Math.sqrt(eigen);
     for(let j=0;j<v.length;j++)gram[i][j]-=eigen*v[i]*v[j];
   }
 }
 for(let i=0;i<ids.length;i++){
   const l=Math.hypot(...coords[i]);
   if(!l && radii[i]>0)return;
   coords[i]=coords[i].map(x=>x*radii[i]/(l||1));
 }
  // Minimize off-center distance error on the product of spheres. Each
  // tentative update is projected back to the exact radius and accepted
  // only when the total stress falls.
  const lengths=ids.map((_,i)=>ids.map((_,j)=>Math.sqrt(Math.max(0,2*pair[i][j]))));
  function stress(pts:number[][],grad?:number[][]){
    let sum=0;
    for(let i=0;i<pts.length;i++)for(let j=0;j<i;j++){
      const x=pts[i][0]-pts[j][0],y=pts[i][1]-pts[j][1],z=pts[i][2]-pts[j][2];
      const dist=Math.sqrt(x*x+y*y+z*z),err=dist-lengths[i][j];
      sum+=err*err;
      if(grad){
        const scale=err/(dist||1);
        for(let k=0;k<3;k++){
          const change=(pts[i][k]-pts[j][k])*scale;
          grad[i][k]+=change;grad[j][k]-=change;
        }
      }
    }
    return sum;
  }
  let loss=stress(coords), rate=.08;
  for(let iter=0;iter<140&&loss>1e-10;iter++){
    const grad=coords.map(()=>[0,0,0]);
    stress(coords,grad);
    const next=coords.map((p,i)=>{
      const step=p.map((x,k)=>x-rate*grad[i][k]);
      const scale=radii[i]/(Math.hypot(...step)||1);
      return step.map(x=>x*scale);
    });
    const err=stress(next);
    if(err<loss){coords=next;loss=err;rate*=1.04}
    else rate*=.5;
    if(rate<1e-6)break;
  }
  // Choose a viewing direction that separates the six closest labels.
  let best=coords, quality=-Infinity;
  for(let t=0;t<60;t++){
    const yaw=t*2.4,pitch=Math.asin(2*(t+.5)/60-1);
    const trial=coords.map(([x,y,z])=>{
      const u=x*Math.cos(yaw)-z*Math.sin(yaw),v=z*Math.cos(yaw)+x*Math.sin(yaw);
      return [u,y*Math.cos(pitch)-v*Math.sin(pitch),y*Math.sin(pitch)+v*Math.cos(pitch)];
    });
    const top=[[0,0,0],...trial.slice(0,6)];
    let score=0;
    for(let i=1;i<top.length;i++)for(let j=0;j<i;j++){
      const dx=top[i][0]-top[j][0],dy=top[i][1]-top[j][1];
      score+=Math.log(.01+Math.min(1,Math.hypot(dx,dy*3)));
    }
    if(score>quality){quality=score;best=trial}
  }
  coords=best;
 let squared=0,denom=0;
 for(let i=0;i<ids.length;i++)for(let j=0;j<i;j++){
   const original=lengths[i][j];
   const measured=Math.hypot(...coords[i].map((x,k)=>x-coords[j][k]));
   squared+=(original-measured)**2;denom+=original**2;
 }
 return {offsets:Object.fromEntries(ids.map((id,i)=>[id,coords[i]])),stress:Math.sqrt(squared/(denom||1))};
}
