import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { commanderAccess, manaProfile } from "@/lib/professor-deck-editor/mana-tuning";
import { manaTrial } from "@/lib/professor-deck-editor/mana-health";
import { chance } from "@/lib/professor-deck-editor/opening-odds";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import { pigment } from "./ColorBand";
import "./mana-tuning.css";

type Props = {cards:Piece[];repair?:import("@/lib/professor-deck-editor/workshop").Plan;review?:()=>void; ask?:(question:string)=>void; close?:()=>void; inspect?:(card:Piece)=>void};
const pct=(value:number|null)=>value==null?"—":value+"%";

export function ManaTuning({cards,ask,close,inspect,repair,review}:Props){
  const profile=useMemo(()=>manaProfile(cards),[cards]);
  const {n,rows,landCount,missing,flexible,flex,total}=profile;
  const leaders=useMemo(()=>profile.leaders.map(card=>({card,odds:commanderAccess(profile,card),trial:manaTrial(cards,1600,42,card)})),[profile,cards]);
  const [color,selectColor]=useState("");
  const [key,selectTest]=useState("");
  const [extra,setExtra]=useState(1);
  const panel=useRef<HTMLElement>(null);
  const inline=!!close;
  useEffect(()=>{
    if(inline && panel.current){
      panel.current.focus({preventScroll:true});
      panel.current.scrollIntoView({block:"nearest"});
    }
  },[inline]);
  const {active,test,rehearsal}=useMemo(()=>{
    const active=rows.find(r=>r.color===color)??rows.reduce<typeof rows[number]|undefined>((best,r)=>
      !best || (r.tests[0].odds??101)<(best.tests[0].odds??101)?r:best,undefined);
    const test=active?.tests.find(t=>t.card.key===key)??active?.tests[0];
    const held=test?.card;
    const rehearsal=held&&!held.isCommander?manaTrial(cards,1600,42,held):null;
    return {active,test,rehearsal};
  },[cards,rows,color,key]);
  const name=active?pigment[active.color][0].toLowerCase():"";
  const modeled=(rehearsal??leaders[0]?.trial)?.rows.find(r=>r.color===active?.color);
  const limit=active?Math.min(5,landCount-active.count):0;
  const delta=Math.min(limit,extra);
  const after=active && test?.odds!=null?chance(n,active.count+delta,7+test.by,test.need):null;
  return <section className="mana-tune" ref={panel} tabIndex={-1} aria-label="Mana tuning"
    onKeyDown={e=>{if(e.key==="Escape"&&e.target===panel.current)close?.()}}>
    <div className="mt-heading">
      <h3>Mana tuning</h3>
      <span>{landCount} land options{flex>0?" including "+flex+" land backs":""} · {n} in library</span>
      {close&&<button type="button" onClick={close} aria-label="Close mana tuning">×</button>}
    </div>
    {missing>0&&<p>Missing card data for {missing} {missing===1?"card":"cards"}. Counts are partial. Odds will appear when the data is available.</p>}
    {leaders.map(({card,odds,trial})=>(odds!=null||trial.commander!=null)&&<div key={card.key}><div className="mt-leader">
      <strong>{trial.commander==null?pct(odds):`~${Math.round(trial.commander)}%`}</strong>
      <span>{trial.commander!=null?"of opening sequences could pay for":"chance to draw separate land sources for"} <b>{card.name}</b> by turn {trial.turn||Math.max(1,Math.ceil(card.mv??0))}.</span>
    </div>
    {trial.tested>0&&<details><summary>{trial.tested.toLocaleString("en-US")} hands · {trial.fetches} fetch {trial.fetches===1?"land":"lands"} · {trial.tapped} delayed or conditional entries · {trial.ramp} ramp {trial.ramp===1?'card':'cards'}</summary>
      <p>Starting with seven and drawing once per turn, we try to pay the full printed cost. Fetches need matching lands still in the library. We check entry timing, pay for ramp and wait for creatures to untap. No mulligans, opposing plays or extra draws. Assumes three opponents and paying life when possible. Some conditional abilities are omitted.</p>
      {odds!=null&&<p>For comparison, {pct(odds)} of draws contain separate potential land sources for the required symbols alone.</p>}
      {!!trial.deadFetches&&<p>{trial.deadFetches} fetch lands have no matching targets.</p>}
    </details>}
    </div>)}
    <p>The smoke shows the deck’s color mix. Spell demand counts {total} fixed mana symbols, including commanders. Direct lands include conditional sources. A dual land can appear in two rows.</p>
    {active&&test?<><div className="mt-grid">
      <div className="mt-row mt-labels"><span>Mana</span><span>Spell demand</span><span>Direct lands</span><span>Hardest direct draw</span></div>
      {rows.map(row=>{
        const [label,bright,deep,,path]=pigment[row.color];
        const hardest=row.tests[0];
        return <button key={row.color} type="button" className="mt-row" aria-pressed={row===active}
          style={{"--pigment":row.color==="B"?"#bc9be5":bright,"--shade":deep} as CSSProperties}
          onClick={()=>{selectColor(row.color);selectTest("");setExtra(1)}}>
          <span><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={path}/></svg>{label}</span>
          <span>{Number(row.share.toFixed(1))}% <em>· {row.pips}</em><i><i style={{width:row.share+"%"}}/></i></span>
          <span>{row.count} / {landCount}<i><i style={{width:100*row.count/Math.max(1,landCount)+"%"}}/></i></span>
          <span>{hardest.card.name} <em>{pct(hardest.odds)} by T{hardest.by}</em></span>
        </button>
      })}
    </div>
    <div className="mt-test">
      <label>Test {name} mana
        <select value={test.card.key} onChange={e=>selectTest(e.target.value)}>
          {active.tests.map(t=><option key={t.card.key} value={t.card.key}>{t.card.name} {t.card.manaCost}</option>)}
        </select>
      </label>
      {test.odds!=null&&<div className="mt-result" aria-live="polite">
        <span>See {test.need} {name} {test.need===1?"source":"sources"} by turn {test.by}</span>
        <strong>{pct(test.odds)}{delta>0&&<> → <b>{pct(after)}</b></>}</strong>
      </div>}
      {limit>0&&test.odds!=null&&<label>Direct sources only
        <select value={delta} onChange={e=>setExtra(Number(e.target.value))}>
          {Array.from({length:limit},(_,i)=><option key={i} value={i+1}>+{i+1} {name} {i?"sources":"source"}</option>)}
        </select>
      </label>}
    </div>
    {rehearsal?.commander!=null&&<p className="mt-held" aria-live="polite"><b>With {test.card.name} in your opening hand</b> · about {Math.round(rehearsal.commander)}% of {rehearsal.tested.toLocaleString("en-US")} sequences could pay its full cost by turn {rehearsal.turn}, including modeled fetches, tapped lands and ramp.</p>}
    <p>The arrows show direct sources alone, with the same land count. {modeled&&<>The timing test uses {modeled.direct} direct {name} sources plus {modeled.fetch} {modeled.fetch===1?"fetch":"fetches"} with matching targets. It excludes sources that rely on an opponent’s lands.</>}</p>
    {flexible>0&&<p>Hybrid, Phyrexian and snow symbols are excluded. {flexible} {flexible===1?"card has":"cards have"} flexible or special costs.</p>}
    <details key={active.color}><summary>View {active.count} potential direct {name} sources</summary>
      <div className="mt-sources">{active.sources.map(c=>{
        const text=(c.quantity>1?c.quantity+" × ":"")+c.name;
        return inspect?<button type="button" key={c.key} onClick={()=>inspect(c)}>{text} ↗</button>:<span key={c.key}>{text}</span>
      })}</div>
    </details>
    {repair?.out&&review&&<div className="mt-repair"><span>Land to review</span>
      <button type="button" onClick={review}>{repair.out.name} → {repair.add.name} ↗</button>
    </div>}
    {ask&&test.odds!=null&&<button className="mt-ask" type="button" onClick={()=>ask(
      "Help me tune "+name+" mana for "+test.card.name+" by turn "+test.by+". I count "+active.count+" potential "+name+" land sources."+
      (delta?" Suggest land swaps to add "+delta+" more without losing my commander's other colors.":" Check whether the sources are usable on time.")+
      " Check tapped lands, fetch targets and restrictions. Keep the land count fixed and explain the trade-offs."
    )}>Ask the Professor about {name} mana ↗</button>}</>:<p>No fixed colored or colorless symbols found in the casting costs.</p>}
  </section>;
}
