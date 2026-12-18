import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { answerStaffQuestion } from "@/lib/staff-assistant/answer";

import { getStaffContext } from "@/lib/staff/owner-access";
import { canOpenStoreSettings } from "@/lib/staff/settings-access";
import { dataStore } from "@/lib/storage/data-store";
import { resolvedShopInbox } from "@/lib/pickup/confirmation-email";
import { shopifyIntegrationReady } from "@/lib/shopify/normalize-integration";
import { isSetupQuestion, setupChecklist, setupHelp, setupSummary } from "@/lib/staff-assistant/setup-guide";

export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const body = (await req.json().catch(() => null)) as {
      query?: unknown;
      setupStep?: unknown;
      previousQuestion?: unknown;
      storeId?: unknown;
    } | null;
    const query = typeof body?.query === "string" ? body.query.trim() : "";
    const contextual = body?.setupStep !== undefined;
    if (body?.storeId !== undefined && body.storeId !== scope.storeId)
      return jsonError("Shop changed. Refresh settings.", 409);
    if (query.length < (contextual ? 2 : 8) || query.length > 400) {
      return jsonError("Ask a full question", 400);
    }

    const ctx = await getStaffContext(req, scope.storeId);
    if (auth.role !== "platform" && !ctx.staff && !ctx.setupNeeded) {
      return jsonError("Sign in with a staff profile first.", 403);
    }
    if (contextual || isSetupQuestion(query)) {
      if (!canOpenStoreSettings(auth, scope.storeId, ctx.staff?.role)) {
        if (contextual) return jsonError("Owner access required", 403);
        return jsonOk({
          title: "Shop setup",
          covered: true,
          answer: "Ask the owner to open Shop setup under Setup & settings.",
        });
      }
      const store = await dataStore.getStore(scope.storeId);
      if (!store || store.id !== scope.storeId) return jsonError("Store unavailable", 404);
      const integration = store.shopifyIntegration;
      const stockIssue = !integration?.defaultLocationId
        ? "Choose an active default inventory location in Shopify settings and save."
        : !integration.canReadInventory
          ? "Allow inventory reads in the Shopify app and test the connection again."
          : !integration.inventoryLevelsWebhookRegisteredAt || integration.soldDetectionWebhookLastError
            ? "Inventory updates are not registered. Check the webhook message in Shopify settings and retest."
            : integration.authMethod === "legacy_admin_token" && store.id !== "the-game-lodge"
              ? "Use Shopify Dev Dashboard credentials to verify inventory updates for this shop."
              : undefined;
      const steps = setupChecklist({
        owner: !ctx.setupNeeded,
        identity: Boolean(store.storeName?.trim() && store.storeSlug && store.ownerEmail?.trim()),
        inbox: Boolean(await resolvedShopInbox(store.id, store.ownerEmail)),
        delivery: Boolean(process.env.RESEND_API_KEY?.trim()),
        integration:
          shopifyIntegrationReady(store.shopifyIntegration) &&
          store.shopifyIntegration?.lastTestResult === "success",
        provider:integration?.enabled||store.id==="the-game-lodge"?"shopify":store.posProvider,
        stockIssue,
        publishedCalendar:
          store.calendarSettings?.enabled !== false && store.calendarSettings?.published === true,
      });
      if (contextual) {
        const step = steps.find((s) => s.id === body?.setupStep);
        if (!step) return jsonError("Unknown setup step", 400);
        const answer = setupHelp(step, query);
        if (answer) return jsonOk({ title: step.name, covered: true, answer });
        const previous =
          typeof body?.previousQuestion === "string" ? body.previousQuestion.slice(0, 400) : "";
        return jsonOk(await answerStaffQuestion(query, { step, previous }));
      }
      return jsonOk({ ...setupSummary(steps), steps });
    }

    const result = await answerStaffQuestion(query);
    return jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
