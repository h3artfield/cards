import {manaHealth,manaChange,manaTrial,manaTargets} from "./mana-health";
import {diagnose,type Evidence,type Plan,type Target} from "./workshop";

// The workshop pool has already been screened for paper legality and color.
// Trade one unlocked land for one land. Never move an entire basic stack.
export function manaRepair(data:Evidence, target:Target, locks:string[]):Plan|null {
  const {cards,pool,pairs}=data;
  if(!pairs||cards.reduce((n,c)=>n+c.quantity,0)!==100)return null;
  const before=manaHealth(cards);
  if(!before.reliable||!before.rows.length)return null;
  const present=new Set(cards.map(c=>c.name));
  const protectedNames=new Set([...locks,...pairs.filter(pair=>pair.every(s=>present.has(s))).flat()]);
  const additions=pool.filter(c=>!/gains control|deals [3-9] damage to you|sacrifice .* unless|sacrifice .* at the beginning/i.test(c.oracleText)&&c.land&&!c.unknown&&!c.isCommander&&!present.has(c.name)&&c.quantity===1);
  const candidates:Plan[]=[];
  const report=diagnose(cards,target,pairs);
  const cuts=cards.filter(c=>c.land&&!c.isCommander&&!c.unknown&&!c.flexLand&&c.quantity===1&&
    !/\b(?:Snow|Legendary|Gate|Desert|Artifact|Forest|Island|Plains|Mountain|Swamp|Basic)\b/i.test(c.typeLine)&&
    !protectedNames.has(c.name)&&!c.peer?.direct&&!report.policy.gameChangers.includes(c.name)&&
    !/\b(?:opponent controls could produce|land you control could produce|channel|cycling|draw|exile|destroy|create|return|whenever|counter|becomes|each land|every land|all lands|sacrifice a creature)\b|add \{C\}\{C\}/i.test(c.oracleText));
  for(const out of cuts){
    const index=cards.indexOf(out);
    const next=cards.slice();
    for(const add of additions){
      next[index]=add;
      const after=manaHealth(next);
      const {delta,risk}=manaChange(before,after);
      if(risk||delta<.1||after.tapped>before.tapped||after.deadFetches>before.deadFetches)continue;
      const gains=after.rows.map((r,i)=>({row:r,prior:before.rows[i]}));
      if(gains.some(({row,prior})=>!prior||row.color!==prior.color||row.effective<prior.effective||row.untapped<prior.untapped))continue;
      const changed=gains.filter(({row,prior})=>row.untapped>prior.untapped||row.direct+row.fetch>prior.direct+prior.fetch);
      if(!changed.length&&after.deadFetches>=before.deadFetches)continue;
      const lines=changed.map(({row,prior})=>row.color+" sources "+(prior.direct+prior.fetch)+" → "+(row.direct+row.fetch)+
        (prior.untapped!==row.untapped?" ("+prior.untapped+" → "+row.untapped+" available immediately)":""));
      const targets=manaTargets(next,add);
      if(targets&&targets.length<3)continue;
      const detail=targets?" Fetch options include "+targets.slice(0,3).join(", ")+". "+(/pay 1 life/i.test(add.oracleText)?"Fetching costs 1 life. ":"")+"Each fetch uses up a target.":"";
      candidates.push({out,add,weight:delta,reason:"Keep "+before.lands+" land options. Counts include live fetches and exclude sources that depend on other players or lands in play. "+
        (lines.join(" · ")||"Remove a fetch with no targets")+ "."+detail+" Check prices and land abilities before saving."});
    }
  }
  if(!candidates.length)return null;
  const base=manaTrial(cards,1600);
  for(const p of candidates.sort((a,b)=>b.weight-a.weight).slice(0,6)){
    const next=cards.map(c=>c===p.out?p.add:c);
    const check=diagnose(next,target,pairs);
    if(check.floor>report.floor||check.conflicts.some(c=>!report.conflicts.includes(c)))continue;
    const preview=manaTrial(next,1600);
    if(base.commander!=null&&preview.commander!=null&&preview.commander<base.commander)continue;
    return p;
  }
  return null;
}
