import {registerProvider} from "@/lib/register-provider";
import { NextRequest } from "next/server";
import { dataStore } from "@/lib/storage/data-store";
import {
  requireAdminSession,
  requireStoreScope,
} from "@/lib/admin-auth";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { normalizeStoreSlug } from "@/lib/store-slug";
import { persistStoreLogo } from "@/lib/storage/store-logo";
import { syncStoreOwnerEmail } from "@/lib/auth/sync-store-owner";
import { validateStoreOwnerEmail } from "@/lib/auth/ensure-store-owner";
import { requireStoreSettings, settingsPatchNeedsOwner } from "@/lib/staff/owner-access";
import type { StoreSettings } from "@/lib/types";
import { DEFAULT_CALENDAR_SETTINGS } from "@/lib/store-calendar/types";

/** Calendar and the rest of the counter can read store settings. Tokens stay off this response. */
function settingsWithoutSecrets(settings: StoreSettings): StoreSettings {
  const next: StoreSettings = { ...settings, shopifyIntegration: undefined };
  if(settings.shopifyIntegration?.enabled||settings.id==="the-game-lodge")next.posProvider="shopify";
  if (settings.subscription) {
    next.subscription = {
      provider: settings.subscription.provider,
      status: settings.subscription.status,
      currentPeriodEnd: settings.subscription.currentPeriodEnd,
      updatedAt: settings.subscription.updatedAt,
    };
  }
  return next;
}

export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;

    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const settings = await dataStore.getSettings(scope.storeId);
    return jsonOk({ settings: settingsWithoutSecrets(settings) });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;

    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const body = await req.json();
    if(body?.storeId!==undefined && body.storeId!==scope.storeId)return jsonError('The selected shop changed. Refresh settings.',409);
    if (settingsPatchNeedsOwner(body)) {
      const forbidden = await requireStoreSettings(req, auth, scope.storeId);
      if (forbidden) return forbidden;
    }
    const current = await dataStore.getSettings(scope.storeId);
    const provider=registerProvider(body.posProvider);
    if(body.posProvider!==undefined&&!provider)return jsonError("Choose a register option.",400);
    if(provider&&provider!=="shopify"&&(current.id==="the-game-lodge"||current.shopifyIntegration?.enabled))return jsonError("This store uses Shopify. Disable its integration before selecting another register.",409);
    const storeName =
      body.storeName != null ? String(body.storeName).trim() : current.storeName;
    if(!storeName)return jsonError('Enter a store name.',400);

    let storeLogoUrl = current.storeLogoUrl;
    if ("storeLogoUrl" in body) {
      if (body.storeLogoUrl == null || body.storeLogoUrl === "") {
        storeLogoUrl = undefined;
      } else {
        storeLogoUrl = await persistStoreLogo(String(body.storeLogoUrl));
      }
    }

    const ownerEmail =
      body.ownerEmail != null
        ? String(body.ownerEmail).trim().toLowerCase()
        : current.ownerEmail;

    if (
      body.ownerEmail != null &&
      ownerEmail !== current.ownerEmail.toLowerCase()
    ) {
      try {
        await validateStoreOwnerEmail(scope.storeId, ownerEmail);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Invalid store owner email";
        return jsonError(message, 409);
      }
    }

    const settings: StoreSettings = {
      ...current,
      id: current.id,
      posProvider:provider??current.posProvider,
      storeName,
      storeSlug: normalizeStoreSlug(
        body.storeSlug != null ? String(body.storeSlug) : current.storeSlug,
        storeName,
      ),
      storeLogoUrl,
      ownerEmail,
      emailNotificationsEnabled:
        body.emailNotificationsEnabled != null
          ? Boolean(body.emailNotificationsEnabled)
          : current.emailNotificationsEnabled,
      smsNotificationsEnabled:
        body.smsNotificationsEnabled != null
          ? Boolean(body.smsNotificationsEnabled)
          : current.smsNotificationsEnabled,
      defaultCashPercent:
        body.defaultCashPercent != null
          ? Number(body.defaultCashPercent)
          : current.defaultCashPercent,
      defaultTradePercent:
        body.defaultTradePercent != null
          ? Number(body.defaultTradePercent)
          : current.defaultTradePercent,
      slabCashPercent:
        body.slabCashPercent != null
          ? Number(body.slabCashPercent)
          : current.slabCashPercent,
      slabTradePercent:
        body.slabTradePercent != null
          ? Number(body.slabTradePercent)
          : current.slabTradePercent,
      manualReviewThreshold:
        body.manualReviewThreshold != null
          ? Number(body.manualReviewThreshold)
          : current.manualReviewThreshold,
      minimumOffer:
        body.minimumOffer != null
          ? Number(body.minimumOffer)
          : current.minimumOffer,
      conditionMultipliers:
        body.conditionMultipliers != null
          ? {
              ...current.conditionMultipliers,
              ...body.conditionMultipliers,
            }
          : current.conditionMultipliers,
      customerGuestModeEnabled:
        body.customerGuestModeEnabled != null
          ? Boolean(body.customerGuestModeEnabled)
          : current.customerGuestModeEnabled,
      calendarSettings:
        body.calendarSettings != null
          ? {
              ...DEFAULT_CALENDAR_SETTINGS,
              ...current.calendarSettings,
              ...body.calendarSettings,
            }
          : current.calendarSettings,
    };
    if (!await dataStore.saveStoreProfile(settings))return jsonError('This store URL is already taken. Choose another slug.',409);
    if (
      body.ownerEmail != null &&
      ownerEmail !== current.ownerEmail.toLowerCase()
    ) {
      try {
        await syncStoreOwnerEmail(scope.storeId, ownerEmail);
      } catch (err) {
        if (err instanceof Error && err.message.includes("already used")) {
          return jsonError(err.message, 409);
        }
        throw err;
      }
    }
    await dataStore.logAdminAction({ action: "update_settings", storeId:scope.storeId });
    const saved = await dataStore.getSettings(scope.storeId);
    return jsonOk({ settings: settingsWithoutSecrets(saved) });
  } catch (err) {
    return handleRouteError(err);
  }
}
