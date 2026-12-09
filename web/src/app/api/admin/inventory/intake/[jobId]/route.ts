import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { getIntakeJob, listIntakeRows } from "@/lib/inventory/intake-jobs";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    const { jobId } = await params;
    const job = await getIntakeJob(scope.storeId, jobId);
    if (!job) return jsonError("That intake batch is gone.", 404);
    return jsonOk({ job, rows: await listIntakeRows(scope.storeId, jobId) });
  } catch (err) {
    return handleRouteError(err);
  }
}
