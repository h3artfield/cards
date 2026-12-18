import type {DeckMapCard,DeckLink} from "./deck-links";
import type {Story} from "./compositions";
import {cloudLabel} from "./card-clouds";

export type LayoutPoint = {name:string;x:number;y:number;z:number;group:number;degree:number};
export type LayoutEdge = {a:number;b:number;weight:number;reason:string;signal:"text"|"sequence"|"replay"};
// The graph is undirected for distances. Keep the original directed evidence
// separately for arrows. A recurring support card should not pull every plan
// into a single blob, so each spring is degree-normalized.
export function interactionLayout(cards:DeckMapCard[],links:DeckLink[],stories:Story[]){
  const sorted=[...cards].sort((a,b)=>a.name.localeCompare(b.name,"en"));
  const index=new Map(sorted.map((c,i)=>[c.name,i]));
  const n=sorted.length;
  const byPair=new Map<number,LayoutEdge>();
  function add(from:string,to:string,w:number,reason:string,signal:LayoutEdge["signal"]){
    const a=index.get(from),b=index.get(to);
    if(a==null||b==null||a===b)return;
    const k=Math.min(a,b)*n+Math.max(a,b);
    if((byPair.get(k)?.weight??0)<w)byPair.set(k,{a,b,weight:w,reason,signal});
  }
  for(const l of links)add(l.from,l.to,l.strength,l.reason,"text");
  for(const s of stories){
    if(!["Win line","Table line","Forge replay"].includes(s.source))continue;
    const replay=s.source==="Forge replay"||s.caveat.startsWith("Forge replay");
    for(let j=1;j<s.names.length;j++)add(s.names[j-1],s.names[j],replay?1.8:1.24,s.title,replay?"replay":"sequence");
  }
  const edges=[...byPair.values()];
  const adj=sorted.map(()=>new Map<number,number>());
  const degree=new Float64Array(n);
  for(const {a,b,weight:w} of edges){
    adj[a].set(b,w);adj[b].set(a,w);degree[a]+=w;degree[b]+=w;
  }
  // Local modularity optimization on actual links, independent of archetype.
  const groups=sorted.map((_,i)=>i), totals=degree.slice();
  const volume=degree.reduce((a,b)=>a+b,0)||1;
  for(let t=0;t<20;t++){
    let moved=false;
    for(let i=0;i<n;i++){
      if(!degree[i])continue;
      const scores=new Map<number,number>();
      const old=groups[i];totals[old]-=degree[i];
      for(const [j,w] of adj[i])scores.set(groups[j],(scores.get(groups[j])??0)+w);
      const gain=(g:number)=>(scores.get(g)??0)-degree[i]*totals[g]/volume;
      let best=old;
      for(const g of scores.keys())if(gain(g)>gain(best)+1e-8)best=g;
      if(best!==old)moved=true;
      groups[i]=best;totals[best]+=degree[i];
    }
    if(!moved)break;
  }
  // Merge communities when the observed weight between them exceeds the
  // configuration-model expectation. This avoids splitting a dense tribe
  // into one community per payoff just because their degrees are high.
  for(let i=0;i<n;i++){
    const cross=new Map<number,number>();
    for(const e of edges){
      const g=groups[e.a],h=groups[e.b];if(g===h)continue;
      const k=Math.min(g,h)*n+Math.max(g,h);
      cross.set(k,(cross.get(k)??0)+e.weight);
    }
    let best=1e-8,from=-1,to=-1;
    for(const [k,w] of cross){
      const a=Math.floor(k/n),b=k%n,gain=w-totals[a]*totals[b]/volume;
      if(gain>best){best=gain;from=a;to=b}
    }
    if(from===-1)break;
    for(let j=0;j<n;j++)if(groups[j]===from)groups[j]=to;
    totals[to]+=totals[from];totals[from]=0;
  }
  const points:LayoutPoint[]=sorted.map(({name},i)=>({
    name,degree:adj[i].size,group:degree[i]?groups[i]:-1,
    x:Math.sin(i*2.4),y:Math.cos(i*2.4),z:Math.sin(i*4.17)
  }));
  const active=points.flatMap((p,i)=>p.degree?[i]:[]);
  const dx=new Float64Array(n),dy=new Float64Array(n),dz=new Float64Array(n);
  function force(i:number,j:number,pull:number){
    const a=points[i],b=points[j];
    const x=(b.x-a.x)*pull,y=(b.y-a.y)*pull,z=(b.z-a.z)*pull;
    dx[i]+=x;dy[i]+=y;dz[i]+=z;dx[j]-=x;dy[j]-=y;dz[j]-=z;
  }
  for(let t=0;t<140;t++){
    dx.fill(0);dy.fill(0);dz.fill(0);
    for(let u=0;u<active.length;u++){
      const i=active[u],a=points[i];
      for(let v=0;v<u;v++){
        const j=active[v],b=points[j];
        const r2=(b.x-a.x)**2+(b.y-a.y)**2+(b.z-a.z)**2;
        force(i,j,-.035/(.01+r2));
      }
    }
    for(const {a,b,weight} of edges)force(a,b,.86*weight/(degree[a]*degree[b])**.4);
    for(const i of active){
      const a=points[i], step=Math.min(.33,(.18*(1-t/140)+.002)/(Math.hypot(dx[i],dy[i],dz[i])||1));
      a.x+=(dx[i]-.12*a.x)*step;a.y+=(dy[i]-.12*a.y)*step;a.z+=(dz[i]-.12*a.z)*step;
    }
  }
  const max=Math.max(.1,...active.map(i=>Math.hypot(points[i].x,points[i].y,points[i].z)));
  const clusters=new Map<number,number[]>();
  for(const i of active){
    const a=points[i];a.x/=max;a.y/=max;a.z/=max;
    const group=clusters.get(a.group)??[];group.push(i);clusters.set(a.group,group);
  }
  const communities=[...clusters].map(([id,members])=>{
    const hub=members.reduce((a,b)=>degree[a]>=degree[b]?a:b);
    const common=new Map<string,number>();
    for(const j of members){
      const s=cloudLabel(sorted[j]);common.set(s,(common.get(s)??0)+1);
    }
    const [label,count]=[...common].sort((a,b)=>b[1]-a[1])[0];
    return {id,members,hub:points[hub].name,label:count>members.length/2?label:points[hub].name.split(",")[0]};
  }).sort((a,b)=>b.members.length-a.members.length);
  return {points,edges,communities,isolated:n-active.length};
}
