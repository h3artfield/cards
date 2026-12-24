import { useMemo } from "react";
import { manaTrial, manaChange } from "@/lib/professor-deck-editor/mana-health";
import {previewExchange, type Piece, type Plan } from "@/lib/professor-deck-editor/workshop";

export function ManaChange({cards,plans}:{cards:Piece[];plans:Plan[]}) {
  const key=plans.map(p=>p.out?.key+"→"+p.add.key).join("|");
  // Preserve the draw slot of each replacement for a paired comparison.
  const readings=useMemo(()=>{
    let next=cards.slice();
    let before=manaTrial(cards,1600);
    const results=[];
    for(const p of plans){
      const index=next.findIndex(c=>c.key===p.out?.key);
      if(index<0)continue;
      next=previewExchange(next,{...p,existingCopies:undefined});
      const after=manaTrial(next,1600);
      const {risk}=manaChange(before,after);
      const result={name:p.add.name,before,after,risk};
      before=after;
      results.push(result);
    }
    return results;
  },[cards,key]); // eslint-disable-line react-hooks/exhaustive-deps
  if(!readings.length)return null;
  return <div className="mt-comparison">
    {readings.map(({name,before,after,risk})=><div key={name}>
      <strong>{readings.length>1?name+" · ":""}Mana check</strong>
      {risk&&<p role="status">{risk}</p>}
      {after.commander!=null&&before.commander!=null?<p>Commander mana by turn {after.turn} · {Math.abs(after.commander-before.commander)<1?`About even (~${Math.round(before.commander)}%)`:`${Math.round(before.commander)}% → ${Math.round(after.commander)}%`}</p>:
        <p>Commander cost or card data incomplete for the rehearsal.</p>}
      <details><summary>Sources and timing</summary>
        <p>Delayed or conditional entries {before.tapped} → {after.tapped} · Fetches {before.fetches} → {after.fetches} · Ramp {before.ramp} → {after.ramp}</p>
        {after.rows.map(r=>{
          const prior=before.rows.find(b=>b.color===r.color);
          return <p key={r.color}>{r.color} · {prior?.demand??0} → {r.demand} symbols · {prior?(prior.direct+prior.fetch):0} → {r.direct+r.fetch} sources including {r.fetch} fetches</p>
        })}
        <p>Estimate from 1,600 paired opening sequences with the same seed. One draw per turn, no mulligans or interaction. Counts supported ramp and land abilities. Changes under one percentage point are shown as about even. Estimates can vary with draw order.</p>
      </details>
    </div>)}
  </div>;
}
