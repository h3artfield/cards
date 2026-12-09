import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { cardLabelFromDraftV1 } from "@/lib/inventory/card-label";
import { cardLinkKeyV1, cardLinkUrlV1 } from "@/lib/inventory/card-link-key";
import { cardLinkBaseUrlV1 } from "@/lib/inventory/card-link-base";
import { getIntakeJob, intakePhysicalCopies, listIntakeRows } from "@/lib/inventory/intake-jobs";
import { dataStore } from "@/lib/storage/data-store";

/** QR stickers for a review batch, in file order, before the cards are inventory. */
export async function POST(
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
    const store = await dataStore.getStore(scope.storeId);
    const slug = store?.storeSlug?.trim();
    if (!slug) return jsonError("This store has no public address for the QR codes.", 400);

    const rows = await listIntakeRows(scope.storeId, jobId);
    const base = cardLinkBaseUrlV1();
    const labels = [];
    let skipped = 0;
    for (const row of rows) {
      const copies = intakePhysicalCopies(row);
      const linkKey = row.tcgplayerId ? cardLinkKeyV1(row.tcgplayerId, row.condition) : null;
      if (!linkKey || copies <= 0) {
        skipped += 1;
        continue;
      }
      labels.push(
        cardLabelFromDraftV1(
          { ...row, copies },
          { url: cardLinkUrlV1(base, slug, linkKey) },
        ),
      );
    }
    return jsonOk({ labels, skipped });
  } catch (err) {
    return handleRouteError(err);
  }
}
