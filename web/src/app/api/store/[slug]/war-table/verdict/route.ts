import { NextRequest } from "next/server";
import { jsonError, jsonOk, handleRouteError } from "@/lib/api-utils";
import { deckVerdict } from "@/lib/war-table/verdict";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      commander?: unknown;
      cards?: unknown;
      ranks?: unknown;
      armyName?: unknown;
    } | null;
    const commander = typeof body?.commander === "string" ? body.commander.trim().slice(0, 140) : "";
    if (!commander || !Array.isArray(body?.cards)) return jsonError("commander and cards are required", 400);
    const cards = (body.cards as unknown[])
      .filter((c): c is { name: string; rank?: string; mv?: number } =>
        Boolean(c) && typeof (c as { name?: unknown }).name === "string",
      )
      .slice(0, 110);
    return jsonOk(
      await deckVerdict({
        commander,
        cards,
        ranks: Array.isArray(body.ranks) ? (body.ranks as never) : undefined,
        armyName: typeof body.armyName === "string" ? body.armyName.slice(0, 40) : undefined,
      }),
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
