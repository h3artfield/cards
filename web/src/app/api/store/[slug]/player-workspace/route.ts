import type { NextRequest } from "next/server";
import { authorizeDeckEditorV1 } from "../professor/deck-editor/authorize";
import { getEditableDeckV1 } from "@/lib/professor-deck-editor/store-v1";
import { playerWorkspace, validField } from "@/lib/player-workspace-store";
import { jsonError, handleRouteError } from "@/lib/api-utils";

type Context = {params:Promise<{slug:string}>};
async function handle(req:NextRequest, context:Context) {
  try {
    const {slug}=await context.params;
    const auth=await authorizeDeckEditorV1(req,slug);
    if(auth.error)return auth.error;
    const {customerId,storeId}=auth;
    if(req.headers.get("x-player-id")!==customerId)return jsonError("Please refresh your account.",403);
    const deckId=req.nextUrl.searchParams.get("deckId")??"";
    if(deckId){
      if(deckId.includes("/")||deckId.length>512)return jsonError("Invalid deck",400);
      const target=await getEditableDeckV1(deckId);
      if(!target || target.customerId!==customerId || target.storeId!==storeId || target.storeSlug!==slug)
        return jsonError("Deck not found",404);
    }
    let edit;
    if(req.method==="PATCH") {
      if(!req.headers.get("content-type")?.includes("application/json"))return jsonError("Expected JSON",415);
      const raw=await req.text();
      if(raw.length>400000)return jsonError("Save too large",413);
      const body=await Promise.resolve().then(()=>JSON.parse(raw)).catch(()=>null);
      if(!body || typeof body.key!=="string" || !Number.isSafeInteger(body.version) || body.version<0 ||
         !validField(!!deckId,body.key,body.value))return jsonError("Invalid player setting",400);
      edit={key:body.key,value:body.value,version:body.version};
    }
    const result=await playerWorkspace({customerId,storeId,deckId},edit);
    if(result.status===413)return jsonError("Save too large",413);
    const data=edit && result.status===200 ? {version:result.snapshot.versions[edit.key as keyof typeof result.snapshot.versions]} : result.snapshot;
    return Response.json(data,{status:result.status,headers:{"Cache-Control":"private, no-store"}});
  }catch(error){return handleRouteError(error)}
}
export const GET=handle;
export const PATCH=handle;
