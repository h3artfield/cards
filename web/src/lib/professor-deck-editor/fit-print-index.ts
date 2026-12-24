import {artistName} from "./fit-patterns";
import {scryfallFetch} from "../processing/scryfall-client";
import {artGroups,validArt,setCodes,validSets,type Brief,type FitPrint,type PrintIndex} from "./fit-brief";

// Public tags and edition codes only. Never send a deck list, story or customer ID.
export function printSearch(brief:Brief){
  const art=brief.art&&validArt(brief.art)?artGroups(brief.art).map(g=>"("+g.map(t=>"art:"+t).join(" ")+")").join(" or "):"";
  const editions=brief.mode==="artist"?'a:"'+brief.terms+'"':validSets(brief.sets)?setCodes(brief.sets).map(s=>"set:"+s.toLowerCase()).join(" or "):"";
  return {art,editions};
}
const cache=new Map<string,{expires:number;result:Promise<PrintIndex>}>();
let pausedUntil=0;
async function pages(query:string,art:boolean,request:typeof scryfallFetch):Promise<PrintIndex>{
  const hits:FitPrint[]=[];
  let seen=0;
  const signal=AbortSignal.timeout(42000);
  try{
    for(let page=1;page<=24;page++){
      if(request===scryfallFetch&&Date.now()<pausedUntil)break;
      const params=new URLSearchParams({q:"("+query+") game:paper",unique:"prints",page:String(page)});
      const response=await request("https://api.scryfall.com/cards/search?"+params,{attempts:1,signal});
      if(response.status===429&&request===scryfallFetch){
        pausedUntil=Date.now()+1000*Math.max(60,Number(response.headers.get("retry-after"))||0);
        break;
      }
      const body=await response.json();
      if(response.status===404&&body.code==="not_found"&&page===1)return {hits,partial:false};
      if(!response.ok||!Array.isArray(body.data)||!body.data.length||body.warnings?.length)break;
      for(const c of body.data){
        if(["placeholder","missing"].includes(c.image_status)||c.digital||!c.games?.includes("paper")||c.layout==="reversible_card"){seen++;continue}
        if(!c.name||!c.set||!c.collector_number||!c.oracle_id||
          !/^[a-f0-9-]{36}$/.test(c.id))continue;
        seen++;
        const image=c.image_uris?.normal||c.card_faces?.[0]?.image_uris?.normal||"";
        hits.push({name:c.name,id:c.id,oracleId:c.oracle_id,number:c.collector_number,set:c.set.toUpperCase(),
          setName:c.set_name??c.set,language:c.lang||"en",art,tagged:art,edition:!art,
          artist:c.artist||c.card_faces?.[0]?.artist,illustration:c.illustration_id||c.card_faces?.[0]?.illustration_id,
          ...(Number(c.prices?.usd)>0?{usd:Number(c.prices.usd)}:{}),
          image:image.startsWith("https://cards.scryfall.io/")?image:""});
      }
      if(!body.has_more)return {hits,partial:seen<body.total_cards};
    }
  }catch{ /* Return positive evidence only on service failure. */ }
  return {hits,partial:true};
}
function cached(query:string,art:boolean,request:typeof scryfallFetch){
  if(!query)return Promise.resolve({hits:[],partial:false} as PrintIndex);
  if(request!==scryfallFetch)return pages(query,art,request);
  const existing=cache.get(query);
  if(existing&&existing.expires>Date.now())return existing.result;
  if(cache.size>=24)cache.delete(cache.keys().next().value!);
  const entry={expires:Date.now()+3600000,result:pages(query,art,request)};
  cache.set(query,entry);
  void entry.result.then(r=>{if(r.partial)entry.expires=Date.now()+30000});
  return entry.result;
}
export async function fitPrintIndex(brief:Brief,names:Set<string>,request=scryfallFetch):Promise<PrintIndex>{
  const {art,editions}=printSearch(brief);
  const [images,sets]=await Promise.all([cached(art,true,request),cached(editions,false,request)]);
  const results=new Map<string,FitPrint>();
  for(const row of [...images.hits,...sets.hits]){
    if(!names.has(row.name))continue;
    if(brief.mode==="artist"&&artistName(row.artist??"")!==artistName(brief.terms))continue;
    const prior=results.get(row.id);
    results.set(row.id,prior?{...prior,edition:true}:row);
  }
  return {hits:[...results.values()],partial:images.partial||sets.partial,...(art&&!images.partial&&!images.hits.length?{noArtHits:true}:{})};
}
