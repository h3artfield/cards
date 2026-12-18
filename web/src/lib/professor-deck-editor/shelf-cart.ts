import {buildOwnedCardIndex,normalizeCardName,rosterOwnership} from "../collection/owned-index";
import type {CollectionCard} from "../types";
import type {CartLine} from "../store-inventory/cart";
import {MAX_CHECKOUT_LINES} from "../store-inventory/validate-cart";
import type {CustomerDeckListEntryV1 as Deck,DeckRosterCardV1 as Row} from "./deck-list-v1";
import {planMissingCart} from "./deck-bridge";
import type {ProfessorBrewInventoryMatchResultV43 as Match} from "../deck-synthesis/professor-brew-inventory-match-v4-3-v1";

// Group repeated rows within a deck BEFORE sharing across decks.
// A player who sleeves decks together needs the sum instead of the maximum.
export function shelfNeeds(rosters:Row[][],cards:CollectionCard[],separate:boolean){
  const aliases=new Map<string,string>();
  for(const row of rosters.flat()){
    const name=normalizeCardName(row.name);
    if(!name||!Number.isSafeInteger(row.copies??1)||(row.copies??1)<1)
      throw Error("A saved list has an invalid card or quantity. Review the list first.");
    if(!row.oracleId)continue;
    if(aliases.has(name)&&aliases.get(name)!==row.oracleId)
      throw Error("Two cards share a name. Check the printings for "+row.name+".");
    aliases.set(name,row.oracleId);
  }
  const combined=new Map<string,Row & {copies:number}>();
  for(const roster of rosters){
    const counts=new Map<string,number>();
    for(const row of roster){
      const name=normalizeCardName(row.name);
      const oracleId=row.oracleId||aliases.get(name)||null;
      const id=oracleId?"o:"+oracleId:"n:"+name;
      if(!combined.has(id))combined.set(id,{...row,oracleId,copies:0});
      counts.set(id,(counts.get(id)??0)+(row.copies??1));
    }
    for(const [id,n] of counts){
      const row=combined.get(id)!;
      row.copies=separate?row.copies+n:Math.max(row.copies,n);
    }
  }
  const result=rosterOwnership([...combined.values()],buildOwnedCardIndex(cards));
  return result?.missing??[];
}

export async function loadShelfCart(slug:string,cart:CartLine[],separate:boolean,signal:AbortSignal){
  const base="/api/store/"+encodeURIComponent(slug);
  async function read(path:string,body?:object){
    const res=await fetch(base+path,{cache:"no-store",credentials:"same-origin",signal,
      ...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
    if(!res.ok)throw Error(res.status===401?"Sign in again to load your decks.":"Couldn’t check every deck, your binder and shop stock. Please retry.");
    return res.json();
  }
  const [shelf,collection]=await Promise.all([read("/decks"),read("/collection")]);
  if(shelf.partialFailure||!Array.isArray(shelf.decks)||!Array.isArray(collection.cards))
    throw Error("Some saved decks or binder cards could not be loaded. Retry for a complete cart.");
  const decks:Deck[]=shelf.decks;
  const lists:Row[][]=[];
  for(let i=0;i<decks.length;i+=4){
    const batch=await Promise.all(decks.slice(i,i+4).map(async d=>{
      if(d.roster?.length)return d.roster;
      const qs=new URLSearchParams({deckId:d.deckId,source:d.origin});
      const loaded=await read("/decks/structure?"+qs);
      if(!Array.isArray(loaded.roster)||!loaded.roster.length)throw Error("Couldn’t verify "+(d.deckName||d.commanderName)+". Retry to include every deck.");
      return loaded.roster as Row[];
    }));
    lists.push(...batch);
  }
  const missing=shelfNeeds(lists,collection.cards,separate);
  const inventory:Match["inventoryByName"]=Object.create(null);
  for(let i=0;i<missing.length;i+=200){
    const rows=missing.slice(i,i+200);
    const match=await read("/professor/brew/inventory-match",{cardNames:rows.map(c=>c.name),
      oracleIds:Object.fromEntries(rows.filter(c=>c.oracleId).map(c=>[c.name,c.oracleId]))});
    if(!match?.inventoryByName)throw Error("Couldn’t verify stock for all cards.");
    Object.assign(inventory,match.inventoryByName);
  }
  const plan=planMissingCart(missing,inventory,cart);
  for(const item of plan.items){
    if(cart.some(l=>l.inventoryItemId===item.inventoryItemId&&l.unitPrice!==item.unitPrice))
      throw Error("A listing already in your cart changed price. Review it before adding more.");
  }
  const ids=new Set(cart.map(l=>l.inventoryItemId));
  const later:CartLine[]=[];
  const items=plan.items.filter(line=>{
    if(ids.has(line.inventoryItemId))return true;
    if(ids.size>=MAX_CHECKOUT_LINES){later.push(line);return false;}
    ids.add(line.inventoryItemId);
    return true;
  });
  const count=items.reduce((n,c)=>n+c.quantity,0);
  const cents=items.reduce((n,c)=>n+c.quantity*Math.round(100*c.unitPrice),0);
  const quote={decks:decks.length,items,count,cents,covered:plan.covered,unavailable:plan.unavailable,
    later,deferred:plan.count-count,missing:missing.reduce((n,c)=>n+c.copies,0)};
  const stamp=JSON.stringify([cart,quote,decks.map(d=>[d.deckId,d.updatedAt]),missing.map(c=>[c.name,c.copies])]);
  return {quote,stamp,inventory};
}
