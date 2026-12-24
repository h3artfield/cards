"use client";
import {usePrintingArtists} from "./usePrintingArtists";
import {useEffect,useMemo,useState} from "react";
import {printQuery,type PrintIndex,type Brief,type VisualReport} from "@/lib/professor-deck-editor/fit-brief";
import {selectedSets,withVision} from "@/lib/professor-deck-editor/deck-fit";
import type {EditableDeckV1} from "@/lib/professor-deck-editor/types-v1";
import type {Piece} from "@/lib/professor-deck-editor/workshop";

export function useFitPrints(slug:string,deck:EditableDeckV1,cards:Piece[],brief:Brief|null,images?:Record<string,string>,pool:Piece[]=[]){
  const [response,store]=useState<{key:string;index:PrintIndex}>();
  const [retry,attempt]=useState(0);
  const credits=usePrintingArtists(deck,images);
  const [scan,record]=useState<{key:string;result?:VisualReport}>();
  const visualKey=useMemo(()=>{
    if(!brief||!cards.length||brief.mode==="performance")return "";
    const picks=selectedSets(deck).chosen;
    const inDeck=[...new Map(cards.map(c=>{
      const pick=picks?.get(c.name);
      const id=pick?.scryfallId??images?.[c.name]?.match(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i)?.[0];
      return [c.name,{name:c.name,unresolved:!!c.unknown,id,oracleId:c.oracleId||undefined,set:pick?.setCode,number:pick?.collectorNumber,leader:!!c.isCommander}];
    })).values()];
    const candidates=brief.art||brief.sets||["style","palette","artist"].includes(brief.mode)?
      pool.filter(c=>!c.unknown&&!!c.oracleId&&!c.bench).map(c=>({name:c.name,oracleId:c.oracleId,candidate:true})):[];
    const sources=[...inDeck,...candidates].slice(0,1200);
    return sources.length?JSON.stringify({action:"vision",brief,cards:sources}):"";
  },[brief,cards,deck,images,pool]);
  useEffect(()=>{
    if(!visualKey)return;
    const a=new AbortController();
    const timer=setTimeout(async()=>{
      try{
        const res=await fetch("/api/store/"+encodeURIComponent(slug)+"/professor/fit-check",{
          method:"POST",headers:{"Content-Type":"application/json"},body:visualKey,signal:a.signal});
        const result=await res.json();
        if(!a.signal.aborted)record({key:visualKey,result:res.ok&&result.model&&Array.isArray(result.read)?result:undefined});
      }catch{if(!a.signal.aborted)record({key:visualKey})}
    },140);
    return ()=>{clearTimeout(timer);a.abort()};
  },[visualKey,slug,retry]);
  const visual=scan?.key===visualKey?scan.result:undefined;
  const checking=!!visualKey&&scan?.key!==visualKey;
  const key=brief&&(brief.art||brief.sets||brief.mode==="artist")&&cards.length?JSON.stringify([
    printQuery(brief),[...new Set([...cards,...pool].map(c=>c.name))].slice(0,1200).sort(),retry
  ]):"";
  useEffect(()=>{
    if(!key)return;
    const abort=new AbortController();
    const [query,names]=JSON.parse(key);
    const [art,sets,artist]=JSON.parse(query);
    const timer=setTimeout(async()=>{
      try{
        const res=await fetch("/api/store/"+encodeURIComponent(slug)+"/professor/fit-check",{
          method:"POST",headers:{"Content-Type":"application/json"},signal:abort.signal,
          body:JSON.stringify({names,brief:{mode:artist?"artist":art?"art":"edition",terms:artist||"",art,sets}})});
        const index=await res.json();
        if(!res.ok||!Array.isArray(index.hits))throw Error();
        if(!abort.signal.aborted)store({key,index});
      }catch{if(!abort.signal.aborted)store({key,index:{hits:[],partial:true}})}
    },180);
    return ()=>{clearTimeout(timer);abort.abort()};
  },[key,slug]);
  const index=response?.key===key?response.index:undefined;
  const prints=useMemo(()=>{
    const result=selectedSets(deck,withVision(index,visual,brief));
    const shown=new Map<string,string>();
    for(const card of cards){
      const id=result.chosen?.get(card.name)?.scryfallId??images?.[card.name]?.match(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i)?.[0];
      if(id)shown.set(card.name,id);
    }
    for(const row of visual?.read??[])if(!shown.has(row.name))shown.set(row.name,row.id);
    return Object.assign(result,{shown,artists:credits.artists,visual});
  },[deck,index,images,cards,credits.artists,visual,brief]);
  return {prints,credits,checking,visualMissing:!!visualKey&&!checking&&!visual,pending:!!key&&!index||checking,noArtHits:!!index?.noArtHits&&!visual?.hits.length,partial:!!index?.partial,retry:()=>attempt(n=>n+1)};
}
