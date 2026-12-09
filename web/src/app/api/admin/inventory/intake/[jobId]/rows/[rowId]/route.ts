import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { getIntakeJob, updateIntakeRow, type IntakeRow } from "@/lib/inventory/intake-jobs";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string; rowId: string }> },
) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    const { jobId, rowId } = await params;
    const job = await getIntakeJob(scope.storeId, jobId);
    if (!job) return jsonError("That intake batch is gone.", 404);
    if (job.status !== "review") return jsonError("This batch is already on the inventory sheet. Change it there.", 409);

    const body = (await req.json()) as Partial<IntakeRow>;
    const row = await updateIntakeRow(scope.storeId, jobId, rowId, body);
    if (!row) return jsonError("That card is not in this batch.", 404);
    const fresh = await getIntakeJob(scope.storeId, jobId);
    return jsonOk({ row, job: fresh });
  } catch (err) {
    return handleRouteError(err);
  }
}
