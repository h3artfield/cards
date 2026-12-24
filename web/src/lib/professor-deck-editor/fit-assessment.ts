import {tableEvidence} from "./fit-table";
import type {Piece, diagnose} from "./workshop";
import type {fitLens} from "./deck-fit";

type Report=Pick<ReturnType<typeof diagnose>,"target"|"conflicts"|"links"|"groups"|"lands"|"third"|"directOdds"|"colorWarning">;
type Lens=ReturnType<typeof fitLens>;
type Relation={partner:string;reason:string;strength:number;leader:boolean};

// An answer that also draws a card occupies one deck slot. Assign each
// distinct spell to at most one job, subject to the same limits as the report.
// Cheapest theme matches are placed first to reserve neutral infrastructure.
// Augmenting paths move a flexible spell when a later one needs its slot.
function supportSlots(
  spells:{card:Piece;roles:string[];grade:number;direct:Relation[]}[],
  guide:{job:string;target:number}[],
  support:number,
){
  const slots=guide.flatMap(g=>Array<string>(g.target).fill(g.job));
  const assigned=new Map<number,typeof spells[number]>();
  function place(row:typeof spells[number],seen:Set<number>):boolean{
    for(const [i,job] of slots.entries()){
      if(seen.has(i))continue;
      const matches=job==="Interaction"
        ? row.roles.includes("Protection")||row.roles.includes("Answers")
        : row.roles.includes(job);
      if(!matches)continue;
      seen.add(i);
      const prior=assigned.get(i);
      if(!prior||place(prior,seen)){
        assigned.set(i,row);
        return true;
      }
    }
    return false;
  }
  const earned=(r:typeof spells[number])=>Math.max(r.grade,r.direct.length?support:0);
  for(const row of spells.filter(r=>r.roles.length&&earned(r)<1).sort((a,b)=>earned(a)-earned(b)))
    place(row,new Set());
  return [...assigned.values()].reduce((sum,r)=>sum+1-earned(r),0);
}

