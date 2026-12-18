"use client";
import { OracleExplain } from "../OracleExplain";
import { useEffect, useState, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { scryfallNamedArtCropUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import { branches, dragonOutcomes, fallbackPlays, hellkite, scourge } from "@/lib/semantic-visualization/relationship-tour";
import { deckLinks, type DeckLink, type DeckMapCard } from "@/lib/semantic-visualization/deck-links";
import {evidencePairs} from "@/lib/semantic-visualization/pair-evidence";
import type { Plan, Evidence } from "@/lib/professor-deck-editor/workshop";
import type { Story } from "@/lib/semantic-visualization/compositions";
import "./relationship-tour.css";

const tabs=["Sequence","Branches","Disrupt","Orbit","Swaps"];
const hits=["Brago · 8 → −2 life","Wayward Swordtooth · 11 to a creature","Azusa · 22 → 10 life","Azusa · 10 → −3 life"];
type Tile = {name:string;x:number;y:number;label:string;small?:boolean;hot?:boolean;gone?:boolean;incoming?:boolean};
const brief=(s:string)=>s.split(" // ")[0];
export function RelationshipTour({slug,cards,links,story,routes,focus,choose,pin,children,pauseId,stage,proposals=[],review,archive,compareCut,flexible}:{
 flexible?:string[];compareCut?:(name:string)=>void; archive?: Evidence["archive"]; proposals?:Plan[];review?:(p:Plan)=>void;
 slug:string;cards:DeckMapCard[];links:DeckLink[];story?:Story;routes:Story[];focus:string;choose:(index:number)=>void;pin:(name:string)=>void;children:ReactNode;pauseId:number;stage:(i:number)=>void;
}) {
 const wrap=useRef<HTMLDivElement>(null);
 const [view,setView]=useState(0), [frame,setFrame]=useState(0), [playing,run]=useState(false);
 const [visible,show]=useState(false),[n,attacks]=useState(4),[missing,remove]=useState("");
 const names=story?.names??[focus];
 const dragon=names.includes(hellkite)&&names.includes(scourge);
 const origin=dragon?hellkite:focus;
 const selected=missing&&names.includes(missing)?missing:dragon?scourge:focus;
 const all=useMemo(()=>new Set(cards.map(c=>c.name)),[cards]);
 const evidence=useMemo(()=>evidencePairs(cards,archive),[cards,archive]);
 const fans=useMemo(()=>{
   if(dragon)return dragonOutcomes(n,9).filter(c=>all.has(c.name));
   const scored=branches(cards,links,origin).map(branch=>{
     const support=evidence.find(p=>branch.incoming?p.from===branch.name&&p.to===origin:p.to===branch.name&&p.from===origin);
     return {...branch,score:support?.score??0,reason:branch.reason+(support?.observed?" This pair also recurred above expectation in a separate public deck sample.":"")};
   });
   return scored.sort((a,b)=>b.score-a.score);
 },[all,cards,links,dragon,n,origin,evidence]);
 const alternatives=fallbackPlays(routes,selected);
 const affected=routes.filter(s=>s.names.includes(selected)&&s.source==="Win line");
 const entries=dragon?n:names.length;
 const options=useMemo(()=>{
   const universe=[...cards,...proposals.map(p=>p.add)];
   const graph=deckLinks(universe);
   const ranks=new Map(evidencePairs(universe,archive).map(p=>[p.from+"\n"+p.to,p.score]));
   return proposals.map(p=>{
     const contacts=graph.filter(l=>(l.from===p.add.name&&all.has(l.to)&&l.to!==p.out?.name)||(l.to===p.add.name&&all.has(l.from)&&l.from!==p.out?.name));
     const weight=(l:DeckLink)=>ranks.get(l.from+"\n"+l.to)??0;
     contacts.sort((a,b)=>weight(b)-weight(a)||b.strength-a.strength);
     const witness=contacts.find(l=>l.from===focus||l.to===focus)??contacts[0];
     const partner=witness?.from===p.add.name?witness.to:witness?.from;
     const lost=links.filter(l=>l.from===p.out?.name||l.to===p.out?.name);
     return {p,contacts,witness,partner,lost};
   }).sort((a,b)=>Number(b.partner===focus)-Number(a.partner===focus)||Number(!!b.partner)-Number(!!a.partner));
 },[cards,all,focus,proposals,links,archive]);
 const count=view===4?Math.max(1,options.length):view===0?entries:view===1?Math.max(1,fans.length):view===2?Math.max(1,dragon&&selected===scourge?fans.length-1:alternatives.length):1;
 const f=frame%count;
 const prior=useRef(pauseId);
 useEffect(()=>{
    if(prior.current===pauseId)return;
    prior.current=pauseId;
    const id=requestAnimationFrame(()=>{run(false);setView(0);setFrame(dragon?0:Math.max(0,story?.names.indexOf(focus)??0))});
    return ()=>cancelAnimationFrame(id);
 },[pauseId,focus,story,dragon]);
 const paused=!playing||!visible;
 useEffect(()=>{
   const media=matchMedia("(prefers-reduced-motion: reduce)");
   const update=()=>run(!media.matches);
   const io=new IntersectionObserver(([entry])=>show(entry.isIntersecting),{threshold:0.2});
   io.observe(wrap.current!);
   const id=requestAnimationFrame(update);
   media.addEventListener("change",update);
   return ()=>{cancelAnimationFrame(id);io.disconnect();media.removeEventListener("change",update)};
 },[]);
 useEffect(()=>{
   if(paused||view===4)return;
   const id=setTimeout(()=>{
     if(document.hidden)return;
     if(f+1<Math.min(count,view===0?6:view===1?5:2))setFrame(f+1);
     else{setFrame(0);setView((view+1)%4)}
   },view===3?7900:dragon&&view===0?2500:view===0?5100:3900);
   const hide=()=>{if(document.hidden)run(false)};
   document.addEventListener("visibilitychange",hide);
   return ()=>{clearTimeout(id);document.removeEventListener("visibilitychange",hide)};
 },[paused,view,f,count,dragon]);
 function switchTo(i:number){run(false);setFrame(0);setView(i)}
 function seek(i:number){run(false);setFrame((i+count)%count)}
 const part=f;
 const mode=view;
 const cursor=useRef(stage);
 useEffect(()=>{cursor.current=stage},[stage]);
 useEffect(()=>{
   if(view===0&&story)cursor.current(dragon?Number(f>0):f);
   if(view===3&&dragon)cursor.current(0);
 },[view,story,dragon,f]);
 const cardsOnStage:Tile[]=[];
 let headline="",body="",tag="",pivot:Story|undefined;
 const separate=story?.title.startsWith("Two uses for ");
 const source=separate?1:Math.max(0,Math.min(part-1,names.length-2));
 const dest=separate?(part===0?0:2):Math.min(source+1,names.length-1);
 const shownHit=Math.min(f,n-1);
 const amount=10+shownHit;
 const total=(shownHit+1)*(10+amount)/2;
 if(mode===0 && dragon){
   cardsOnStage.push({name:hellkite,x:18,y:50,label:"Attack trigger"},{name:scourge,x:82,y:50,label:"Entry trigger",hot:true});
   headline=n===4?hits[shownHit]:amount+" damage to a legal target";
   tag=n===4?"Forge replay · hit "+(shownHit+1)+" / 4":"What if · hit "+(shownHit+1)+" / "+n;
   body="Start with nine Dragons. Dragon "+amount+" enters as a 6/6. Scourge counts "+amount+" Dragons on resolution, so the token deals "+amount+" damage. "+(shownHit===3&&n===4?"35 hit players and 11 hit a creature.":total+" damage so far, before blockers.");
 }else if(mode===0){
   if(names.length>1){
     cardsOnStage.push({name:names[source],x:19,y:50,label:separate?"Shared piece":"Step "+(source+1),hot:part===source},
       {name:names[dest],x:81,y:50,label:separate?"Option":"Step "+(dest+1),hot:part===dest});
   }else cardsOnStage.push({name:origin,x:50,y:50,label:"Focus",hot:true});
   tag=story?story.source+" · "+(part+1)+" / "+names.length:"Selected permanent";
   headline=names[part]??focus;
   body=story?.steps[part]??cards.find(c=>c.name===origin)?.oracleText??"Select a card to explore its links.";
 }else if(mode===1){
   const fan=fans[f];
   const batch=fans.slice(Math.floor(f/4)*4,Math.floor(f/4)*4+4);
   cardsOnStage.push({name:origin,x:19,y:50,label:dragon?n+" new Dragons":"Focus"});
   batch.forEach((b,i)=>cardsOnStage.push({name:b.name,x:batch.length>2?58+28*(i%2):78,y:batch.length===1?50:25+50*Math.floor(i/(batch.length>2?2:1)),label:b.effect,hot:b===fan,small:true,incoming:"incoming" in b&&!!b.incoming}));
   tag=dragon?"Same tokens · separate payoffs":"Related cards · "+fans.length+" candidates";
   headline=fan?fan.name+" · "+fan.effect:"No matching ability in this view";
   body=fan?fan.reason:"Broaden the filters or try another card.";
 }else if(mode===2){
   cardsOnStage.push({name:selected,x:18,y:50,label:"Unavailable",gone:true});
   const replacements=dragonOutcomes(n,8).filter(c=>c.name!==scourge&&all.has(c.name));
   if(dragon&&selected===scourge&&replacements.length){
      const other=replacements[f%replacements.length];
      cardsOnStage.push({name:hellkite,x:50,y:50,label:"Still triggers"},{name:other.name,x:82,y:50,label:other.effect,hot:true});
      tag="Remove before combat · "+scourge;
      headline=other.name+" · "+other.effect;
      body="Scourge leaves, so nine Dragons become eight. Utvara still makes "+n+" token"+(n===1?"":"s")+". "+other.reason;
   }else{
      pivot=alternatives[f%Math.max(1,alternatives.length)];
      tag="Unavailable · "+selected;
      headline=dragon?"No attack tokens from Utvara":affected.length?affected.length+" mapped finish"+(affected.length===1?"":"es")+" interrupted":"This sequence loses a piece";
      body=dragon?"Remove Utvara before attacks and the token wave never starts. Once its triggers are stacked, removing it won’t cancel them.":story?.caveat??"Look for a different way to generate this event.";
      if(pivot){
        const next=pivot.names.slice(0,2);
        next.forEach((name,i)=>cardsOnStage.push({name,x:next.length===1?75:52+30*i,y:50,label:i===0?"Alternative":"Next piece",hot:i===1}));
      }else if(names.length>1){
        cardsOnStage.push({name:names.find(c=>c!==selected)!,x:78,y:50,label:"Remaining piece"});
      }
   }
 }
 if(mode===4){
   const item=options[f];
   tag="Proposed swap · preview only";
   if(item){
     const {p,partner,witness,contacts,lost}=item;
     if(p.out)cardsOnStage.push({name:p.out.name,x:18,y:50,label:"Take out",gone:true});
     const incoming=witness?.to===p.add.name;
     cardsOnStage.push({name:p.add.name,x:partner?50:75,y:50,label:"Bring in",hot:true});
     if(partner)cardsOnStage.push({name:partner,x:82,y:50,label:incoming?"Enables it":"Benefits",incoming});
     headline=(p.out?brief(p.out.name)+" → ":"Add ")+brief(p.add.name);
     body=witness?witness.from+" → "+witness.to+". "+witness.reason+".":p.reason;
     if(witness)body+=" "+contacts.length+" possible links on the new card. "+lost.length+" on the cut.";
   }else{
     headline="No supported change in this view";
     body="The automatic pass found no supported change under the current constraints. Check a specific cut to explore its trade-offs.";
   }
 }
 const edge=links.find(l=>l.from===names[source]&&l.to===names[dest]);
 const active=cardsOnStage.find(t=>t.hot);
 const detail=active?.name??origin;
 return <div className="rt" ref={wrap} data-paused={paused} data-view={mode}>
   <nav aria-label="Relationship views">
    {tabs.map((t,i)=><button type="button" key={t} aria-pressed={mode===i} onClick={()=>switchTo(i)}>{t}{i===4?" · "+options.length:""}</button>)}
    {mode!==4&&<button type="button" className="rt-auto" onClick={()=>run(!playing)}>{playing?"Ⅱ Pause tour":"▶ Play tour"}</button>}
   </nav>
   {mode===3?<div onPointerDown={()=>run(false)}>{children}<div className="rt-note rt-orbit-note"><small>Selected · {focus}</small><p>{fans.length ? "Follow the arrows. "+fans[0].reason : "Select a point to inspect its incoming and outgoing effects."}</p></div></div>:<>
    <div className="rt-world" data-dragons={dragon&&mode===0}>
     <div className="rt-floor"/>
     <div className="rt-axis"/>
     <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
       {cardsOnStage.slice(1).map((tile,j)=>{
         const base=cardsOnStage[mode===1?0:j];
         const [a,b]=tile.incoming?[tile,base]:[base,tile];
         const off=a.gone||b.gone;
         const path="M"+a.x+" "+a.y+" C"+(a.x*.58+b.x*.42)+" "+a.y+" "+(a.x*.42+b.x*.58)+" "+b.y+" "+b.x+" "+b.y;
         return <g key={tile.name} className={off?"rt-cut":mode===1&&!tile.hot?"rt-faint":"rt-live"}>
           <path d={path}/>{!off&&<path d={path} className="rt-flow" pathLength={100}/>}
         </g>
       })}
     </svg>
     {cardsOnStage.map(tile=><button type="button" key={tile.name} className="rt-piece" data-small={tile.small} data-hot={tile.hot} data-gone={tile.gone}
       style={{"--x":tile.x+"%","--y":tile.y+"%","--spin":(50-tile.x)*.47+"deg"} as CSSProperties}
       onClick={()=>{
         if(mode===4&&options[f]?.p.add.name===tile.name){review?.(options[f].p);return}
         const branch=fans.findIndex(b=>b.name===tile.name);
         if(mode===1&&branch>=0&&!tile.hot)return seek(branch);
         run(false);pin(tile.name)
       }}>
       <span className="rt-visual"><i aria-hidden="true">✧</i>
       <img key={tile.name} loading="lazy" alt="" src={scryfallNamedArtCropUrl(tile.name)} onError={e=>{e.currentTarget.hidden=true}}/>
       <strong>{brief(tile.name)}</strong></span>
       <span className="rt-label">{tile.label}</span>
     </button>)}
     {mode===0&&names.length>1&&<div className="rt-center" key={part}>
       {dragon?<><small>6/6 token</small><b>{amount}</b><span>Dragons in play</span></>:<><small>{separate?"Alternative":story?.source==="Interaction"?"Interaction":"Sequence"}</small><b>→</b></>}
     </div>}
     {mode===0&&dragon&&<>
       <div className="rt-flight" key={f+"-token"} aria-hidden="true"><span>6/6</span></div>
       <div className="rt-history">{Array.from({length:n},(_,i)=><button type="button" aria-label={"Resolve Dragon "+(10+i)} key={i} data-active={i===f} data-done={i<f} onClick={()=>seek(i)}>{10+i}<span>{n===4?["Brago","Creature","Azusa","Azusa"][i]:"Hit "+(i+1)}</span></button>)}</div>
     </>}
     {(mode===2||mode===4&&options[f]?.p.out)&&<div className="rt-x">×</div>}
    </div>
    <div className="rt-note">
      <div className="rt-row"><small>{tag}</small>
      {count>1&&<div><button type="button" aria-label="Previous event" onClick={()=>seek(f-1)}>‹</button> {f+1} / {count} <button type="button" aria-label="Next event" onClick={()=>seek(f+1)}>›</button></div>}</div>
      <h4>{headline}</h4>{mode===0&&!dragon&&!story?.steps[part]&&body===cards.find(c=>c.name===origin)?.oracleText?<OracleExplain slug={slug} name={origin} text={body}/>:<p>{body}</p>}
      {mode===0&&!dragon&&edge&&!story?.steps[part]?.includes(edge.reason)&&<p className="rt-reason">{edge.reason}</p>}
      {mode===1&&dragon&&all.has("Miirym, Sentinel Wyrm")&&all.has("Lathliss, Dragon Queen")&&<p className="rt-reason">Miirym and Lathliss require nontoken Dragons. Utvara’s tokens skip both triggers.</p>}
      {mode===1&&active&&<button type="button" onClick={()=>{run(false);pin(detail)}}>Explore {brief(detail)} ↗</button>}
      {mode===2&&pivot&&<button type="button" onClick={()=>choose(routes.indexOf(pivot!))}>Try {pivot.title} →</button>}
      {mode===2&&names.length>1&&<label>Take out <select aria-label="Unavailable piece" value={selected} onChange={e=>{remove(e.target.value);seek(0)}}>{names.map(s=><option key={s}>{s}</option>)}</select></label>}
      {mode===4&&!!flexible?.length&&<label>Compare a specific cut <select value="" onChange={e=>{if(e.target.value)compareCut?.(e.target.value)}}><option value="">Choose a card…</option>{flexible.map(name=><option key={name}>{name}</option>)}</select></label>}
      {mode===4&&options[f]&&<><details><summary>Trade-offs and card text</summary><p>{options[f].p.reason}</p><OracleExplain slug={slug} name={options[f].p.add.name} oracleId={options[f].p.add.oracleId} text={options[f].p.add.oracleText} /></details><button type="button" onClick={()=>review?.(options[f].p)}>Review in Tune →</button></>}
      {mode!==4&&dragon&&!(mode===2&&selected===hellkite)&&<label>Attacking Dragons <input aria-label="Attacking Dragons" type="range" min={1} max={6} value={n} onChange={e=>{attacks(+e.target.value);seek(0)}}/> {n}</label>}
    </div>
   </>}
 </div>
}