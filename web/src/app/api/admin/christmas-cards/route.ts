import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonOk } from "@/lib/api-utils";
import { publicChristmasCard } from "@/lib/christmas-gallery";
import { listChristmasCards } from "@/lib/lodge-christmas-cards";

/** Every Christmasfy card at this store, including ones hidden from the shop homepage. */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    const cards = await listChristmasCards(scope.storeId, { includeHidden: true });
    return jsonOk({
      cards: cards.map((card) => ({ ...publicChristmasCard(card), hidden: card.hidden })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
