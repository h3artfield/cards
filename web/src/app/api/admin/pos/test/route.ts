import type { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { requireStoreSettings } from "@/lib/staff/owner-access";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { SandboxError, testCatalog } from "@/lib/pos/sandbox";

export const runtime = "nodejs";

function respond(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    if (auth.activeStoreId && scope.storeId !== auth.activeStoreId)
      return respond({ error: "Switch to the selected store first." }, 403);
    const forbidden = await requireStoreSettings(req, auth, scope.storeId);
    if (forbidden) return forbidden;
    if (req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
      return respond({ error: "Expected a JSON request." }, 415);
    }
    if (Number(req.headers.get("content-length")) > 8192)
      return respond({ error: "Request too large." }, 413);
    const body = await req.json().catch(() => null);
    if (!body || body.storeId !== scope.storeId)
      return respond({ error: "Refresh the selected shop and try again." }, 403);
    if (!checkRateLimit(`pos-preview:${scope.storeId}:${auth.userId}`, 10, 60000)) {
      return respond({ error: "Wait a minute before testing again." }, 429);
    }
    return respond(await testCatalog(body));
  } catch (error) {
    // Avoid generic route logs and third-party error bodies for credential-bearing requests.
    if (error instanceof SandboxError) return respond({ error: error.message }, error.status);
    return respond({ error: "The connection test could not finish. Try again." }, 500);
  }
}
