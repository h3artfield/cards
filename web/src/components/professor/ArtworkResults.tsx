"use client";
import { useEffect, useState } from "react";
import type { ResultMemory } from "@/lib/professor-deck-editor/result-memory";
import type { ArtHit, ArtResults } from "@/lib/professor-deck-editor/artwork";
import type { Tool } from "@/lib/professor-deck-editor/assistant-tools";
import "./artwork-results.css";

type Tab = "shop" | "binder" | "deck" | "catalog";
const labels = {shop:"Shop",binder:"My binder",deck:"This deck",catalog:"Browse art"};
function ArtTile({card:c,position}:{card:ArtHit;position:number}) {
  const [back,flip]=useState(false);
  const [broken,fail]=useState(false);
  const display=c.printedTitle||c.name;
  const finish=c.finish&& !c.condition?.toLowerCase().includes(c.finish.toLowerCase())?c.finish:undefined;
  const face=back?"back":"front";
  const url="https://scryfall.com/card/"+encodeURIComponent(c.set)+"/"+encodeURIComponent(c.number);
  const edition=c.set.toUpperCase()+" #"+c.number;
  return <article>
    <a href={url} target="_blank" rel="noreferrer" title={"Open "+display+" · "+edition+" on Scryfall"}>
      <div className="pa-image"><b className="pa-position">{position}</b>
        {broken?<span>View on Scryfall ↗</span>:
          /* eslint-disable-next-line @next/next/no-img-element */
          <img loading="lazy" referrerPolicy="no-referrer" onError={()=>fail(true)}
            src={"https://cards.scryfall.io/normal/"+face+"/"+c.id[0]+"/"+c.id[1]+"/"+c.id+".jpg"}
            alt={display+" · "+edition+" · "+face}/>}
      </div>
      <strong>{display}</strong>
    </a>
    {display!==c.name&&<div className="pa-meta">Also known as {c.name}</div>}
    <div className="pa-meta">{[edition,finish,c.condition].filter(Boolean).join(" · ")}</div>
    {c.artist&&<div className="pa-meta">{c.artist}</div>}
    {c.price==null&&(c.market||c.foilMarket)&&<div className="pa-meta">{c.market?"$"+c.market:"$"+c.foilMarket+" foil"} · Market</div>}
    {c.oracle&&<details className="pa-oracle"><summary>Card text</summary>{c.kind} {c.cost}<p>{c.oracle}</p></details>}
    {c.price!=null&&<div className="pa-price">${c.price.toFixed(2)} · {c.available} available</div>}
    {c.owned!=null&&<div className="pa-price">{c.owned} owned</div>}
    {c.deck&&<div>{c.deck==="selected"?"Selected printing":"Available artwork · not confirmed on your copy"}</div>}
    {c.back&&<button type="button" onClick={()=>{flip(!back);fail(false)}}>View {back?"front":"back"}</button>}
  </article>;
}

