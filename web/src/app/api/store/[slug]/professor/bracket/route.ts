import { NextRequest } from "next/server";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import {reviewBracket} from "@/lib/professor-deck-editor/bracket-review-server";
import type { CommanderBracket } from "@/lib/bracket-policy/commander-bracket-snapshot-v1";
export const maxDuration = 60;
type BracketRequestCard={name?:string;copies?:number};
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    await params;
    const body = (await req.json()) as {
      commander?: string;
      partner?: string;
      declared?: CommanderBracket;
      cards?: BracketRequestCard[];
    };

    if (
      !body ||
      typeof body.commander !== "string" ||
      (body.partner != null && typeof body.partner !== "string") ||
      (body.declared != null && ![1, 2, 3, 4, 5].includes(body.declared))
    )
      return jsonError("Check the command zone and declared bracket.", 400);
    const commanderName = body.commander.trim();
    const partner = body.partner?.trim();
    const requested = Array.isArray(body.cards) ? body.cards : [];
    if (!commanderName || requested.length === 0) {
      return jsonOk({ bracket: null, unresolved: [], provisional: true });
    }

    const result=await reviewBracket(commanderName,partner,requested,body.declared);
    return result.error ? jsonError(result.error,400) : jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
