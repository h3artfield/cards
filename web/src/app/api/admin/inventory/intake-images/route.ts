import { NextRequest } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { intakeCardImages } from "@/lib/inventory/intake-card-images";

/** Pictures for the cards in a review batch. Does not write inventory. */
export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string") : [];
    if (!ids.length) return jsonError("No cards to picture");
    return jsonOk({ images: await intakeCardImages(ids) });
  } catch (err) {
    if (req.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
      return new Response(null, { status: 499 });
    }
    return handleRouteError(err);
  }
}