export function ArtworkResults({slug,tool,deckId,binder=false,onResults}:{
  slug:string; tool:Tool; deckId?:string; binder?:boolean; onResults?:(m?:ResultMemory)=>void;
}) {
  const [result,show]=useState<ArtResults & {snapshot?:boolean}>();
  const [problem,error]=useState("");
  const [attempt,retry]=useState(0);
  const [tab,select]=useState<Tab>("shop");
  const [limit,more]=useState(8);
  const {name:tag,from,maxSubtotal,catalogSearch:search}=tool;
  useEffect(()=>{
    const controller=new AbortController();
    void (async()=>{
      const res=await fetch("/api/store/"+encodeURIComponent(slug)+"/professor/artwork",{
        method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,
        body:JSON.stringify({tag,deckId:search?.scope==="catalog"?undefined:deckId,maxPrice:maxSubtotal,search}),
      });
      const data=await res.json();
      if(!res.ok||!Array.isArray(data.catalog))throw Error(data.error||"Artwork search unavailable.");
      if(controller.signal.aborted)return;
      const focus=from==="binder"||from==="catalog"||from==="shop"||(from==="deck"&&data.deck) ? from as Tab :
        binder?"binder":data.shop?.length?"shop":data.binder?.length?"binder":data.deck?.length?"deck":"catalog";
      select(focus);show(data);
    })().catch(e=>{if(!controller.signal.aborted)error(e instanceof Error?e.message:"Artwork search unavailable.")});
    return ()=>controller.abort();
  },[slug,tag,from,binder,deckId,maxSubtotal,attempt,search]);
  useEffect(()=>{
    const rows=result?.[tab];
    onResults?.(rows?.length&&!search?.marketOnly?{source:tab,tag:result?.tag,searchQuery:search?.query,rows,shown:Math.min(limit,rows.length),snapshot:result?.snapshot}:undefined);
  },[result,tab,limit,onResults,search]);
  const url=result?.url??"https://scryfall.com/search?q="+encodeURIComponent(search?.query??("art:"+tag+" game:paper"));
  if(!result)return <div className="pa-gallery" role="status">{problem?
    <>{problem} <button type="button" onClick={()=>{error("");retry(n=>n+1)}}>Retry</button> <a href={url} target="_blank" rel="noreferrer">Browse Scryfall ↗</a></>:
    search?"Checking Scryfall…":"Looking for “"+tag+"” in the artwork and matching printings…"}</div>;
  const hits=result[tab];
  const unknown=tab==="shop"||tab==="binder"?result.unresolved[tab]:0;
  const tabs:Tab[]=search?.scope==="catalog"?["catalog"]:["shop","binder",...(result.deck?["deck" as const]:[]),"catalog"];
  return <section className="pa-gallery" aria-label={search?"Scryfall matches":"Artwork matches"}>
    <div className="pa-heading"><strong style={{overflowWrap:"anywhere",textTransform:"none"}}>{search?(search.marketOnly?"Catalog":"Paper")+" · "+search.query:"Art · "+tag?.replaceAll("-"," ")}</strong>
      <a href={url} target="_blank" rel="noreferrer">Scryfall · {result.total}{search?" "+(search.unique==="art"?"illustration":search.unique==="prints"?"printing":"card")+(result.total===1?"":"s"):result.partial?"+ printings":result.total===1?" printing":" printings"} ↗</a></div>
    {tabs.length>1&&<div className="pa-tabs">{tabs.filter(k=>!(result.snapshot&&k==="binder"&&result.binder===null)).map(k=><button type="button" key={k} aria-pressed={k===tab}
      onClick={()=>{select(k);more(8)}}>{search&&k==="catalog"?"Catalog":labels[k]}{k!=="catalog"&&result[k]?" · "+result[k]!.length:""}</button>)}</div>}
    <div className="pa-caption" role="status">
      {tab==="shop"&&result.snapshot&&"Store snapshot · prices and availability may have changed. "}
      {tab==="shop"&&maxSubtotal!=null&&"Up to $"+maxSubtotal.toFixed(2)+" per copy. "}
      {result.partial&&(tab==="catalog"?"Showing a selection. Open Scryfall for the full list. ":"Partial results. More printings may match. ")}
      {hits==null?"I couldn’t check this source. ":!hits.length?"No exact matches found here. ":""}
      {unknown>0&&unknown+" entries lacked printing details. "}
      {tab==="catalog"?"Examples from the catalog, regardless of stock. ":""}
      {(!search||/\b(?:art|atag|arttag):/i.test(search.query))&&"Community tags can include background details."}
    </div>
    {!!hits?.length&&!search?.marketOnly&&<div className="pa-hint">Ask about a number or build around {hits.length===1?"this card":"these results"}.</div>}
    {hits&&hits.length>0&&<div className="pa-grid">{hits.slice(0,limit).map((c,i)=>
      <ArtTile card={c} position={i+1} key={tab+":"+c.id+":"+i}/>)}</div>}
    {hits&&hits.length>limit&&<button type="button" onClick={()=>more(n=>n+8)}>Show more · {hits.length-limit} left</button>}
  </section>;
}
