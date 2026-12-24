import { scryfallFetch } from "../processing/scryfall-client";
import type { ProfessorDeckShelfCopyV43 as ShelfCopy } from "../deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import type { CollectionCard } from "../types";
import { collectionCardQuantity, playableCopy, normalizeCardName } from "../collection/owned-index";

export type ArtPrint = {
  id:string; name:string; set:string; setName:string; number:string; illustration:string;
  back?:boolean; language?:string; kind:string; printedTitle?:string;
  artist?:string; oracle?:string; cost?:string; market?:string; foilMarket?:string;
};
export type ArtIndex = { prints:ArtPrint[]; partial:boolean };
type ArtCard = {name:string; printing?:{scryfallId:string}|null};
export type ArtHit = ArtPrint & {
  owned?: number; price?:number; available?:number; finish?:string; condition?:string;
  inventoryItemId?:string; onlineQty?:number; deck?: "selected"|"alternative";
};
export type ArtResults = {
  tag:string; partial:boolean; url:string; total:number;
  binder:ArtHit[]|null; shop:ArtHit[]|null; catalog:ArtHit[]; deck?:ArtHit[];
  unresolved:{binder:number;shop:number};
};

export function artTag(value:unknown) {
  if(typeof value!=="string")return;
  const tag=value.trim().toLowerCase().replace(/\s+/g,"-");
  if (/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(tag)&&tag.length<=48) return tag;
}

// Cache compact public print metadata only. Never cache customer matches.
const cache = new Map<string,{until:number; request:Promise<ArtIndex>}>();
export async function artworkIndex(raw:string):Promise<ArtIndex> {
  const tag=artTag(raw);
  if(!tag)throw Error("Invalid artwork tag.");
  const hit=cache.get(tag);
  if(hit && hit.until>Date.now())return hit.request;
  if(cache.size>=32)cache.delete(cache.keys().next().value!);
  const request=readPages(tag);
  cache.set(tag,{until:Date.now()+3600_000,request});
  try {
    const result=await request;
    if(result.partial)cache.delete(tag);
    return result;
  }catch(e){cache.delete(tag);throw e}
}

async function readPages(tag:string):Promise<ArtIndex>{
  const signal=AbortSignal.timeout(14000);
  const prints:ArtPrint[]=[];
  let incomplete=false;
  for(let page=1;page<=15;page++){
    const params=new URLSearchParams({q:"art:"+tag+" game:paper",unique:"prints",page:String(page)});
    try {
      const response=await scryfallFetch("https://api.scryfall.com/cards/search?"+params,{signal,attempts:1});
      const data=await response.json();
      if(response.status===404&&page===1&&data.code==="not_found")return {prints,partial:false};
      if(!response.ok||!Array.isArray(data.data)||!data.data.length)throw Error("Artwork service unavailable.");
      for(const c of data.data){
        if(c.digital||!c.games?.includes("paper")){incomplete=true;continue}
        if(!/^[a-f0-9-]{36}$/.test(c.id)||!c.name||!c.set||!c.collector_number){incomplete=true;continue}
        prints.push({id:c.id,name:c.name,language:c.lang,printedTitle:c.flavor_name||c.printed_name||c.card_faces?.[0]?.flavor_name,set:c.set,setName:c.set_name,number:c.collector_number,
          illustration:c.illustration_id??c.id,kind:c.type_line??"",
          ...(!c.image_uris&&c.card_faces?.[1]?.image_uris?{back:true}:{})});
      }
      if(!data.has_more)return {prints,partial:incomplete||data.total_cards>prints.length};
    }catch(e){if(!prints.length)throw e;break}
  }
  return {prints,partial:true};
}

export function artworkMatches(tag:string,index:ArtIndex,shelf:ShelfCopy[]|null,records:CollectionCard[]|null,
  deck?:ArtCard[],priceLimit?:number):ArtResults {
  const {partial}=index;
  // Exact type matches are useful first examples. All rows must still carry
  // the artwork tag, including those whose name and rules never mention it.
  const rank=(p:ArtPrint)=>Number(p.kind.toLowerCase().split(/[^a-z0-9-]+/).includes(tag));
  const prints=tag==='scryfall'?index.prints:[...index.prints].sort((a,b)=>rank(b)-rank(a));
  const byId=new Map(prints.map(p=>[p.id,p]));
  const edition=(s:string,n:string)=>s.trim().toLowerCase()+"#"+n.trim().toLowerCase();
  const editions=new Map<string,ArtPrint|null>();
  for(const p of prints)for(const s of new Set([p.set,p.setName].filter(Boolean))){
    const key=edition(s,p.number);
    if(!editions.has(key))editions.set(key,p);
    else if(editions.get(key)?.id!==p.id)editions.set(key,null);
  }
  const unresolved={binder:0,shop:0};
  function find(group:keyof typeof unresolved,id?:string,set?:string,num?:string){
    if(id)return byId.get(id);
    if(set&&num)return editions.get(edition(set,num));
    unresolved[group]++;
  }
  const shop:ArtHit[]=[];
  for(const copy of shelf??[]){
    if(!copy.cartEligible||copy.quantity<=0||copy.listPrice==null||copy.listPrice<=0||
       (priceLimit!=null&&copy.listPrice>priceLimit))continue;
    const p=find("shop",copy.scryfallId,copy.setCode||copy.setName,copy.collectorNumber);
    if(p)shop.push({...p,available:copy.quantity,price:copy.listPrice,finish:copy.finish,condition:copy.condition,inventoryItemId:copy.inventoryItemId,onlineQty:copy.onlineQty});
  }
  shop.sort((a,b)=>rank(b)-rank(a)||a.price!-b.price!);
  const owned=new Map<string,ArtHit>();
  for(const c of records??[]){
    if(!playableCopy(c))continue;
    const p=find("binder",c.scryfallId,c.setName,c.cardNumber);
    if(p)owned.set(p.id,{...p,owned:(owned.get(p.id)?.owned??0)+collectionCardQuantity(c)});
  }
  const distinct=new Map<string,ArtPrint>();
  for(const p of prints)if(!distinct.has(p.illustration))distinct.set(p.illustration,p);
  const matches:ArtHit[]=[];
  for(const c of deck??[]){
    const chosen=c.printing&&byId.get(c.printing.scryfallId);
    if(chosen)matches.push({...chosen,deck:"selected"});
    else {
      const alt=prints.find(p=>normalizeCardName(p.name)===normalizeCardName(c.name));
      if(alt)matches.push({...alt,deck:"alternative"});
    }
  }
  return {tag,partial,url:"https://scryfall.com/search?"+new URLSearchParams({q:"art:"+tag+" game:paper",unique:"art"}),
    total:prints.length,unresolved,shop:shelf?shop:null,binder:records?[...owned.values()]:null,
    deck:deck?matches:undefined,catalog:[...distinct.values()].slice(0,36)};
}
