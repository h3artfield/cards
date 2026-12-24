"use client";

import {usePlayerWorkspace} from "./usePlayerWorkspace";
import { useCallback, useSyncExternalStore } from "react";
import {
  CART_STORAGE_PREFIX,
  addCartLine,
  cartItemCount,
  cartSubtotal,
  pruneCartLines,
  readCart,
  removeCartLine,
  setCartLineQuantity,
  writeCart,
  type CartLine,
} from "@/lib/store-inventory/cart";

// Guest carts remain on the device. A store-wide key cannot establish ownership.
const cache = new Map<string, CartLine[]>();
const listeners = new Set<() => void>();
const EMPTY: CartLine[] = [];

function snapshot(slug: string): CartLine[] {
  const cached = cache.get(slug);
  if (cached) return cached;
  const loaded = readCart(slug);
  cache.set(slug, loaded);
  return loaded;
}

function publish(): void {
  for (const listener of listeners) listener();
}

function commit(slug: string, lines: CartLine[]): void {
  cache.set(slug, lines);
  writeCart(slug, lines);
  publish();
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);

  const onStorage = (event: StorageEvent) => {
    if (event.key && !event.key.startsWith(CART_STORAGE_PREFIX)) return;
    cache.clear();
    onChange();
  };
  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** Only offer an explicit transfer. Older carts were shared across this browser. */
export function useDeviceCart(slug:string){
  const {owner,ready,put,saving,settled}=usePlayerWorkspace(slug);
  const device=useSyncExternalStore(subscribe,()=>owner&&ready?snapshot(slug):EMPTY,()=>EMPTY);
  async function transfer(){
    if(!owner || !ready || saving || !device.length)return;
    put("cart",old=>device.reduce<CartLine[]>((rows,item)=>{
      const existing=rows.find(row=>row.inventoryItemId===item.inventoryItemId);
      if(!existing)return addCartLine(rows,item);
      return existing.quantity>=item.quantity ? rows : setCartLineQuantity(rows,existing.inventoryItemId,item.quantity);
    },old??[]));
    if(await settled() && JSON.stringify(readCart(slug))===JSON.stringify(device))commit(slug,[]);
  }
  return {available:device.length>0,saving,transfer};
}

export function useCart(slug: string) {
  const {owner,values,current,put,loading,ready,settled}=usePlayerWorkspace(slug);
  const guest=useSyncExternalStore(subscribe,()=>owner||loading?EMPTY:snapshot(slug),()=>EMPTY);
  const lines=owner?values.cart??EMPTY:guest;
  const update=useCallback((fn:(lines:CartLine[])=>CartLine[])=>{
    if(owner)put("cart",old=>fn(old??EMPTY));
    else if(!loading)commit(slug,fn(snapshot(slug)));
  },[slug,owner,loading,put]);
  const add=useCallback((line:Omit<CartLine,"quantity">&{quantity?:number})=>update(old=>addCartLine(old,line)),[update]);
  const setQuantity=useCallback((id:string,quantity:number)=>update(old=>setCartLineQuantity(old,id,quantity)),[update]);
  const remove=useCallback((id:string)=>update(old=>removeCartLine(old,id)),[update]);
  const prune=useCallback((ids:string[])=>update(old=>pruneCartLines(old,ids)),[update]);
  const clear=useCallback(()=>update(()=>[]),[update]);
  return {lines,ready,settled,getLines:()=>owner?current().values.cart??EMPTY:loading?EMPTY:snapshot(slug),
    count:cartItemCount(lines),subtotal:cartSubtotal(lines),add,
    addMany:async (items:CartLine[])=>{
      if(loading)return false;
      update(old=>items.reduce<CartLine[]>((rows,item)=>addCartLine(rows,item),old));
      return !owner || await settled();
    },
    setQuantity,remove,prune,clear};
}
