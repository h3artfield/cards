"use client";

import {useState} from "react";
import {familyFor} from "@/lib/semantic-visualization/creature-language";
import {findPatterns} from "@/lib/professor-deck-editor/fit-patterns";
import type {Brief} from "@/lib/professor-deck-editor/fit-brief";
import type {PrintMap} from "@/lib/professor-deck-editor/deck-fit";
import type {assessFit} from "@/lib/professor-deck-editor/fit-assessment";

export function ThemeDirections({brief,confirmed,review,prints,apply,busy,inspect,readArt}:{
  brief:Brief; confirmed:boolean; review:ReturnType<typeof assessFit>; prints:PrintMap;
  apply:(b:Brief|null)=>void; busy:boolean; inspect:(group:string)=>void; readArt:()=>void;
}){
  const [all,expand]=useState(false);
  const [active,focus]=useState("");
  const rows=review.rows;
  const patterns=findPatterns(rows.map(r=>r.card),prints.artists);
  const art=rows.filter(r=>r.source==="Artwork"||r.source==="Art detail"||
    prints.options?.get(r.card.name)?.some(p=>p.art&&p.id===prints.shown?.get(r.card.name)&&prints.chosen?.get(r.card.name)?.fitArt?.level!=="absent"));
  const samples=art.flatMap(({card})=>{
    const hit=prints.options?.get(card.name)?.find(p=>p.id===prints.shown?.get(card.name)&&p.art);
    return hit?[hit]:[];
  }).slice(0,3);
  const types=brief.mode==="type"?brief.terms.split(",").flatMap(s=>familyFor(s)?.types??[s.trim()]):[];
  const counted=types.map(t=>({t,count:rows.filter(r=>r.card.typeLine.split(" // ")[0].split("—")[1]?.trim().split(/\s+/).some(s=>s.toLowerCase()===t.toLowerCase())).length})).filter(x=>x.count);
  const id=(p:typeof patterns[number])=>p.kind+" "+p.name;
  const picked=patterns.find(p=>id(p)===active);
  const firstByKind=patterns.filter((p,i)=>patterns.findIndex(g=>g.kind===p.kind)===i);
  const shortlist=patterns.filter((p,i)=>i<3||firstByKind.includes(p));
  const performance=brief.mode==="performance";
  const label=brief.title||brief.terms||brief.art||brief.sets||"Open theme";
  const visible=all?patterns:shortlist;
  const alternative=!performance&&!confirmed&&patterns.find(p=>
    (p.kind==="Strategy"||p.kind==="Creature type")&&p.name!==label&&
    (p.cards.length>Math.max(7,review.summary.matched*1.3)||label==="Spells"&&p.cards.length>=5));
  return <section className="fc-directions" aria-label="Theme findings">
    <div className="fc-focus">
      <span className="fc-over">{performance?"Your priority":confirmed?"Your theme":"Suggested theme"}</span>
      <h3>{label}</h3>
      {alternative&&<p><strong>Which plan matters more?</strong> {alternative.cards.length} cards point to {alternative.name.toLowerCase()}. <button
        type="button" className="dq-link" aria-expanded={active===id(alternative)}
        onClick={()=>{expand(true);focus(active===id(alternative)?"":id(alternative))}}>Compare {alternative.name}</button></p>}
      {performance?<p>Swaps prioritize game plan, speed and resilience within Bracket {review.table.profile.bracket}. Theme scoring is off.</p>:<>
        {counted.length>0&&<p><b>Matching types · a card can have several</b>{counted.map(({t,count})=>t+" ×"+count).join(" · ")}</p>}
        {!!types.length&&<details><summary>All qualifying types</summary><p>{types.join(" · ")}</p></details>}
        {(brief.mode==="style"||brief.mode==="palette")&&<p>Matches the {brief.mode==="style"?"estimated illustration style":"dominant hue"} of chosen front illustrations. Review versions under Card breakdown.</p>}
        {brief.mode==="artist"&&<p><b>Illustrator</b>{brief.terms} · Only your chosen printings earn credit.</p>}
        {brief.mode==="engine"&&<p><b>Strategy</b>{brief.terms} · Matched against rules text.</p>}
        {brief.mode==="text"&&<p><b>Matching words</b>{brief.terms}</p>}
        {brief.sets&&<p><b>Editions</b>{brief.sets}</p>}
        {brief.style&&<p><b>Commander art style</b>{brief.style}</p>}
        {brief.art&&<p><b>Artwork candidates · {brief.art.replaceAll("-"," ").replaceAll(", "," or ")}</b>
          {art.length?art.slice(0,3).map(r=>r.card.name).join(" · ")+(art.length>3?" and "+(art.length-3)+" more":""):"No matching illustrations confirmed yet."}</p>}
        {samples.length>0&&<div className="fc-samples">
          {samples.map(p=><a key={p.id} title={p.name+" · "+p.set+" #"+p.number} target="_blank" rel="noreferrer"
            href={"https://scryfall.com/card/"+encodeURIComponent(p.set)+"/"+encodeURIComponent(p.number)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.image} alt={p.name+" · "+p.set+" #"+p.number} referrerPolicy="no-referrer"/>
          </a>)}
        </div>}
        <div className="fc-directions-actions">
          <button type="button" className="dq-link" onClick={()=>inspect("Matches")}>See matches ↓</button>
          <button type="button" className="dq-link" onClick={readArt}>Read commander art</button>
        </div>
      </>}
    </div>
    <div className="fc-ranking">
      <span className="fc-over">What repeats in this deck</span>
      <small>Distinct cards · artists use displayed printings</small>
      {!patterns.length&&<p>No repeated types, artists or supported mechanics found yet.</p>}
      {visible.map(p=><button className="fc-pattern" key={id(p)} type="button" aria-expanded={id(p)===active} onClick={()=>focus(active===id(p)?"":id(p))}>
        <span>{p.name}</span><small>{p.kind}</small><b>{p.cards.length}</b>
        <span className="fc-track" aria-hidden="true"><i style={{width:100*p.cards.length/patterns[0].cards.length+"%"}}/></span>
      </button>)}
      {patterns.length>shortlist.length&&<button type="button" className="dq-link" onClick={()=>{expand(!all);focus("")}}>{all?"Show fewer":"All "+patterns.length+" patterns"}</button>}
      {picked&&<div className="fc-detail">
        <b>{picked.name} · {picked.cards.length}</b>
        <p>{picked.cards.join(" · ")}</p>
        {picked===alternative&&<small>{review.summary.matched} direct matches for {label}. {picked.cards.filter(n=>rows.some(r=>r.card.name===n&&r.grade===1)).length} cards match both. Choosing a theme changes the score and suggestions. Your cards stay in place.</small>}
        {picked.kind==="Artist"&&<small>Displayed art can differ from your physical copy. Confirm individual printings before scoring.</small>}
        <button type="button" className="dq-sub" disabled={busy} onClick={()=>{apply({...picked.brief,table:review.table.profile.bracket});focus("")}}>Use this theme</button>
      </div>}
    </div>
    <div className="fc-directions-actions fc-choose">
      {!confirmed&&<button type="button" className="dq-sub" disabled={busy} onClick={()=>apply({...brief,table:review.table.profile.bracket})}>Use suggested theme</button>}
      {!performance&&<button className="dq-link" type="button" disabled={busy} onClick={()=>apply({mode:"performance",title:"Play to win",terms:"",table:review.table.profile.bracket})}>Focus on winning</button>}
      {confirmed&&<button className="dq-link" type="button" disabled={busy} onClick={()=>apply(null)}>Return to suggestions</button>}
    </div>
  </section>;
}
