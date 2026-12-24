import {campaignCode} from "../sales-campaign";
import { v4 as uuidv4 } from "uuid";
import { createAdminSessionToken, adminSessionCookieHeader } from "@/lib/auth/admin-session";
import { hashCustomerPassword, validateCustomerPassword } from "@/lib/auth/customer-password";
import { resumeCheckout } from "./signup-checkout";
import {
  getAppBaseUrl,
  getStripeStorePriceId,
  stripeConfigured,
  STRIPE_BILLING_CONTACT_EMAIL,
  SUPPORT_CONTACT_EMAIL,
} from "@/lib/stripe/config";
import { getStripe } from "@/lib/stripe/client";
import { DEFAULT_STORE_SETTINGS } from "@/lib/constants";
import { dataStore } from "@/lib/storage/data-store";
import { normalizeStoreSlug } from "@/lib/store-slug";
import type { AdminSession, StoreSettings } from "@/lib/types";

export class SignupConflict extends Error {}
export class SignupInputError extends Error {}
export class SignupPending extends Error {}

export type StoreSignupInput = {
  storeName: string;
  ownerName: string;
  email: string;
  phone: string;
  address: string;
  website?: string;
  password: string;
  storeSlug?: string;
  campaign?:string;
};

export async function createStoreSignupCheckout(
  input: StoreSignupInput,
): Promise<{ checkoutUrl: string; storeId: string; ownerId: string; email: string }> {
  if (!stripeConfigured()) {
    throw new Error(`Billing is not configured yet. Contact ${SUPPORT_CONTACT_EMAIL}.`);
  }

  const storeName = input.storeName.trim();
  const ownerName = input.ownerName.trim();
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim();
  const address = input.address.trim();
  const website = input.website?.trim() || undefined;
  const password = input.password;
  const storeSlug = normalizeStoreSlug(input.storeSlug, storeName);

  if (!storeName) throw new SignupInputError("Store name is required");
  if (!ownerName) throw new SignupInputError("Contact name is required");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new SignupInputError("Enter a valid email address.");
  if (!phone) throw new SignupInputError("Phone is required");
  if (!address) throw new SignupInputError("Store address is required");
  const passwordError = validateCustomerPassword(password);
  if (passwordError) throw new SignupInputError(passwordError);

  const conflict =
    "This email or store URL is already in use. If you started signup, log in to resume billing.";
  const [existingSlug, existingOwner] = await Promise.all([
    dataStore.getStoreBySlug(storeSlug, { includeDrafts: true }),
    dataStore.getAdminUserByEmail(email),
  ]);
  if (existingSlug || existingOwner) throw new SignupConflict(conflict);
  const storeId = uuidv4();
  const ownerId = uuidv4();
  const now = new Date().toISOString();
  const store: StoreSettings = {
    ...DEFAULT_STORE_SETTINGS,
    id: storeId,
    storeName,
    storeSlug,
    ownerEmail: email,
    ownerName,
    phone,
    address,
    ...(website ? { website } : {}),
    signupPending: true,
    ...(campaignCode(input.campaign)?{signupCampaign:campaignCode(input.campaign)}:{}),
    subscription: {
      provider: "stripe",
      status: "incomplete",
      updatedAt: now,
    },
  };

  const created = await dataStore.createSignupDraft(store, {
    id: ownerId,
    email,
    passwordHash: await hashCustomerPassword(password),
    role: "store",
    storeId,
    createdAt: now,
    updatedAt: now,
  });
  if (!created) throw new SignupConflict(conflict);

  try {
    const checkoutUrl = await createBillingCheckoutForStore(storeId);
    return { checkoutUrl, storeId, ownerId, email };
  } catch {
    // Billing can be resumed only after the owner authenticates.
    throw new SignupPending("Your store is saved privately. Log in and open Billing to continue.");
  }
}

export async function createBillingCheckoutForStore(storeId: string): Promise<string> {
  if (!stripeConfigured()) throw new Error("Billing is not configured.");
  const store = await dataStore.getStore(storeId);
  if (!store) throw new Error("Store not found");
  return resumeCheckout(
    getStripe(),
    store,
    getStripeStorePriceId()!,
    getAppBaseUrl(),
    STRIPE_BILLING_CONTACT_EMAIL,
    (customerId) => dataStore.saveSignupCustomer(storeId, customerId),
  );
}

export async function createBillingPortalForStore(storeId: string): Promise<string> {
  const store = await dataStore.getStore(storeId);
  if (!store?.subscription?.stripeCustomerId) {
    throw new Error("No billing account found for this store");
  }

  const stripe = getStripe();
  const baseUrl = getAppBaseUrl();
  const session = await stripe.billingPortal.sessions.create({
    customer: store.subscription.stripeCustomerId,
    return_url: `${baseUrl}/billing`,
  });
  return session.url;
}

export function createStoreOwnerSession(storeId: string, userId: string, email: string): string {
  const session: AdminSession = {
    userId,
    email,
    role: "store",
    storeId,
    activeStoreId: storeId,
  };
  return createAdminSessionToken(session);
}

export function attachSessionCookie(response: Response, token: string): Response {
  response.headers.set("Set-Cookie", adminSessionCookieHeader(token));
  return response;
}
