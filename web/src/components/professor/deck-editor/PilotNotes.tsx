"use client";
import {checkClose,type ClosePlan} from "@/lib/deck-synthesis/professor-close-check";
import {useMemo,useState} from "react";
import {millProfile,pilotProfile,resolveMill} from "@/lib/professor-deck-editor/professor-pilot";
import type {Piece} from "@/lib/professor-deck-editor/workshop";
import "./pilot-notes.css";

export function PilotNotes({cards,pin,bracket}:{cards:Piece[];pin:(name:string)=>void;bracket:number}){
 const p=useMemo(()=>pilotProfile(cards),[cards]);
 const picks=(names:string[])=> <div className="pilot-links">{names.slice(0,6).map(n=><button key={n} type="button" onClick={()=>pin(n)}>{n} ↗</button>)}</div>;
 if(!p.leaders.length)return null;
 const leader=p.leaders[0];
 return <section className="pilot-notes">
   <header><small>Current cards · table {bracket}</small><h3>What holds this deck together?</h3>
    <p>{["","Keep your chosen theme intact. Agree on unusual cards before play.","Show how your plan develops and give the table time to react.","Set up a focused engine. Leave a window for interaction and a way to rebuild.","Expect early disruption. Budget for protection on your decisive turn.","Test your fastest line into interaction from the other seats."][bracket]}</p></header>
   <div className="pilot-grid">
    <article><small>Synergy · {p.connected.length} linked cards</small>
     <p>{p.first?p.first.from+" → "+p.first.to+". "+p.first.reason:"No direct interaction verified yet. Check the printed conditions before relying on this engine."}</p>
     {picks(p.connected)}</article>
    <article><small>Harmony · command-zone support</small>
     <p>{p.support.length?"Your commander can help with "+p.support.join(", ").toLowerCase()+". Check that the required mana and targets are available before cutting other sources.":"No general support role recognized. Keep enough independent ways to develop and draw."}</p>
     <b>Focus</b><p>{p.theme.length?p.focus+" of "+p.nonlands+" nonland library cards match "+p.theme.slice(0,3).join(", ")+" by text or type.":"No reliable theme count yet."}</p></article>
    <article><small>Resilience · remove the commander</small>
     <p>{p.backup?p.backup.from+" → "+p.backup.to+" still connects. "+p.backup.reason:"No independent connection recognized. Plan for a second cast."}</p>
     <p>{p.independent.length} cards retain an identified link. A link alone doesn’t prove a finish.</p></article>
    <article><small>Threat window · {p.protection.length} protection options</small>
     <p>{leader.name} {leader.mv!=null?"normally costs "+(leader.mv+2)+" mana on its second cast from the command zone.":"costs two more on its second cast from the command zone."} {p.protection.length?"Keep an answer available before exposing the engine.":"Look for an immediate payoff before passing priority."}</p>
     {p.responseChance!=null&&<p>{p.responseChance}% to see at least one cheap reactive spell in the first 11 cards. This counts instant-speed counters, phasing and protection signals at mana value two or less. Check which threats they actually answer.</p>}
     {picks((p.responses.length?p.responses:p.protection).map(c=>c.name))}<p>{p.recovery.length} possible recovery cards. Confirm the zone and target.</p></article>
   </div>
   {p.requirements.map((req,i)=><article key={i}>
    <small>What the commander needs · {req.condition}</small>
    <p>{req.total} library cards match this condition by printed type or text. {req.cheap} are spells with mana value two or less. Check casting restrictions and any required targets.</p>
    {req.opening&&<div className="pilot-access"><b>In your first 11 cards</b>
     <p>At least four lands{req.opening.requireOneSearchFrom!=null?" including a search land":""}, plus a matching spell costing two or less by mana value</p>
     <div><span>One or more</span><meter min="0" max="100" value={req.opening.oneOrMoreInputsPct}/><b>{req.opening.oneOrMoreInputsPct}%</b></div>
     <div><span>Two or more</span><meter min="0" max="100" value={req.opening.twoOrMoreInputsPct}/><b>{req.opening.twoOrMoreInputsPct}%</b></div>
     <p>Before mulligans and extra draws. These odds measure drawing the pieces. Colors, timing and removal still matter.</p>
    </div>}
    {picks(req.examples)}
   </article>)}
   {p.engine&&<article><small>Land entries · fuel and timing</small>
    <p>{p.engine.fetches.length} search lands · {p.engine.bounce.length} self-return options · {p.engine.bursts.length} potential multi-land spells. A fetch needs a legal target left. Returning a land uses another land play to retrigger.</p>
    {picks([...p.engine.bursts,...p.engine.fetches,...p.engine.bounce].map(c=>c.name))}</article>}
 </section>
}
export function ClosingNotes({cards,seats,pin,hasLine}:{cards:Piece[];seats:number;pin:(name:string)=>void;hasLine:boolean}){
 const profile=useMemo(()=>millProfile(cards),[cards]);
 const [entries,setEntries]=useState(5),[extra,setExtra]=useState(0);
 const [off,toggle]=useState<string[]>([]);
 const [sizes,resize]=useState<number[]>([]);
 if(!profile){
   if(hasLine)return null;
   const reason=cards.find(c=>/you win the game|loses? the game/i.test(c.oracleText));
   const source=reason??cards.find(c=>c.isCommander);
   return <article><h4>{reason?"Check this alternate condition":"The closing line needs review"}</h4>
    <p>{reason?"Verify every condition at resolution and check which players are affected.":"I haven’t verified a whole-table finish. Start with the actual effect, check what pays for it, then replay it after removal."}</p>
    {source&&<><button className="pw-chip" onClick={()=>pin(source.name)}>{source.name} ↗</button><p>{source.oracleText}</p></>}</article>
 }
 const choices=[...new Set([...(profile.source?[profile.source]:[]),...profile.flat.map(c=>c.name),...profile.multipliers])];
 const selected=new Set(choices.filter(n=>!off.includes(n)));
 const left=Array.from({length:seats-1},(_,i)=>sizes[i]??80);
 const result=resolveMill(profile,selected,entries,extra,left);
 return <article className="pilot-notes">
   <small>Mill · example board</small><h3>Empty every library</h3>
   {choices.length>0?<><p>Toggle permanents to see what survives removal before the lands enter. Include only pieces you can put into play.</p>
   <div className="pilot-links">{choices.map(n=><button type="button" key={n} aria-pressed={selected.has(n)} onClick={()=>toggle(old=>old.includes(n)?old.filter(x=>x!==n):[...old,n])}>{n}</button>)}</div>
   {profile.fuel.length>0&&<p>Possible bursts · {profile.fuel.slice(0,4).join(", ")}. Count lands actually entering, including replacements.</p>}
   <label>Land entries · {entries}<input type="range" min={1} max={15} value={entries} onChange={e=>setEntries(+e.target.value)}/></label>
   {profile.source&&<label>Other qualifying bodies · {extra}<input type="range" min={0} max={15} value={extra} onChange={e=>setExtra(+e.target.value)}/></label>}
   <p>{profile.source&&selected.has(profile.source)?result.bodies+" qualifying creatures including the commander. ":""}{result.multiplier>1?"The replacement effect multiplies the cards milled by "+result.multiplier+". ":""}{result.table/entries} per opponent per land entry{result.targeted?" and "+result.targeted/entries+" extra at A":""}.</p>
   <div className="pilot-grid">{left.map((n,i)=><label key={i}>Player {String.fromCharCode(i+65)} · {n} cards
    <input type="range" min={0} max={99} value={n} onChange={e=>resize(old=>{const next=[...old];next[i]=+e.target.value;return next})}/>
    <b>{result.remaining[i]} left</b></label>)}</div>
   <p aria-live="polite">{result.table} from each library{result.targeted?" plus "+result.targeted+" targeted at A":""}. {result.remaining.some(Boolean)?"You still need another effect or more triggers.":"All empty. Check for responses before the next draw."}</p>
   <p>Assumes legal targets, unchanged creatures and normal resolution. Only the toggled effects count. Additional triggers, graveyard resets and extra draws are excluded.</p></>:<p>Track cards remaining for each opponent. A single target spell can leave two players untouched.</p>}
   {profile.singles.length>0&&<p>Check the spell modes and order of play for {profile.singles.join(", ")}. Halving a library and rounding the amount milled up leaves half rounded down.</p>}
   <p>An opponent normally loses when they try to draw from an empty library.</p>
 </article>
}

