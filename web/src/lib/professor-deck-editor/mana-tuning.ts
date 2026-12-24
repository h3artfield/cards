import { chance } from "./opening-odds";
import type { Piece } from "./workshop";

const colors = [..."WUBRGC"];
const basics: Record<string,string> = {plains:"W", island:"U", swamp:"B", mountain:"R", forest:"G", wastes:"C"};
const size = (cards: Piece[]) => cards.reduce((n,c)=>n+c.quantity,0);
const cost = (c: Piece) => (c.manaCost??"").split("//")[0].trim();
const symbols = (c: Piece) => Array.from(cost(c).matchAll(/\{([WUBRGC])\}/g), m=>m[1]);
const turn = (c: Piece) => Math.max(1,Math.ceil(c.mv??0));
function produces(c:Piece, color:string) {
  const basic=basics[c.name.toLowerCase().replace(/^snow-covered /,"")];
  return basic ? basic===color : !!c.produces?.includes(color);
}

export function manaProfile(cards: Piece[]) {
  const active=cards.filter(c=>!c.bench && c.quantity>0);
  const library=active.filter(c=>!c.isCommander);
  const n=size(library);
  const lands=library.filter(c=>c.land || c.flexLand);
  const spells=active.filter(c=>!c.land);
  const missing=size(active.filter(c=>c.unknown || (c.land
    ? !c.produces && !basics[c.name.toLowerCase().replace(/^snow-covered /,"")]
    : c.manaCost==null)));
  const flexible=size(spells.filter(c=>/\{[^}]*[/S][^}]*\}/.test(cost(c))));
  const total=spells.reduce((sum,c)=>sum+c.quantity*symbols(c).length,0);
  const rows=colors.map(color=>{
    const sources=lands.filter(c=>produces(c,color));
    const count=size(sources);
    let pips=0;
    const tests=spells.flatMap(card=>{
      const need=symbols(card).filter(k=>k===color).length;
      if(!need)return [];
      pips+=need*card.quantity;
      const by=turn(card);
      const odds=missing||card.mv==null?null:chance(n,count,7+by,need);
      return [{card,by,need,odds}];
    }).sort((a,b)=>(a.odds??101)-(b.odds??101)||a.by-b.by||a.card.name.localeCompare(b.card.name));
    return {color,count,sources,pips,tests,share:total?100*pips/total:0};
  }).filter(r=>r.pips);
  return {n,lands,landCount:size(lands),flex:size(lands.filter(c=>!!c.flexLand)),rows,missing,flexible,total,
    leaders:active.filter(c=>c.isCommander && !c.land && !!cost(c))};
}

function combinations(n:number,k:number) {
  if(k>n)return 0;
  let v=1;
  for(let i=1;i<=k;i++)v=v*(n-i+1)/i;
  return v;
}

// Count unordered hands by groups of interchangeable sources. A bit in
// "reachable" represents one subset of paid pips. Extend from the old
// subsets only, so one dual land can never pay two symbols at once.
export function commanderAccess(profile:ReturnType<typeof manaProfile>, card:Piece) {
  const need=symbols(card);
  const draw=7+turn(card);
  if(!need.length || (need.length>5&&new Set(need).size>1) || card.mv==null || profile.missing || draw>profile.n ||
    draw>20 || /[\/S]/.test(cost(card)))return null;
  if(new Set(need).size===1) {
    const sources=profile.rows.find(r=>r.color===need[0])?.count??0;
    return chance(profile.n,sources,draw,need.length);
  }
  const groups=new Map<number,number>();
  let others=profile.n;
  for(const land of profile.lands){
    const mask=need.reduce((m,k,i)=>produces(land,k)?m|(1<<i):m,0);
    if(!mask)continue;
    others-=land.quantity;
    groups.set(mask,(groups.get(mask)??0)+land.quantity);
  }
  const full=(1<<need.length)-1;
  const paid=1<<full;
  function extend(reachable:number,mask:number){
    if(reachable===paid)return paid;
    let next=reachable;
    for(let subset=0;subset<full;subset++)if(reachable&(1<<subset)){
      for(let bits=mask&~subset;bits;bits&=bits-1)next|=1<<(subset|(bits&-bits));
    }
    return next&paid?paid:next;
  }
  let ways=[new Map([[1,1]])];
  for(const [mask,copies] of groups){
    const next=Array.from({length:draw+1},()=>new Map<number,number>());
    for(let used=0;used<ways.length;used++)for(const [state,weight] of ways[used]){
      let reachable=state;
      for(let i=0;i<=Math.min(draw-used,copies);i++){
        if(i)reachable=extend(reachable,mask);
        const bucket=next[used+i];
        bucket.set(reachable,(bucket.get(reachable)??0)+weight*combinations(copies,i));
      }
    }
    ways=next;
  }
  const hits=ways.reduce((sum,states,i)=>sum+(states.get(paid)??0)*combinations(others,draw-i),0);
  return Math.round(1000*hits/combinations(profile.n,draw))/10;
}
