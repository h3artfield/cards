import { NextRequest } from "next/server";
import { requireStoreSettings } from "@/lib/staff/owner-access";
import { dataStore, ShopifyDomainConflict } from "@/lib/storage/data-store";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonOk, jsonError } from "@/lib/api-utils";
import { encryptSecret, decryptSecret } from "@/lib/crypto/secret-encryption";
import {
  applyOAuthTokenCache,
  exchangeShopifyClientCredentials,
  getShopifyClientSecret,
  ShopifyOAuthError,
} from "@/lib/shopify/oauth-token";
import { toPublicShopifyIntegration } from "@/lib/shopify/normalize-integration";
import { testShopifyConnection } from "@/lib/shopify/client";
import { validateShopDomain } from "@/lib/shopify/shop-domain";
import type { ShopifyAuthMethod, ShopifyIntegration } from "@/lib/shopify/types";
import { getAppBaseUrl } from "@/lib/stripe/config";
import {
  ensureShopifySoldDetectionWebhooks,
  shopifySoldDetectionWebhookUrl,
} from "@/lib/shopify/webhook-register";

function readLegacyToken(integration: ShopifyIntegration | undefined): string | null {
  if (!integration?.accessTokenEncrypted) return null;
  try {
    return decryptSecret(integration.accessTokenEncrypted);
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAdminSession(req);
  if (auth instanceof Response) return auth;
  const scope = requireStoreScope(auth, req);
  if (scope instanceof Response) return scope;

  const forbidden = await requireStoreSettings(req,auth,scope.storeId);
  if(forbidden)return forbidden;
  const body = (await req.json()) as {
    shopDomain?: string;
    authMethod?: ShopifyAuthMethod;
    clientId?: string;
    clientSecret?: string;
    legacyAccessToken?: string;
    saveCredentials?: boolean;
  };

  const settings = await dataStore.getSettings(scope.storeId);
  let integration = settings.shopifyIntegration;
  const authMethod: ShopifyAuthMethod =
    body.authMethod ??
    integration?.authMethod ??
    "client_credentials";

  const domainInput =
    body.shopDomain?.trim() || integration?.shopDomain || "";
  const domainCheck = validateShopDomain(domainInput);
  if (!domainCheck.ok) {
    return jsonError(domainCheck.error, 400);
  }
  const domain = domainCheck.domain;
  if(body.authMethod!==undefined && !['client_credentials','legacy_admin_token'].includes(body.authMethod))return jsonError('Choose an authentication method.',400);
  if(integration?.shopDomain && domain!==integration.shopDomain){
    if(integration.enabled)return jsonError("Disable and save the existing connection before changing shops.",409);
    integration=undefined;
  }
  if(authMethod==="client_credentials" && body.clientId?.trim() && integration?.clientId && body.clientId.trim()!==integration.clientId && !body.clientSecret?.trim())return jsonError("Enter the matching client secret for this client ID.",400);

  const other=(await dataStore.listStores()).find(s=>s.id!==scope.storeId&&s.shopifyIntegration?.enabled&&s.shopifyIntegration.shopDomain===domain);
  if(other)return jsonError("That Shopify domain is already connected to another shop.",409);
  try {
    let accessToken: string;
    let oauthScope: string | undefined;
    let oauthExpiresIn: number | undefined;

    if (authMethod === "legacy_admin_token") {
      accessToken =
        body.legacyAccessToken?.trim() ||
        readLegacyToken(integration) ||
        "";
      if (!accessToken) {
        return jsonError(
          "Legacy Admin API access token is required to test connection",
          400,
        );
      }
    } else {
      const clientId = body.clientId?.trim() || integration?.clientId || "";
      const clientSecret =
        body.clientSecret?.trim() || getShopifyClientSecret(integration) || "";
      if (!clientId || !clientSecret) {
        return jsonError(
          "Shopify Client ID and Client Secret are required to test connection",
          400,
        );
      }
      const oauth = await exchangeShopifyClientCredentials({
        shopDomain: domain,
        clientId,
        clientSecret,
      });
      accessToken = oauth.accessToken;
      oauthScope = oauth.scope;
      oauthExpiresIn = oauth.expiresIn;
    }

    const result = await testShopifyConnection(domain, accessToken, oauthScope);
    if(result.domain.toLowerCase()!==domain)return jsonError("Shopify returned a different store. Check the domain.",409);
    const now = new Date().toISOString();

    if (!result.canWriteProducts) {
      const scopeMsg =
        result.missingScopes.length > 0
          ? `Missing scopes: ${result.missingScopes.join(", ")}`
          : "App lacks write_products permission";
      throw new ShopifyOAuthError(
        `Connected to ${result.shopName}, but product export is not allowed. ${scopeMsg}. Check scopes in Shopify Dev Dashboard → App → Configuration.`,
      );
    }

    let shopifyIntegration: ShopifyIntegration = {
      ...(integration ?? {
        enabled: false,
        defaultProductStatus: "DRAFT" as const,
        publishOnlineStore: false,
        publishShopChannel: false,
        priceStrategy: "marketPrice" as const,
      }),
      authMethod,
      shopDomain: domain,
      lastTestedAt: now,
      lastTestResult: "success",
      lastTestError: undefined,
      lastTestScopes: result.grantedScopes,
      canWriteProducts: result.canWriteProducts,
      canReadLocations: result.canReadLocations,
      canReadInventory: result.canReadInventory,
      canReadOrders: result.canReadOrders,
      connectedAt: integration?.connectedAt ?? now,
    };

    let webhookRegistration:
      | {
          ok: true;
          inventoryLevels: { webhookId: string; created: boolean; uri: string };
          ordersPaid?: { webhookId: string; created: boolean; uri: string };
          ordersPaidSkippedReason?: string;
        }
      | { ok: false; error: string }
      | undefined;

    const appBase = getAppBaseUrl();
    const callbackUrl = shopifySoldDetectionWebhookUrl(appBase);
    const canRegisterWebhook =
      !callbackUrl.includes("localhost") && !callbackUrl.includes("127.0.0.1");

    if (canRegisterWebhook) {
      try {
        const webhooks = await ensureShopifySoldDetectionWebhooks({
          shopDomain: domain,
          accessToken,
          callbackUrl,
          existingInventoryLevelsWebhookId:
            shopifyIntegration.inventoryLevelsWebhookId ??
            integration?.inventoryLevelsWebhookId,
          existingOrdersPaidWebhookId:
            shopifyIntegration.ordersPaidWebhookId ??
            integration?.ordersPaidWebhookId,
          tryOrdersPaid: result.canReadOrders,
        });

        shopifyIntegration = {
          ...shopifyIntegration,
          inventoryLevelsWebhookId: webhooks.inventoryLevels.webhookId,
          inventoryLevelsWebhookRegisteredAt:
            webhooks.inventoryLevels.created ||
            !shopifyIntegration.inventoryLevelsWebhookRegisteredAt
              ? now
              : shopifyIntegration.inventoryLevelsWebhookRegisteredAt,
          ordersPaidWebhookId: webhooks.ordersPaid?.webhookId,
          ordersPaidWebhookRegisteredAt: webhooks.ordersPaid
            ? webhooks.ordersPaid.created ||
              !shopifyIntegration.ordersPaidWebhookRegisteredAt
              ? now
              : shopifyIntegration.ordersPaidWebhookRegisteredAt
            : shopifyIntegration.ordersPaidWebhookRegisteredAt,
          ordersPaidWebhookLastError: webhooks.ordersPaidSkippedReason,
          soldDetectionWebhookLastError: undefined,
        };

        webhookRegistration = {
          ok: true,
          inventoryLevels: {
            webhookId: webhooks.inventoryLevels.webhookId,
            created: webhooks.inventoryLevels.created,
            uri: webhooks.inventoryLevels.uri,
          },
          ordersPaid: webhooks.ordersPaid
            ? {
                webhookId: webhooks.ordersPaid.webhookId,
                created: webhooks.ordersPaid.created,
                uri: webhooks.ordersPaid.uri,
              }
            : undefined,
          ordersPaidSkippedReason: webhooks.ordersPaidSkippedReason,
        };
      } catch (webhookErr) {
        const webhookError =
          webhookErr instanceof Error
            ? webhookErr.message
            : "Webhook registration failed";
        console.warn("[shopify test-connection] webhook registration:", webhookError);
        shopifyIntegration = {
          ...shopifyIntegration,
          soldDetectionWebhookLastError: webhookError,
          inventoryLevelsWebhookRegisteredAt: undefined,
        };
        webhookRegistration = { ok: false, error: webhookError };
      }
    } else {
      shopifyIntegration.inventoryLevelsWebhookRegisteredAt=undefined;
      shopifyIntegration.soldDetectionWebhookLastError="Use a public callback URL before testing inventory updates.";
      webhookRegistration = {
        ok: false,
        error: "Webhook auto-registration requires a public APP_URL (not localhost).",
      };
    }

    if (authMethod === "client_credentials") {
      shopifyIntegration.clientId =
        body.clientId?.trim() || integration?.clientId;
      if (oauthExpiresIn != null) {
        shopifyIntegration = applyOAuthTokenCache(
          shopifyIntegration,
          accessToken,
          oauthExpiresIn,
        );
      }
      if (body.clientSecret?.trim()) {
        shopifyIntegration.clientSecretEncrypted = encryptSecret(
          body.clientSecret.trim(),
        );
      }
      shopifyIntegration.accessTokenEncrypted = undefined;
    } else {
      if (body.legacyAccessToken?.trim()) {
        shopifyIntegration.accessTokenEncrypted = encryptSecret(
          body.legacyAccessToken.trim(),
        );
      } else {
        shopifyIntegration.accessTokenEncrypted =
          integration?.accessTokenEncrypted;
      }
      shopifyIntegration.clientId = undefined;
      shopifyIntegration.clientSecretEncrypted = undefined;
      shopifyIntegration.oauthAccessTokenEncrypted = undefined;
      shopifyIntegration.oauthAccessTokenExpiresAt = undefined;
    }

    if (body.saveCredentials !== false) {
      await dataStore.saveShopifyConnection(scope.storeId,shopifyIntegration);
    }

    return jsonOk({
      ok: true,
      shopName: result.shopName,
      domain: result.domain,
      locations: result.locations,
      canReadPublications: result.canReadPublications,
      grantedScopes: result.grantedScopes,
      canWriteProducts: result.canWriteProducts,
      canReadLocations: result.canReadLocations,
      canReadInventory: result.canReadInventory,
      canReadOrders: result.canReadOrders,
      missingScopes: result.missingScopes,
      missingSoldDetectionScopes: result.missingSoldDetectionScopes,
      soldDetectionWebhookUrl: shopifySoldDetectionWebhookUrl(getAppBaseUrl()),
      webhookRegistration,
      shopify: toPublicShopifyIntegration(shopifyIntegration),
    });
  } catch (err) {
    if(err instanceof ShopifyDomainConflict)return jsonError('That Shopify domain is already connected to another shop.',409);
    const message =
      err instanceof ShopifyOAuthError
        ? err.message
        : err instanceof Error
          ? err.message
          : "Connection failed";
    try {
      const settings = await dataStore.getSettings(scope.storeId);
      if (settings.shopifyIntegration?.shopDomain===domain && body.saveCredentials!==false) {
        await dataStore.saveShopifyConnection(scope.storeId,{
            ...settings.shopifyIntegration,

            lastTestedAt: new Date().toISOString(),
            lastTestResult: "failed",
            lastTestError: message,
        });
      }
    } catch {
      /* ignore secondary failure */
    }
    return jsonError(message, 502);
  }
}
