import { timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { getAdminSession, resolveAdminStoreId } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { fetchMagicNewsDigest, storeMagicNewsDigest } from "@/lib/magic-news/load";

import { refreshWizardsSignals } from "@/lib/magic-news/signals-server";
import { deliverSpikeAlerts } from "@/lib/magic-news/spike-alerts";
import type { WizardsSignal } from "@/lib/magic-news/types";

/** Never return raw sender errors, provider responses or routing details. */
async function alertResult(signals: WizardsSignal[]) {
  try {
    return await deliverSpikeAlerts(signals);
  } catch {
    return { status: "failed", count: 0 } as const;
  }
}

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
    const scheduled = cronAuthorized(req);
    if (req.nextUrl.searchParams.get("spikes") === "1") {
      if (!scheduled) return jsonError("Unauthorized", 401);
      try {
        const signals = await refreshWizardsSignals();
        const alerts = await alertResult(signals);
        return jsonOk(alerts, alerts.status === "failed" || alerts.status === "expired" ? 503 : 200);
      } catch {
        return jsonError("Wizards news refresh unavailable", 503);
      }
    }
    if (!scheduled) {
      const session = getAdminSession(req);
      const storeId = session ? resolveAdminStoreId(session, req) : null;
      if (!storeId) return jsonError("Unauthorized", 401);
    }
    const digest = await fetchMagicNewsDigest(new Date(), { posters: true });
    await storeMagicNewsDigest(digest);
    const alerts = scheduled && digest.wizardsSignals ? await alertResult(digest.wizardsSignals) : undefined;
    return jsonOk({
      alerts,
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
