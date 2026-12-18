import { NextRequest } from "next/server";
import { customerSessionResponse } from "@/lib/auth/customer-auth";
import { normalizeCustomer } from "@/lib/auth/normalize-customer";
import { hashToken } from "@/lib/auth/customer-tokens";
import { jsonError, handleRouteError } from "@/lib/api-utils";
import { dataStore } from "@/lib/storage/data-store";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const token = String(body.token ?? "").trim();
    if (!token) {
      return jsonError("Verification token is required");
    }

    const match = await dataStore.verifyCustomerEmail(hashToken(token));
    if (!match) return jsonError("Invalid or expired verification link", 400);
    const updated = normalizeCustomer(match);
    let storeSlug: string | undefined;
    if (updated.storeId) {
      const store = await dataStore.getStore(updated.storeId);
      storeSlug = store?.storeSlug;
    }

    return customerSessionResponse(updated, {
      verified: true,
      storeSlug,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
