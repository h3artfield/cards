import { NextRequest } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import { requireStoreOwner } from "@/lib/staff/owner-access";
import { jsonOk, jsonError } from "@/lib/api-utils";
import { createBillingCheckoutForStore } from "@/lib/stripe/store-signup";
import { BillingConflict } from "@/lib/stripe/signup-checkout";
import { stripeConfigured } from "@/lib/stripe/config";
import { ensureSeedData } from "@/lib/storage/ensure-seed";

export async function POST(req: NextRequest) {
  try {
    await ensureSeedData();
    if (!stripeConfigured()) {
      return jsonError("Billing is not configured on this environment", 503);
    }

    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;

    if (auth.role !== "store" || !auth.storeId) {
      return jsonError("Store account required", 403);
    }
    const forbidden = await requireStoreOwner(req, auth, auth.storeId);
    if (forbidden) return forbidden;

    const checkoutUrl = await createBillingCheckoutForStore(auth.storeId);
    return jsonOk({ checkoutUrl });
  } catch (err) {
    if (err instanceof BillingConflict) return jsonError(err.message, 409);
    return jsonError("Checkout is unavailable. Check your billing status before retrying.", 503);
  }
}
