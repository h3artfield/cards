import { NextRequest } from "next/server";
import { jsonOk, jsonError } from "@/lib/api-utils";
import {
  attachSessionCookie,
  SignupConflict,
  SignupInputError,
  SignupPending,
  createStoreOwnerSession,
  createStoreSignupCheckout,
} from "@/lib/stripe/store-signup";
import { ensureSeedData } from "@/lib/storage/ensure-seed";

export async function POST(req: NextRequest) {
  try {
    await ensureSeedData();
    const body = await req.json();

    const result = await createStoreSignupCheckout({
      campaign:body.campaign,
      storeName: String(body.storeName ?? ""),
      ownerName: String(body.ownerName ?? ""),
      email: String(body.email ?? ""),
      phone: String(body.phone ?? ""),
      address: String(body.address ?? ""),
      website: body.website != null ? String(body.website) : undefined,
      password: String(body.password ?? ""),
      storeSlug: body.storeSlug != null ? String(body.storeSlug) : undefined,
    });

    const token = createStoreOwnerSession(result.storeId, result.ownerId, result.email);
    const response = jsonOk({ checkoutUrl: result.checkoutUrl, storeId: result.storeId });
    return attachSessionCookie(response, token);
  } catch (err) {
    if (err instanceof SignupConflict) return jsonError(err.message, 409);
    if (err instanceof SignupInputError) return jsonError(err.message, 400);
    if (err instanceof SignupPending) return jsonError(err.message, 503);
    return jsonError("Signup could not be confirmed. If you already started, try logging in before retrying.", 503);
  }
}
