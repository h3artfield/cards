import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { lookupScryfallPrintingById } from "@/lib/deck-builder/scryfall-printing-search";
import {
  ManualAddError,
  manualConditionText,
  manualLanguageV1,
  resolveManualPrinting,
  type ManualFinish,
  type ManualLanguage,
} from "@/lib/inventory/manual-add";
import { quoteManualAddShelfPriceV1 } from "@/lib/inventory/manual-add-price";
import type { ConditionEstimate } from "@/lib/types";

/**
 * Shelf price for Add cards: JustTCG market for this printing + condition,
 * snapped through the same shelf rules as combined import.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const body = (await req.json().catch(() => ({}))) as {
      scryfallId?: string;
      condition?: ConditionEstimate;
      finish?: ManualFinish;
      language?: ManualLanguage;
      tcgplayerProductId?: string;
    };

    const scryfallId = body.scryfallId?.trim();
    const printing = scryfallId ? await lookupScryfallPrintingById(scryfallId) : null;
    let finish: ManualFinish = "nonfoil";
    let tcgplayerProductId = body.tcgplayerProductId?.trim();
    try {
      const resolved = resolveManualPrinting(body.finish, printing);
      finish = resolved.finish;
      tcgplayerProductId = scryfallId ? resolved.tcgplayerProductId : tcgplayerProductId;
    } catch (err) {
      if (err instanceof ManualAddError) return jsonError(err.message, 400, { field: err.field });
      throw err;
    }

    if (!tcgplayerProductId) {
      return jsonOk({ quote: null, reason: "no_tcgplayer_id" });
    }

    const condition = body.condition ?? "NM";
    const language = manualLanguageV1(body.language);
    const conditionText = manualConditionText(condition, finish, undefined, language);
    const quote = await quoteManualAddShelfPriceV1({
      tcgplayerProductId,
      conditionText,
    });
    if (!quote) {
      return jsonOk({ quote: null, reason: "no_price" });
    }
    return jsonOk({
      quote: {
        market: quote.market,
        shelfPrice: quote.shelfPrice,
        note: quote.note,
        conditionText,
        tcgplayerProductId,
      },
    });
  } catch (err) {
    if (err instanceof ManualAddError) return jsonError(err.message, 400, { field: err.field });
    return handleRouteError(err);
  }
}
