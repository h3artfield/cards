import {searchCards,type SearchIndex} from "@/lib/professor-deck-editor/scryfall-research";
import {searchSpec,searchParams} from "@/lib/professor-deck-editor/scryfall-syntax";
import type { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { dataStore } from "@/lib/storage/data-store";
import { resolveStoreBySlug } from "@/lib/deck-builder/deck-builder-service";
import { getCachedStoreInventory } from "@/lib/deck-builder/store-inventory-cache";
import { professorShelfInventory } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import { artworkIndex, artworkMatches, artTag } from "@/lib/professor-deck-editor/artwork";
import { getEditableDeckV1 } from "@/lib/professor-deck-editor/store-v1";
import { deckCommandersV1 } from "@/lib/professor-deck-editor/types-v1";
import { authorizeDeckEditorV1 } from "../deck-editor/authorize";

function json(body:unknown,status=200) {
  return Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
}

export async function POST(req:NextRequest,{params}:{params:Promise<{slug:string}>}) {
  const {slug}=await params;
  const auth=await authorizeDeckEditorV1(req,slug);
  if(auth.error)return auth.error;
  const {storeId,customerId}=auth;
  if(!checkRateLimit("artwork:"+storeId+":"+customerId,12,60000))return json({error:"Please pause before another artwork search."},429);
  const body=await req.json().catch(()=>null);
  const spec=body?.search&&searchSpec(body.search.query,body.search.scope,body.search.unique,undefined,true);
  if(body?.search&&!spec)return json({error:"Please check your Scryfall filters."},400);
  const tag=spec?"scryfall":artTag(body?.tag);
  if(!tag)return json({error:"Choose one subject for the artwork."},400);
  try {
    let deckCards;
    if(body.deckId!=null) {
      if(typeof body.deckId!=="string"||!/^[-a-zA-Z0-9_.:]{1,250}$/.test(body.deckId)||/^\.{1,2}$/.test(body.deckId))return json({error:"Invalid deck."},400);
      const deck=await getEditableDeckV1(body.deckId);
      if(!deck||deck.customerId!==customerId||deck.storeId!==storeId||deck.storeSlug!==slug)return json({error:"Deck not found."},404);
      deckCards=[...deckCommandersV1(deck),...deck.cards.filter(c=>c.board==="mainboard")];
    }
    const [index,shelf,binder]=await Promise.all([
      spec?searchCards(spec):artworkIndex(tag),
      spec?.scope==="catalog"?null:Promise.all([resolveStoreBySlug(slug),getCachedStoreInventory(storeId),dataStore.getActivePickupLines(storeId)])
        .then(([store,items,holds])=>store?.id===storeId && holds ? [...professorShelfInventory(store,items,holds).values()]:null)
        .catch(()=>null),
      spec?.scope==="catalog"?null:dataStore.getCollectionCards(storeId,customerId)
        .then(rows=>rows.filter(r=>r.storeId===storeId&&r.customerId===customerId)).catch(()=>null)
    ]);
    const result=artworkMatches(tag,index,shelf,binder,deckCards,Number.isFinite(body.maxPrice)?body.maxPrice:undefined);
    if(spec&&"warnings" in index){
      const checked=index as SearchIndex;
      if(checked.error||checked.warnings.length)return json({error:"Unable to verify the Scryfall query. Please retry."},503);
      const local=spec.scope!=="catalog";
      // Collapsed card/illustration searches cannot rule out another local printing.
      return json({...result,shop:local?result.shop:null,binder:local?result.binder:null,deck:local?result.deck:undefined,
        total:checked.total,url:"https://scryfall.com/search?"+searchParams(spec),catalog:index.prints.slice(0,local?36:175)});
    }
    return json(result);
  } catch {
    return json({error:"I couldn’t reach the artwork index. Try again or browse Scryfall."},503);
  }
}