// Work on distinct decisions. Twenty copies of one basic land can occupy
// twenty slots but they can't prove twenty independent design choices.
export function assessFit(cards:Piece[],lens:Lens,report:Report,confirmed:boolean){
  const table=tableEvidence(cards,report);
  const {profile}=table;
  const byName=new Map(cards.map(c=>[c.name,c]));
  const edges=new Map<string,Map<string,Relation>>();
  function connect(from:string,to:string,reason:string,strength:number){
    if(!byName.has(from)||!byName.has(to)||from===to||!reason||!Number.isFinite(strength)||strength<=0)return;
    if(!edges.has(from))edges.set(from,new Map());
    const row=edges.get(from)!;
    if((row.get(to)?.strength??0)<strength)row.set(to,{partner:to,reason,strength,leader:byName.get(to)!.isCommander});
  }
  for(const link of report.links){
    connect(link.from,link.to,link.reason,link.strength);
    connect(link.to,link.from,link.reason,link.strength);
  }
  const jobs=new Map<string,string[]>();
  for(const group of report.groups)for(const c of group.matches){
    jobs.set(c.name,[...(jobs.get(c.name)??[]),group.job]);
  }
  const grades=new Map([...byName.values()].map(card=>[card.name,lens.grade(card)??0]));
  const rows=[...byName.values()].map(card=>{
    const links=[...(edges.get(card.name)?.values()??[])].sort((a,b)=>b.strength-a.strength||a.partner.localeCompare(b.partner));
    // A broad cast trigger is worth showing but not enough by itself
    // to declare that a spell has an engine or survives losing the leader.
    const specific=links.filter(l=>l.strength>=.8);
    const direct=specific.filter(link=>grades.get(link.partner)===1);
    const roles=jobs.get(card.name)??[];
    const grade=grades.get(card.name)!;
    const source=lens.edition(card)?"Edition":lens.artLevel(card)===1?"Artwork":grade===1?"Theme":lens.art(card)?"Art detail":grade>0?"Related":"";
    return {card,links,specific,direct,roles,grade,source};
  });
  const count=lens.read(cards);
  const spells=rows.filter(r=>!r.card.land&&!r.card.isCommander);
  const matches=rows.filter(r=>r.grade===1);
  const connected=spells.filter(r=>r.specific.length);
  const independent=connected.filter(r=>r.specific.some(l=>!l.leader));
  const themedSpells=spells.filter(r=>r.grade>0);
  const helpers=rows.filter(r=>r.grade<1&&r.direct.length).sort((a,b)=>b.direct.length-a.direct.length);
  const weak=spells.filter(r=>!r.specific.length&&!r.roles.length);
  // Interaction ranges are advice, not legality thresholds. Exhibition and
  // battlecruiser lists needn't buy points with extra counterspells.
  const guide:{job:string;total:number;target:number}[]=report.groups.filter(g=>
    profile.bracket>1&&g.job!=="Answers"&&(profile.bracket>=3||g.job!=="Protection"));
  if(profile.bracket>=3)guide.push({job:"Interaction",
    total:table.interactive.reduce((n,c)=>n+c.quantity,0),target:profile.bracket===3?6:9});
  const gaps=guide.filter(g=>g.total<g.target);
  // Each match can earn one point at most. Related motifs earn half.
  // Do not award visual credit just for being a powerful or linked card.
  const themeFraction=rows.reduce((v,r)=>v+r.grade,0)/Math.max(1,rows.length);
  // A real interaction or an identified job gives a thematic spell a
  // purpose. Track pair coverage separately, including commander reliance.
  const purposeful=themedSpells.filter(r=>r.roles.length||r.specific.length);
  const purpose=(spells.length-weak.length)/Math.max(1,spells.length);
  const coverage=connected.length/Math.max(1,spells.length);
  const roles=guide.length?guide.reduce((s,g)=>s+Math.min(1,g.total/g.target),0)/guide.length:1;
  const mana=report.colorWarning==="Check colors"?0:
    Math.min(report.third??0,report.directOdds??100)/100;
  // High-power tables put extra pressure on redundancy and the chance of
  // seeing responses. This is a draw estimate, not a probability of winning.
  const independentShare=independent.length/Math.max(1,connected.length);
  const highTable=profile.bracket>=4;
  const resilience=(independentShare+(table.odds??0)/100)/2;
  const playFraction=!guide.length?(purpose+coverage+mana)/3:
    (purpose+coverage+roles+mana+(highTable?resilience:0))/(highTable?5:4);
  // A card cannot collect multiple awards for the same slot. Use per-card
  // contributions so even a small art improvement can never lower Fit.
  const f=profile.functionWeight/100;
  // One central card can have a specific interaction with dozens of generic
  // staples. Count every relationship, but grant at most two helpers' worth
  // of credit per direct match. Split that budget across ungraded helpers so
  // ordering and a duplicated edge can't promote a card over another.
  const supporting=helpers.filter(r=>r.grade===0).length;
  const support=lens.strict?0:profile.support/100*Math.min(1,2*matches.length/Math.max(1,supporting));
  let themePoints=0,workingPoints=0,neutralLands=0;
  for(const row of rows){
    const contribution=Math.max(row.grade,row.direct.length?support:0);
    if(row.card.land&&!row.card.isCommander)neutralLands+=1-contribution;
    const works=row.card.land||row.card.isCommander?purpose:Number(!!(row.roles.length||row.specific.length));
    themePoints+=contribution;
    workingPoints+=contribution*works;
  }
  const joint=themePoints?workingPoints/themePoints:0;
  const fitPoints=themePoints*(1-f)+f*(workingPoints+themePoints*playFraction)/2;
  // An art-only brief asks about every printing. Exhibition asks about every
  // deliberate choice. For other tables compare both the whole list and the
  // space left for expression after routine mana and bounded support slots.
  // This never grants points for unrelated cards. A matching land or support
  // spell still improves coverage of the whole list. The planner's 40-land
  // upper guide prevents extreme land piles scoring off a tiny denominator.
  const adjusted=profile.bracket!==1&&!lens.strict;
  const allSlots=Math.max(1,rows.length);
  const minimumCore=Math.min(allSlots,100-40-guide.reduce((sum,g)=>sum+g.target,0));
  const reserved=adjusted?supportSlots(spells,guide,support):0;
  const coreSlots=adjusted?Math.max(1,minimumCore,allSlots-neutralLands-reserved,themePoints):allSlots;
  const fitFraction=(fitPoints/allSlots+fitPoints/coreSlots)/2;
  const offPlan=weak.filter(r=>r.grade===0);
  // Counterfactual: which themed spells lose their last specific partner
  // when one permanent is removed? Count each dependent only once.
  const anchors=rows.map(row=>({
    card:row.card,
    stranded:themedSpells.filter(s=>s.specific.length===1&&s.specific[0].partner===row.card.name).map(s=>s.card.name)
  })).filter(a=>a.stranded.length).sort((a,b)=>b.stranded.length-a.stranded.length);
  const fragile=anchors.filter(a=>a.stranded.length>=2);
  const ready=confirmed&&count.score!==null&&spells.length>0;
  const provisional=confirmed&&lens.active&&count.total===100&&spells.length>0&&cards.some(c=>c.isCommander)&&
    !cards.some(c=>c.unknown||!Number.isInteger(c.quantity)||c.quantity<1)
    ? Math.round(100*fitFraction):null;
  const score=ready?provisional:null;
  const summary={score,provisional,adjusted,coreSlots,themePoints,supportCredit:Math.round(support*1000)/10,
    resilience:Math.round(100*resilience),bracket:profile.bracket,theme:Math.round(100*themeFraction),play:Math.round(100*playFraction),
    linked:connected.length,independent:independent.length,spells:spells.length,purpose:Math.round(100*purpose),joint:Math.round(100*joint),
    functional:purposeful.length,themed:themedSpells.length,distinct:rows.length,matched:matches.length,
    roles:Math.round(100*roles),mana:Math.round(100*mana)};
  return {table,summary,rows,helpers,weak,offPlan,gaps,fragile};
}
