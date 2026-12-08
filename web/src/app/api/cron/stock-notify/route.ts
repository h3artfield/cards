import { timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { runStockNotifyNightly } from "@/lib/inventory/stock-notify-run";

export const maxDuration = 120;

function cronAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const sent = req.headers.get("x-cron-secret")?.trim();
  if (!secret || !sent) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(sent);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Once a night, after the shop is closed: match waiting lists to copies on
 * the shelf and email the person who asked first.
 */
export async function POST(req: NextRequest) {
  try {
    if (!cronAuthorized(req)) return jsonError("Unauthorized", 401);
    const report = await runStockNotifyNightly();
    return jsonOk(report);
  } catch (err) {
    return handleRouteError(err);
  }
}