export function ClosingReplay({plan,cards,pin,life}:{plan:ClosePlan;cards:Piece[];pin:(n:string)=>void;life:number}){
 const [step,show]=useState(1);
 const [blocked,stop]=useState<string[]>([]);
 const pool=cards.filter(c=>!c.bench).map(c=>c.name);
 if(!checkClose(plan,pool))return null;
 const mill=plan.metric==="mill";
 const start=mill?plan.starting:[life,life,life];
 const phases=plan.waves.slice(0,step);
 const sources=[...new Set(phases.flatMap(w=>w.effects.map(e=>e.source)))];
 const totals=phases.reduce((acc,w)=>acc.map((n,i)=>Math.max(0,n-w.effects.reduce((sum,e)=>sum+
   (blocked.includes(e.source)?0:e.amount*(e.scope==="each"?e.available:e.distribution[i])),0))),start);
 return <article className="pilot-notes">
   <small>Four-player example · {mill?"cards in library":"life"}</small>
   <h4>Replay the Professor’s line</h4>
   <p>{plan.setup}</p>
   <div className="pilot-links">{plan.waves.map((w,i)=><button key={i} aria-pressed={i+1===step} onClick={()=>show(i+1)}>{i+1} · {w.label}</button>)}</div>
   <div className="pilot-seats" aria-live="polite">{totals.map((v,i)=><div key={i}><small>Seat {i+1}</small><b>{start[i]} → {v}</b><meter min="0" max={start[i]} value={v}/></div>)}</div>
   <p>{totals.every(n=>!n)?mill?"Each opponent still needs to fail a draw.":"Enough damage if all remaining effects resolve.":"Still in play · "+totals.filter(Boolean).length+" of 3 opponents "+(mill?"have cards left.":"have life left.")}</p>
   <p>Toggle a source to prevent its output. Other effects stay fixed. If a source enables another card, check that dependency separately.</p>
   <div className="pilot-links">{sources.map(n=><button key={n} aria-pressed={!blocked.includes(n)} onClick={()=>stop(blocked.includes(n)?blocked.filter(x=>x!==n):[...blocked,n])}>{n}</button>)}</div>
   <details><summary>Check this step against the cards</summary>{phases.at(-1)!.effects.map((e,i)=><p key={i}><button className="pw-chip" onClick={()=>pin(e.source)}>{e.source} ↗</button> {e.amount} × {e.scope==="each"?e.available+" per seat":e.distribution.join(" / ")}</p>)}</details>
   <p>{plan.window}</p>
 </article>
}
