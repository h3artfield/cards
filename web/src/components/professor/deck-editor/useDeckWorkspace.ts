"use client";
import { useEffect } from "react";
import { usePlayerWorkspace } from "@/hooks/usePlayerWorkspace";
import { readRules } from "@/lib/professor-deck-editor/coach-goals";
import { readBrief } from "@/lib/professor-deck-editor/deck-fit";
import type { DeckEditorDeck } from "./types";
import type { DeckEditorState } from "./useDeckEditor";

function legacy(key:string) {
  try { return JSON.parse(localStorage.getItem(key)??"null"); } catch { return null; }
}

// Only migrate data tied to this authenticated deck. A cleared value (including null)
// has a version, so opening another computer cannot resurrect a forgotten plan.
export function useDeckWorkspace(slug:string,deck:DeckEditorDeck,memoryScope:string|null|undefined,apply:DeckEditorState["applyOps"]) {
  const workspace=usePlayerWorkspace(slug,deck.deckId,deck.customerId??"");
  const {ready,owner,put}=workspace;
  const {deckId,fitBrief}=deck;
  useEffect(()=>{
    if(!ready||!owner)return;
    const scope=JSON.stringify([slug,owner,deckId]);
    const rules=readRules(legacy("professor:mission:v2:"+scope));
    if(rules)put("plan",rules,true);
    const profile=legacy("professor:playstyle:1:"+scope);
    if(profile && Array.isArray(profile.locked) && typeof profile.budget==="string")put("style",profile,true);
    const notes=legacy("professor:notes:v1:"+slug+":"+deckId);
    if(Array.isArray(notes)&&notes.length)put("games",notes.slice(0,150),true);
    const watch=legacy("professor:watch:v2:"+scope);
    if(watch && Array.isArray(watch.notices)&&watch.prices&&typeof watch.at==="string")put("watch",watch,true);
  },[ready,owner,put,slug,deckId]);

  useEffect(()=>{
    if(!ready||!owner||!memoryScope||!globalThis.crypto?.subtle)return;
    let active=true;
    const input=JSON.stringify([slug,memoryScope,deckId]);
    void crypto.subtle.digest("SHA-256",new TextEncoder().encode(input)).then(digest=>{
      if(!active)return;
      const hash=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
      const pins=legacy("professor:pins:2:"+hash);
      if(Array.isArray(pins?.ids)&&pins.until>Date.now())put("pins",pins,true);
      const brief=readBrief("professor:deck-fit:1:"+hash);
      if(brief && fitBrief===undefined)apply([{op:"setFitBrief",brief}]);
    }).catch(()=>{ /* The account copy still works without local storage. */ });
    return ()=>{active=false};
  },[ready,owner,memoryScope,deckId,slug,put,apply,fitBrief]);
  return workspace;
}
