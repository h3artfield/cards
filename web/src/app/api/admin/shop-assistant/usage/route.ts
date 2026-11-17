import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { storeDay } from "@/lib/reports/daily-reports";
import { staffAgentModel } from "@/lib/shop-assistant/agent-handle";
import { staffAssistantModel } from "@/lib/shop-assistant/choose";
import { monthlyCapMicro, priceFor } from "@/lib/shop-assistant/model-prices";
import { capResetsOn } from "@/lib/shop-assistant/spend";
import { createUsageStore } from "@/lib/shop-assistant/usage-store";
import { requireStoreOwner } from "@/lib/staff/owner-access";

const usage = createUsageStore();

/**
 * What the assistant has spent this shop month, for the owner: the running
 * total, the cap, and the day it starts again. Owner only.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    const denied = await requireStoreOwner(req, auth, scope.storeId);
    if (denied) return denied;

    const month = storeDay(new Date()).slice(0, 7);
    const chatModel = staffAgentModel();
    return jsonOk({
      month,
      spentMicro: await usage.monthSpentMicro(scope.storeId, month),
      capMicro: monthlyCapMicro(),
      resetsOn: capResetsOn(month),
      // Whether each model has a confirmed price. Without one it is not used.
      chatPriced: chatModel ? priceFor(chatModel) !== null : false,
      searchPriced: priceFor(staffAssistantModel()) !== null,
    });
  } catch {
    return jsonError("Couldn't load the assistant's spending just now.", 500);
  }
}
