"use client";
import {useCallback, useEffect} from "react";
import {usePlayerWorkspace} from "./usePlayerWorkspace";
import {readSellDraft} from "@/lib/collection/sell-order-draft";

const empty:string[]=[];
export function useSaleDraft(slug:string, owned?:readonly {id:string}[]){
  const {ready,owner,put,values,settled}=usePlayerWorkspace(slug);
  useEffect(()=>{
    if(!owner || !ready || !owned?.length || values.sale!==undefined)return;
    const keys=new Set(owned.map(c=>c.id));
    const ids=readSellDraft(slug).filter(id=>keys.has(id));
    if(ids.length)put("sale",[...new Set(ids)],true);
  },[slug,owner,owned,ready,values.sale,put]);
  const add=useCallback((ids:string[])=>put("sale",prev=>[...new Set([...(prev??[]),...ids])]),[put]);
  const remove=useCallback((id:string)=>put("sale",prev=>(prev??[]).filter(k=>k!==id)),[put]);
  return {ready,ids:values.sale??empty,add,remove,replace:(ids:string[])=>put("sale",[...new Set(ids)]),settled};
}
