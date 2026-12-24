import {normalizeOracleName} from "../deck-builder/golden-catalog/normalize-name";
import { readBudget, tallyBudget } from "./professor-budget";
import {buildOwnedCardIndex,ownedQuantityFor} from "../collection/owned-index";
import {resolveProfessorBrewCardTcgPriceMap} from "./professor-brew-scryfall-prices-v1";
import type {RetrievalResultV11,SolDirectedConstructedDeckV11 as Deck} from "./professor-sol-directed-types-v1-1";
import type {DeckResolutionCatalog} from "../../../scripts/lib/load-deck-resolution-catalog";

export async function priceBuild(args:{catalog:DeckResolutionCatalog;storeId:string;userId?:string|null;budgetConstraints?:string[]}, retrieval:RetrievalResultV11, commander:Deck["commander"]){
  const policy=readBudget(args.budgetConstraints);
  const capped=Object.keys(policy.limits).length>0;
  const pricedAt=new Date().toISOString();
  const prices=new Map<string,number>();
  const refs=new Map<string,string>();
  const choices=[...new Set(retrieval.requirementPools.flatMap(p=>p.oracleIds))].map(id=>retrieval.candidateDictionary[id]).filter(c=>!!c);
  const entries=[...retrieval.landPool.entries,...choices];
  for(const c of [...entries,commander]){
    refs.set(c.name,c.oracleId);
    const fact=args.catalog.byOracleId.get(c.oracleId) as {priceUsd?:number}|undefined;
    if(fact?.priceUsd && fact.priceUsd>0)prices.set(c.name,fact.priceUsd);
  }
  const attempted=new Map<string,number>();
  const lookup=async(names:string[])=>{
    const missing=[...new Set(names)].filter(n=>!prices.has(n) && (attempted.get(n)??0)<2);
    for(const n of missing)attempted.set(n,(attempted.get(n)??0)+1);
    if(!missing.length)return;
    const data=await resolveProfessorBrewCardTcgPriceMap(missing,AbortSignal.timeout(7000)).catch(()=>({}));
    for(const [name,usd] of Object.entries(data))if(typeof usd==="number"&&usd>0)prices.set(name,usd);
  };
  let owned: ReturnType<typeof buildOwnedCardIndex>|undefined;
  if(policy.missing){
    if(!args.userId)throw Error("Sign in to calculate missing copies.");
    const {dataStore}=await import("../storage/data-store");
    const cards=await dataStore.getCollectionCards(args.storeId,args.userId);
    owned=buildOwnedCardIndex(cards.filter(c=>c.customerId===args.userId&&c.storeId===args.storeId));
  }
  const have=(name:string)=>owned?ownedQuantityFor({name,oracleId:refs.get(name)},owned):0;
  await lookup(capped?[...refs.keys()]:retrieval.landPool.entries.map(c=>c.name));
  for(const c of entries){
    const usd=have(c.name)>0?0:prices.get(c.name);
    if(usd!==undefined)c.priceUsd=usd;
  }
  const assess=async(deck:Deck)=>{
    const rows=[{name:deck.commander.name,count:1,land:false},...deck.nonlands.map(c=>({name:c.name,land:false,count:1})),...deck.lands.map(c=>({name:c.name,land:true,count:c.copies}))];
    // Repair passes can draw from the larger catalog beyond the original menu.
    for(const c of deck.nonlands){
      refs.set(c.name,c.oracleId);
      const fact=args.catalog.byOracleId.get(c.oracleId) as {priceUsd?:number}|undefined;
      if(fact?.priceUsd && fact.priceUsd>0) prices.set(c.name,fact.priceUsd);
    }
    for(const row of deck.lands){
      const card=args.catalog.byNormalizedName.get(normalizeOracleName(row.name))?.[0];
      if(card){
        refs.set(row.name,card.oracleId);
        const usd=(card as {priceUsd?:number}).priceUsd;
        if(usd && usd>0) prices.set(row.name,usd);
      }
    }
    await lookup(rows.filter(c=>have(c.name)<c.count).map(c=>c.name));
    return tallyBudget(policy,rows.map(c=>({...c,owned:have(c.name),usd:prices.get(c.name)})),pricedAt);
  };
  return Object.assign(assess,{hard:Object.values(policy.limits).some(l=>l.max!=null),cents(name:string,copy:number){
    if(have(name)>=copy)return 0;
    const price=prices.get(name);
    return price==null?undefined:Math.round(price*100);
  }});
}
