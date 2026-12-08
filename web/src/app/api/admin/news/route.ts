import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonOk } from "@/lib/api-utils";
import { loadMagicNewsDigest } from "@/lib/magic-news/load";

export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    return jsonOk({ digest: await loadMagicNewsDigest() });
  } catch (err) {
    return handleRouteError(err);
  }
}
