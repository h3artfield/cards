"use client";

import {usePlayerWorkspace} from "./usePlayerWorkspace";
import { useCallback, useSyncExternalStore } from "react";
import {
  PILE_STORAGE_PREFIX,
  addManyPileCards,
  addPileCard,
  readPile,
  removePileCard,
  togglePileCard,
  writePile,
  type PileCard,
} from "@/lib/store-inventory/pile";

const cache = new Map<string, PileCard[]>();
const listeners = new Set<() => void>();
const EMPTY: PileCard[] = [];

function snapshot(slug: string): PileCard[] {
  const cached = cache.get(slug);
  if (cached) return cached;
  const loaded = readPile(slug);
  cache.set(slug, loaded);
  return loaded;
}

function publish(): void {
  for (const listener of listeners) listener();
}

function commit(slug: string, cards: PileCard[]): void {
  cache.set(slug, cards);
  writePile(slug, cards);
  publish();
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);

  const onStorage = (event: StorageEvent) => {
    if (event.key && !event.key.startsWith(PILE_STORAGE_PREFIX)) return;
    cache.clear();
    onChange();
  };
  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function usePile(slug: string) {
  const {owner,values,put,loading}=usePlayerWorkspace(slug);
  const guest=useSyncExternalStore(subscribe,()=>owner||loading?EMPTY:snapshot(slug),()=>EMPTY);
  const cards=owner?values.pile??EMPTY:guest;
  const update=useCallback((fn:(rows:PileCard[])=>PileCard[])=>{
    if(owner)put("pile",old=>fn(old??EMPTY));
    else if(!loading)commit(slug,fn(snapshot(slug)));
  },[owner,loading,slug,put]);
  const add=useCallback((card:PileCard)=>update(old=>addPileCard(old,card)),[update]);
  const addMany=useCallback((items:PileCard[])=>update(old=>addManyPileCards(old,items)),[update]);
  const remove=useCallback((id:string)=>update(old=>removePileCard(old,id)),[update]);
  const toggle=useCallback((card:PileCard)=>update(old=>togglePileCard(old,card)),[update]);
  const clear=useCallback(()=>update(()=>[]),[update]);
  return {cards,count:cards.length,add,addMany,remove,toggle,clear};
}
