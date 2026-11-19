import { dataStore } from "../storage/data-store";
import {
  cachedShopifyCustomerDirectory,
  fetchShopifyDirectoryCustomer,
  isShopifyCustomerId,
  mergeCustomerLists,
} from "../shopify/customer-directory";
import { findOrCreateShopifyCustomer } from "../shopify/draft-orders";
import { resolveShopifyAccessTokenForStore } from "../shopify/resolve-access-token";
import {
  adjustShopifyStoreCredit,
  findShopifyCustomerByContact,
  findShopifyCustomerByName,
  getShopifyCustomer,
  hasShopifyStoreCreditScopes,
  readShopifyStoreCredit,
  type ShopifyCreditConn,
  type ShopifyCreditCustomer,
  type ShopifyCreditTransaction,
  type ShopifyStoreCredit,
} from "../shopify/store-credit";
import type { Customer, TradeCreditBalance, TradeCreditEntry } from "../types";
import {
  emptyTradeCreditBalance,
  getTradeCreditLedger,
  reverseTradeCreditForOrder,
  spendTradeCreditOnTicket,
  spentEntryId,
} from "./trade-credit-ledger";

/**
 * A store connected to Shopify with the store credit scopes keeps credit in
 * Shopify: balances are read from there and every issue, spend, and reversal
 * is written there. Other stores keep the app's own ledger.
 */
export type CustomerStoreCredit = {
  source: "shopify" | "app";
  balance: TradeCreditBalance;
  /** Oldest first, as the app ledger reads. */
  entries: TradeCreditEntry[];
  /** Shopify stores only. Null when no Shopify customer matches. */
  shopifyCustomer?: ShopifyCreditCustomer | null;
  linkedBy?: "match" | "staff";
  /** Shopify holds older entries than the ones listed. */
  more?: boolean;
};

function money(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Shopify did not answer";
}

export async function storeCreditConn(storeId: string): Promise<ShopifyCreditConn | null> {
  const settings = await dataStore.getSettings(storeId);
  const integration = settings.shopifyIntegration;
  if (!integration?.enabled || !integration.shopDomain || !hasShopifyStoreCreditScopes(integration.lastTestScopes)) {
    return null;
  }
  const { accessToken, settings: withToken } = await resolveShopifyAccessTokenForStore(storeId, settings);
  return { shopDomain: withToken.shopifyIntegration?.shopDomain ?? integration.shopDomain, accessToken };
}

const ENTRY_BY_KIND: Record<ShopifyCreditTransaction["kind"], { type: TradeCreditEntry["type"]; note: string }> = {
  credit: { type: "issued", note: "Credit added" },
  debit: { type: "spent", note: "Spent" },
  debit_revert: { type: "adjustment", note: "Spent credit returned" },
  expiration: { type: "adjustment", note: "Expired" },
  other: { type: "adjustment", note: "Adjustment" },
};

/** Shopify's account as the app's ledger shape. The balance is Shopify's own figure. */
export function shopifyCreditLedger(
  storeId: string,
  customerId: string,
  credit: ShopifyStoreCredit,
): { balance: TradeCreditBalance; entries: TradeCreditEntry[] } {
  const entries: TradeCreditEntry[] = [...credit.transactions]
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((tx, index) => ({
      id: `shopify-${index}-${tx.createdAt}`,
      storeId,
      customerId,
      type: ENTRY_BY_KIND[tx.kind].type,
      amount: tx.amount,
      note: ENTRY_BY_KIND[tx.kind].note,
      createdAt: tx.createdAt,
    }));
  const issued = entries.reduce((sum, e) => (e.amount > 0 ? sum + e.amount : sum), 0);
  const spent = entries.reduce((sum, e) => (e.amount < 0 ? sum - e.amount : sum), 0);
  return {
    balance: {
      storeId,
      customerId,
      balance: credit.balance,
      issued: money(issued),
      spent: money(spent),
      entryCount: entries.length,
      lastEntryAt: entries[entries.length - 1]?.createdAt,
    },
    entries,
  };
}

/**
 * The customer's Shopify customer: the saved link while Shopify still has it,
 * else a match on email or phone. A staff link is never replaced by a match.
 * `create` makes a Shopify customer when nothing matches, so issued credit has a home.
 */
export async function linkShopifyCustomer(
  conn: ShopifyCreditConn,
  customer: Customer,
  opts: { create?: boolean } = {},
): Promise<ShopifyCreditCustomer | null> {
  if (customer.shopifyCustomerId) {
    const linked = await getShopifyCustomer(conn, customer.shopifyCustomerId);
    if (linked) return linked;
    if (customer.shopifyCustomerLinkedBy === "staff") return null;
  }
  let found =
    (await findShopifyCustomerByContact(conn, { email: customer.email, phone: customer.phone })) ??
    (await findShopifyCustomerByName(conn, customer));
  if (!found && opts.create) {
    const id = await findOrCreateShopifyCustomer(conn, {
      firstName: customer.firstName,
      lastName: customer.lastName,
      email: customer.email,
      phone: customer.phone,
    });
    found = (await getShopifyCustomer(conn, id)) ?? { id, name: `${customer.firstName} ${customer.lastName}`.trim() };
  }
  if (found && found.id !== customer.shopifyCustomerId) {
    await dataStore.upsertCustomer({
      ...customer,
      shopifyCustomerId: found.id,
      shopifyCustomerLinkedBy: "match",
      updatedAt: new Date().toISOString(),
    });
  }
  return found;
}

