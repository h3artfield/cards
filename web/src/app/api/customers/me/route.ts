import { normalizeCustomer } from "@/lib/auth/normalize-customer";
import { NextRequest } from "next/server";
import {
  customerCanViewOrderHistory,
  customerHomeStoreSummary,
  getCustomerSession,
  loadCustomer,
} from "@/lib/auth/customer-auth";
import { sanitizeCustomer } from "@/lib/auth/sanitize-customer";
import { resolveStoreCustomerSettings } from "@/lib/customer-auth-config";
import { jsonOk, jsonError, handleRouteError } from "@/lib/api-utils";
import { dataStore } from "@/lib/storage/data-store";

export async function GET(req: NextRequest) {
  try {
    const session = getCustomerSession(req);
    if (!session) {
      return jsonError("Unauthorized", 401);
    }

    const customer = await loadCustomer(session.customerId);
    if (!customer || customer.email !== session.email) {
      return jsonError("Unauthorized", 401);
    }

    let canViewOrderHistory = true;
    const storeSlug = req.nextUrl.searchParams.get("store")?.trim();
    if (storeSlug) {
      const store = await dataStore.getStoreBySlug(storeSlug);
      if (store) {
        const settings = resolveStoreCustomerSettings(store);
        canViewOrderHistory = customerCanViewOrderHistory(customer, settings.emailVerificationMode);
      }
    }

    return jsonOk({
      customer: sanitizeCustomer(customer),
      canViewOrderHistory,
      store: await customerHomeStoreSummary(customer),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = getCustomerSession(req);
    if (!session) return jsonError("Sign in to update your contact details.", 401);
    if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      return jsonError("Expected JSON.", 415);
    }
    const body = await req.json().catch(() => null);
    if (
      !body ||
      Object.keys(body).some((key) => !["firstName", "lastName", "phone"].includes(key)) ||
      [body.firstName, body.lastName, body.phone].some((value) => typeof value !== "string")
    ) {
      return jsonError("Only your name and phone can be edited here.");
    }
    const firstName = body.firstName.trim();
    const lastName = body.lastName.trim();
    const phone = body.phone.trim();
    if (
      !firstName ||
      firstName.length + lastName.length < 2 ||
      firstName.length > 80 ||
      lastName.length > 80 ||
      /[<>\r\n]/.test(firstName + lastName)
    )
      return jsonError("Enter your pickup name.");
    if (
      phone.length > 30 ||
      !/^\+?[0-9(). -]+$/.test(phone) ||
      !/^\d{10,15}$/.test(phone.replace(/\D/g, ""))
    ) {
      return jsonError("Enter a phone number with 10 to 15 digits, including the area code.");
    }
    const updated = await dataStore.updateCustomerContact(session.customerId, session.email, {
      firstName,
      lastName,
      phone,
    });
    if (!updated) return jsonError("Sign in again to save changes.", 401);
    return jsonOk({ customer: sanitizeCustomer(normalizeCustomer(updated)) });
  } catch (err) {
    return handleRouteError(err);
  }
}
