import { applySolDirectedCriticSwapsV111 } from "./professor-sol-directed-critic-v1-1-1";
import type { RetrievalResultV11, SolDirectedConstructedDeckV11 as Deck } from "./professor-sol-directed-types-v1-1";
import type { priceBuild } from "./professor-budget-server";

// A cap is a constraint on the list we grade. Only use the original role pool,
// pass every substitution through the same guards as Critic, and price it again.
export async function repairBudget(
  initial:Deck, retrieval:RetrievalResultV11, assess:Awaited<ReturnType<typeof priceBuild>>,
  decision:{bracket:number;text?:string}, accepts:(deck:Deck)=>boolean
){
  let deck=initial;
  const changes:string[]=[];
  if(!assess.hard)return {deck,changes};
  const dict=retrieval.candidateDictionary;
  const pools=new Map(retrieval.requirementPools.map(p=>[p.requirementId,p.oracleIds]));
  const lands=new Map(retrieval.landPool.entries.map(c=>[c.name,c]));
  const excluded=new Set(retrieval.prohibitedOracleIds);
  const spent=new Set<string>();
  for(let pass=0;pass<16;pass++){
    const report=await assess(deck);
    const excess=(k:keyof typeof report.amounts)=>Math.max(0,report.amounts[k]-(report.limits[k]?.max??Infinity));
    if(!report.excess.length&&!report.unknown.length)break;
    const used=new Set([deck.commander,...deck.nonlands,...deck.lands].map(c=>c.name));
    const options:{cut:string;add:string;score:number;reason:string}[]=[];
    function consider(cut:string,add:string,group:"Nonlands"|"Lands",rank:number,copies=1){
      if(spent.has(add)||used.has(add)||spent.has(cut))return;
      const cost=assess.cents(cut,copies),price=assess.cents(add,1);
      const covered=report.limits[group]?.max!=null||report.limits.Total?.max!=null;
      const need=Math.max(excess(group),excess("Total"));
      if(!covered||price==null||cost!=null&&(!need||price>=cost))return;
      const saved=(cost??price)-price;
      const score=(cost==null?1000000:Math.min(need,saved))-rank*2-Math.max(0,saved-need)*0.01;
      options.push({cut,add,score,reason:cost==null?"Known price for a capped slot.":"Budget adjustment in the same role. Saves $"+(saved/100).toFixed(2)+"."});
    }
    for(const c of deck.nonlands){
      if(c.structuralNecessity==="REQUIRED")continue;
      const pool=pools.get(c.primaryArchitectRequirement)??[];
      pool.forEach((id,i)=>{
        const alt=dict[id];
        if(!alt||alt.isLand||excluded.has(id))return;
        consider(c.name,alt.name,"Nonlands",i);
      });
    }
    for(const c of deck.lands){
      const current=lands.get(c.name);
      if(!current||current.isBasic)continue;
      retrieval.landPool.entries.forEach((alt,i)=>{
        if(!alt.resolved||excluded.has(alt.oracleId)||alt.category!==current.category||!!alt.bounce!==!!current.bounce)return;
        const source=dict[current.oracleId],next=dict[alt.oracleId];
        if(!source||!next||source.colorIdentity.some(k=>!next.colorIdentity.includes(k)))return;
        consider(c.name,alt.name,"Lands",i,c.copies);
      });
    }
    let changed=false;
    for(const {score,...swap} of options.sort((a,b)=>b.score-a.score).slice(0,100)){
      const trial=applySolDirectedCriticSwapsV111({deck,swaps:[swap],landPool:retrieval.landPool,
        allowLandSwaps:true,candidateDictionary:dict,decision:{...decision,review:false}});
      if(!trial.appliedSwaps.length||!accepts(trial.deck))continue;
      deck=trial.deck;
      spent.add(swap.cut);spent.add(swap.add);
      changes.push(swap.cut+" → "+swap.add);
      changed=true;
      break;
    }
    if(!changed)break;
  }
  return {deck,changes};
}