/**
 * The Shopify customer behind an id the admin lists hold: a Shopify customer
 * id is that customer; an app account is its linked or matched one.
 */
async function shopifyCustomerFor(
  conn: ShopifyCreditConn,
  customerId: string,
): Promise<{ shopifyCustomer: ShopifyCreditCustomer | null; customer: Customer | null }> {
  if (isShopifyCustomerId(customerId)) return { shopifyCustomer: await getShopifyCustomer(conn, customerId), customer: null };
  const customer = await dataStore.getCustomer(customerId);
  return { shopifyCustomer: customer ? await linkShopifyCustomer(conn, customer) : null, customer };
}

export async function getCustomerStoreCredit(storeId: string, customerId: string): Promise<CustomerStoreCredit> {
  const conn = await storeCreditConn(storeId);
  if (!conn) return { source: "app", ...(await getTradeCreditLedger(storeId, customerId)) };

  const { shopifyCustomer, customer } = await shopifyCustomerFor(conn, customerId);
  if (!shopifyCustomer) {
    return { source: "shopify", balance: emptyTradeCreditBalance(storeId, customerId), entries: [], shopifyCustomer: null };
  }
  const credit = await readShopifyStoreCredit(conn, shopifyCustomer.id);
  return {
    source: "shopify",
    ...shopifyCreditLedger(storeId, customerId, credit),
    shopifyCustomer,
    ...(customer
      ? { linkedBy: customer.shopifyCustomerId === shopifyCustomer.id ? (customer.shopifyCustomerLinkedBy ?? "match") : "match" }
      : {}),
    more: credit.more,
  };
}

/**
 * The customer lists the admin shows: the app's accounts, plus every Shopify
 * customer when the store keeps credit in Shopify. `complete` is false when
 * Shopify could not be read in full; the app's accounts are still there.
 */
export async function storeCustomerList(storeId: string): Promise<{ customers: Customer[]; shopify: boolean; complete: boolean }> {
  const app = await dataStore.getCustomers(storeId);
  let conn: ShopifyCreditConn | null = null;
  try {
    conn = await storeCreditConn(storeId);
  } catch {
    return { customers: app, shopify: true, complete: false };
  }
  if (!conn) return { customers: app, shopify: false, complete: true };
  try {
    const directory = await cachedShopifyCustomerDirectory(conn, storeId);
    return { customers: mergeCustomerLists(app, directory.customers), shopify: true, complete: directory.complete };
  } catch {
    return { customers: app, shopify: true, complete: false };
  }
}

/** One customer from either list, for the checks that a picked id belongs to this store. */
export async function getStoreCustomer(storeId: string, customerId: string): Promise<Customer | null> {
  if (!isShopifyCustomerId(customerId)) return dataStore.getCustomer(customerId);
  const conn = await storeCreditConn(storeId);
  if (!conn) return null;
  const directory = await cachedShopifyCustomerDirectory(conn, storeId).catch(() => null);
  return directory?.customers.find((c) => c.id === customerId) ?? (await fetchShopifyDirectoryCustomer(conn, storeId, customerId));
}

/** App accounts that stand for this Shopify customer: linked to it, or with its email. */
export async function appAccountsFor(storeId: string, shopifyCustomerId: string): Promise<Customer[]> {
  const shopifyCustomer = await getStoreCustomer(storeId, shopifyCustomerId);
  if (!shopifyCustomer) return [];
  const email = shopifyCustomer.email.trim().toLowerCase();
  return (await dataStore.getCustomers(storeId)).filter(
    (c) => c.shopifyCustomerId === shopifyCustomerId || (!c.shopifyCustomerId && email && c.email.trim().toLowerCase() === email),
  );
}

export async function getCustomerStoreCreditBalance(storeId: string, customerId: string): Promise<number> {
  return (await getCustomerStoreCredit(storeId, customerId)).balance.balance;
}

/**
 * Add a trade buy's credit to the customer's Shopify store credit. The app
 * entry is already saved; it records whether Shopify got it, so a retry never
 * adds it twice. Returns a warning for staff when Shopify could not be updated.
 */
