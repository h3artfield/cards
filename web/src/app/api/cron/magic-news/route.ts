import { timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { getAdminSession, resolveAdminStoreId } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { fetchMagicNewsDigest, storeMagicNewsDigest } from "@/lib/magic-news/load";

export const maxDuration = 300;

function cronAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const sent = req.headers.get("x-cron-secret")?.trim();
  if (!secret || !sent) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(sent);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Noon and 6pm refresh. Writes the digest the shop and customer pages read. */
export async function POST(req: NextRequest) {
  try {
    if (!cronAuthorized(req)) {
      const session = getAdminSession(req);
      const storeId = session ? resolveAdminStoreId(session, req) : null;
      if (!storeId) return jsonError("Unauthorized", 401);
    }
    const digest = await fetchMagicNewsDigest(new Date(), { posters: true });
    await storeMagicNewsDigest(digest);
    return jsonOk({
      updatedAt: digest.updatedAt,
      commanders: digest.commanders.length,
      releases: digest.releases.length,
      secretLairs: digest.secretLairs.length,
      errors: digest.errors,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
