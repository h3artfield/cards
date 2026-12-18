import type { NextRequest } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { getEditableDeckV1,recordMeasuredBracketV1 } from "@/lib/professor-deck-editor/store-v1";
import { authorizeDeckEditorV1 } from "../authorize";
import { deckIdFromRequestV1 } from "../deck-key";
import {reviewBracket} from "@/lib/professor-deck-editor/bracket-review-server"
import {getDeckResolutionCatalogRuntime} from "@/lib/deck-synthesis/professor-brew-catalog-runtime-v1"
import {createCatalogCardFactsLookupV1} from "@/lib/professor-deck-editor/catalog-lookup-v1"
import {checkEditableDeckLegalityV1} from "@/lib/professor-deck-editor/legality-v1"
import {commanderPairProblemV1} from "@/lib/professor-deck-editor/commander-pair-v1"
import {deckCommandersV1} from "@/lib/professor-deck-editor/types-v1"
import {isPlayableInCommanderFormat} from "@/lib/deck-builder/commander-format-legality-snapshot-v1"
import {cautionFor} from "@/lib/professor-deck-editor/bulletins"
import {professorBulletins} from "@/lib/professor-deck-editor/bulletins-server"
import {combinedGoldenOracleText} from "../../../../../../../../scripts/lib/load-golden-catalog-index"
export const maxDuration=60;

// Never stamp a bracket or list supplied by the client. Read the current
// saved revision, run the same rubric as the import checker and commit atomically.
export async function POST(req:NextRequest,{params}:{params:Promise<{slug:string}>}){
 try{
 const {slug}=await params
 const auth=await authorizeDeckEditorV1(req,slug)
 if(auth.error)return auth.error
 const deckId=deckIdFromRequestV1(req,auth.customerId!)
 if(!deckId)return jsonError("buildId or deckId required",400)
 const body=await req.json().catch(()=>null)
 const atRevision=body?.atRevision
 if(!Number.isSafeInteger(atRevision)||atRevision<0)return jsonError("Current deck revision required.",400)
 const deck=await getEditableDeckV1(deckId)
 if(!deck||deck.storeId!==auth.storeId||deck.storeSlug!==slug||deck.customerId!==auth.customerId)return jsonError("Deck not found",404)
 if(deck.revision!==atRevision)return jsonError("The deck changed. Refresh before checking again.",409)
 const main=deck.cards.filter(c=>c.board==="mainboard")
 const leaders=deckCommandersV1(deck)
 if(main.reduce((n,c)=>n+c.copies,leaders.length)!==100)return jsonError("Finish a 100-card deck first.",422)
 const [catalog,news,result]=await Promise.all([getDeckResolutionCatalogRuntime(),professorBulletins(),reviewBracket(deck.commander.name,deck.partner?.name,main,body.declared===1?1:undefined)])
 if(result.error)return jsonError(result.error,400)
 if(!result.bracket)return jsonError("No bracket available. Check the commander and card names.",422)
 // A partial read is still the result. It is not stamped, and the page names the gap.
 if(result.provisional||result.unresolved.length){
  console.warn("[measured-bracket] provisional",result.unresolved)
  return jsonOk(result)
 }
 const blocked=[...leaders,...main].find(c=>cautionFor(news.rows,c.name))
 if(blocked)return jsonError("Review the ban notice for "+blocked.name+".",422)
 const commanderFacts=leaders.map(c=>catalog.byOracleId.get(c.oracleId))
 if(commanderFacts.some(c=>!c||!isPlayableInCommanderFormat(c)))return jsonError("Check commander eligibility.",422)
 const pair=commanderFacts.map(c=>({name:c!.canonicalName,typeLine:c!.typeLine,oracleText:combinedGoldenOracleText(c!)}))
 const legal=checkEditableDeckLegalityV1({deck,lookup:createCatalogCardFactsLookupV1(catalog),pairProblem:deck.partner?commanderPairProblemV1(pair[0],pair[1]):null})
 if(!legal.commanderLegal||legal.violations.length||legal.unresolvedCardKeys.length)return jsonError(legal.violations[0]?.message??"Check Commander legality first.",422)
 const bracket=result.bracket.assignedBracket
 const stored=await recordMeasuredBracketV1({deckId,customerId:auth.customerId!,storeId:auth.storeId,atRevision,bracket,verified:true})
 if(!stored||stored.revision!==atRevision||stored.measuredBracket?.atRevision!==atRevision)return jsonError("The deck changed during this check. Check again.",409)
 return jsonOk({...result,measuredBracket:stored.measuredBracket,revision:stored.revision})
 }catch(err){return handleRouteError(err)}
}