export async function sendIssuedCreditToShopify(storeId: string, entry: TradeCreditEntry): Promise<{ warning?: string }> {
  if (entry.shopify?.status === "sent") return {};
  let conn: ShopifyCreditConn | null;
  try {
    conn = await storeCreditConn(storeId);
  } catch (err) {
    return failIssued(entry, errorText(err));
  }
  if (!conn) return {};
  try {
    const customer = await dataStore.getCustomer(entry.customerId);
    if (!customer) throw new Error("The customer's account was not found");
    const shopifyCustomer = await linkShopifyCustomer(conn, customer, { create: true });
    if (!shopifyCustomer) throw new Error("The Shopify customer picked for this customer no longer exists");
    await adjustShopifyStoreCredit(conn, shopifyCustomer.id, entry.amount);
    await dataStore.saveTradeCreditEntry({
      ...entry,
      shopify: { status: "sent", at: new Date().toISOString(), customerId: shopifyCustomer.id },
    });
    return {};
  } catch (err) {
    return failIssued(entry, errorText(err));
  }
}

async function failIssued(entry: TradeCreditEntry, error: string): Promise<{ warning: string }> {
  await dataStore.saveTradeCreditEntry({ ...entry, shopify: { status: "failed", at: new Date().toISOString(), error } });
  return {
    warning: `$${entry.amount.toFixed(2)} of store credit was not added in Shopify (${error}). Add it to the customer in Shopify by hand.`,
  };
}

/**
 * Reopening a trade order takes its credit back, in Shopify too when the
 * credit went there. Shopify refuses to go below zero, so credit the customer
 * already spent comes back as a warning for staff.
 */
export async function reverseStoreCreditForOrder(args: {
  orderId: string;
  storeId: string;
  note?: string;
}): Promise<{ reversals: TradeCreditEntry[]; warnings: string[] }> {
  const reversals = await reverseTradeCreditForOrder(args);
  const issued = new Map(
    (await dataStore.getTradeCreditEntriesByOrder(args.orderId))
      .filter((e) => e.type === "issued" && e.shopify?.status === "sent" && e.transactionId)
      .map((e) => [e.transactionId!, e]),
  );
  const toSend = reversals.filter((r) => r.transactionId && issued.has(r.transactionId));
  if (!toSend.length) return { reversals, warnings: [] };

  const warnings: string[] = [];
  let conn: ShopifyCreditConn | null = null;
  try {
    conn = await storeCreditConn(args.storeId);
  } catch (err) {
    warnings.push(errorText(err));
  }
  for (const reversal of toSend) {
    const shopifyCustomerId = issued.get(reversal.transactionId!)!.shopify!.customerId;
    const amount = Math.abs(reversal.amount);
    try {
      if (!conn || !shopifyCustomerId) throw new Error("Shopify is not connected");
      await adjustShopifyStoreCredit(conn, shopifyCustomerId, -amount);
      await dataStore.saveTradeCreditEntry({
        ...reversal,
        shopify: { status: "sent", at: new Date().toISOString(), customerId: shopifyCustomerId },
      });
    } catch (err) {
      const error = errorText(err);
      await dataStore.saveTradeCreditEntry({
        ...reversal,
        shopify: { status: "failed", at: new Date().toISOString(), customerId: shopifyCustomerId, error },
      });
      warnings.push(
        `$${amount.toFixed(2)} of store credit could not be taken back in Shopify (${error}). Adjust the customer in Shopify by hand.`,
      );
    }
  }
  return { reversals, warnings };
}

/** Spend credit on an in-store ticket: from Shopify when the store keeps credit there. */
export async function spendStoreCreditOnTicket(args: {
  storeId: string;
  customerId: string;
  ticketId: string;
  ticketNumber?: string;
  amount: number;
}): Promise<
  | { ok: true; entry: TradeCreditEntry | null; applied: number }
  | { ok: false; error: string; balance: number }
> {
  const conn = await storeCreditConn(args.storeId);
  if (!conn) return spendTradeCreditOnTicket(args);

  const amount = money(args.amount);
  if (amount <= 0) return { ok: true, entry: null, applied: 0 };
  const id = spentEntryId(args.ticketId);
  const existing = await dataStore.getTradeCreditEntry(id);
  if (existing?.shopify?.status === "sent") return { ok: true, entry: existing, applied: Math.abs(existing.amount) };

  const { shopifyCustomer } = await shopifyCustomerFor(conn, args.customerId);
  if (!shopifyCustomer) {
    return {
      ok: false,
      error: "No Shopify customer matches this customer, so their store credit can't be used. Link them in Reports → Customers.",
      balance: 0,
    };
  }
  try {
    await adjustShopifyStoreCredit(conn, shopifyCustomer.id, -amount);
  } catch (err) {
    const balance = await readShopifyStoreCredit(conn, shopifyCustomer.id).then((c) => c.balance, () => 0);
    return { ok: false, error: `Shopify would not take $${amount.toFixed(2)} of store credit: ${errorText(err)}`, balance };
  }
  const entry: TradeCreditEntry = {
    id,
    storeId: args.storeId,
    customerId: args.customerId,
    type: "spent",
    amount: money(-amount),
    ticketId: args.ticketId,
    note: args.ticketNumber ? `Ticket ${args.ticketNumber}` : undefined,
    createdAt: new Date().toISOString(),
    shopify: { status: "sent", at: new Date().toISOString(), customerId: shopifyCustomer.id },
  };
  await dataStore.saveTradeCreditEntry(entry);
  return { ok: true, entry, applied: amount };
}
