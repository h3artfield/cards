import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { publicChristmasCard } from "@/lib/christmas-gallery";
import { deleteChristmasCard, setChristmasCardHidden } from "@/lib/lodge-christmas-cards";

/** Hide a Christmasfy card from the shop homepage, or put it back. */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as { hidden?: unknown };
    if (typeof body.hidden !== "boolean") return jsonError("Say whether to hide the card");
    const card = await setChristmasCardHidden(scope.storeId, id, body.hidden);
    if (!card) return jsonError("That card is not on the wall", 404);
    return jsonOk({ card: { ...publicChristmasCard(card), hidden: card.hidden } });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** Take a Christmasfy painting off the wall. */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    const { id } = await params;
    const gone = await deleteChristmasCard(scope.storeId, id);
    if (!gone) return jsonError("That card is not on the wall", 404);
    return jsonOk({ deleted: id });
  } catch (err) {
    return handleRouteError(err);
  }
}
