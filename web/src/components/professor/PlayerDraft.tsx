"use client";
import {usePlayerWorkspace} from "@/hooks/usePlayerWorkspace";
import type {PlayerFields} from "@/lib/player-workspace";

// A saved draft is never a request to start (or pay for) a build.
export function PlayerDraft<K extends "start"|"setup"|"around">({slug,kind,draft,resume,disabled}:{
  slug:string; kind:K; draft:NonNullable<PlayerFields[K]>;
  resume:(saved:NonNullable<PlayerFields[K]>)=>void;disabled:boolean;
}){
  const {values,put,owner,saving,ready}=usePlayerWorkspace(slug);
  const saved=values[kind];
  if(!owner||!ready)return null;
  const same=saved && JSON.stringify(saved)===JSON.stringify(draft);
  const label=saved?.commander?.name??(kind==="around"?"favorites":"draft");
  if(!saved && "seeds" in draft && !draft.seeds.length)return null;
  return <div className="flex items-center justify-center flex-wrap gap-3 my-3 text-sm">
    <button type="button" className="professor-mtg-link" disabled={disabled||saving||!!same}
      onClick={()=>put(kind,draft)}>{same?(saving?"Saving…":"Draft saved"):saved?"Replace saved draft":"Save draft"}</button>
    {saved&&!same&&<button type="button" disabled={disabled||saving} className="professor-mtg-link"
      onClick={()=>resume(saved)}>Resume {label}</button>}
    {saved&&<button type="button" disabled={disabled||saving} className="professor-mtg-muted underline"
      onClick={()=>put(kind,null)}>Clear saved draft</button>}
  </div>;
}
