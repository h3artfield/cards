import type {NextRequest} from "next/server";
import {authorizeDeckEditorV1} from "../deck-editor/authorize";
import {professorBulletins} from "@/lib/professor-deck-editor/bulletins-server";
import {handleRouteError} from "@/lib/api-utils";
export async function GET(req:NextRequest,{params}:{params:Promise<{slug:string}>}){
try{
const auth=await authorizeDeckEditorV1(req,(await params).slug);
if(auth.error)return auth.error;
return Response.json(await professorBulletins(),{headers:{"Cache-Control":"private, no-store"}});
}catch(error){return handleRouteError(error)}
}
