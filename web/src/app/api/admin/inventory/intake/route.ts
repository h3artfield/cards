import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { inventoryChangeAuthor } from "@/lib/inventory/change-author";
import { createIntakeJob, listIntakeJobs, type IntakeExtraRow } from "@/lib/inventory/intake-jobs";

export const maxDuration = 300;

export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    return jsonOk({ jobs: await listIntakeJobs(scope.storeId) });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** Save a finished intake as a review batch. Nothing is written to inventory or Shopify. */
export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const body = (await req.json()) as { csv?: string; fileNames?: unknown; unmatched?: IntakeExtraRow[] };
    if (!body.csv?.trim()) return jsonError("That intake did not produce a card list.", 400);
    const fileNames = Array.isArray(body.fileNames)
      ? body.fileNames.filter((name): name is string => typeof name === "string" && name.trim().length > 0)
      : [];
    const unmatched = Array.isArray(body.unmatched) ? body.unmatched.slice(0, 2000) : [];
    const job = await createIntakeJob(scope.storeId, {
      csv: body.csv,
      fileNames,
      unmatched,
      by: await inventoryChangeAuthor(req, scope.storeId, auth),
    });
    return jsonOk({ job });
  } catch (err) {
    if (err instanceof Error && /did not contain any cards/.test(err.message)) return jsonError(err.message, 400);
    return handleRouteError(err);
  }
}
