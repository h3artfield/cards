import { NextRequest } from "next/server";
import { handleRouteError, jsonOk } from "@/lib/api-utils";
import { spellbookReport } from "@/lib/war-table/spellbook";

export const maxDuration = 30;

/** The War Table's combos and measured bracket, from Commander Spellbook. A Spellbook outage is reported, never thrown. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    await params;
    const body = (await req.json()) as { commander?: string; cards?: Array<{ name?: string } | string> };
    const commander = (body.commander ?? "").trim();
    const cards = (Array.isArray(body.cards) ? body.cards : [])
      .map((c) => (typeof c === "string" ? c : (c.name ?? "")).trim())
      .filter(Boolean)
      .slice(0, 120);
    if (!commander) return jsonOk({ report: null });
    try {
      return jsonOk({ report: await spellbookReport(commander, cards), source: "Commander Spellbook" });
    } catch (err) {
      console.warn(JSON.stringify({ msg: "spellbook combo check failed", commander, error: String(err) }));
      return jsonOk({ report: null, unavailable: true });
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
