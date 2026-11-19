import {
  collectUserErrors,
  SHOPIFY_CURRENT_API_VERSION,
  ShopifyApiError,
  shopifyGraphql,
  type ShopifyGraphqlError,
} from "./client";
import { toE164Phone } from "./draft-orders";

export type ShopifyCreditConn = { shopDomain: string; accessToken: string };

/** Scopes the store credit calls need; a store missing any keeps the app's own ledger. */
export const SHOPIFY_STORE_CREDIT_SCOPES = [
  "read_customers",
  "read_store_credit_accounts",
  "read_store_credit_account_transactions",
  "write_store_credit_account_transactions",
] as const;

export function hasShopifyStoreCreditScopes(scopes: readonly string[] | undefined): boolean {
  const granted = new Set(scopes ?? []);
  return SHOPIFY_STORE_CREDIT_SCOPES.every((scope) => granted.has(scope));
}

export type ShopifyCreditCustomer = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
};

export type ShopifyCreditTransactionKind = "credit" | "debit" | "debit_revert" | "expiration" | "other";

export type ShopifyCreditTransaction = {
  kind: ShopifyCreditTransactionKind;
  /** Signed: a debit or an expiry is negative. */
  amount: number;
  createdAt: string;
};

export type ShopifyStoreCredit = {
  balance: number;
  currency: string;
  /** Newest first. */
  transactions: ShopifyCreditTransaction[];
  /** More transactions exist than were read. */
  more: boolean;
};

export const SHOPIFY_CREDIT_TRANSACTIONS_READ = 100;

function gql<T>(conn: ShopifyCreditConn, query: string, variables?: Record<string, unknown>) {
  return shopifyGraphql<T>(conn.shopDomain, conn.accessToken, query, variables, SHOPIFY_CURRENT_API_VERSION);
}

function throwOnUserErrors(payload: Record<string, unknown> | undefined) {
  const errors = collectUserErrors(payload);
  if (errors.length) throw new ShopifyApiError(errors.map((e) => e.message).join("; "), errors);
}

function money(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function searchValue(value: string): string {
  return `"${value.replace(/["\\]/g, "")}"`;
}

type CustomerNode = {
  id: string;
  displayName?: string | null;
  defaultEmailAddress?: { emailAddress?: string | null } | null;
  defaultPhoneNumber?: { phoneNumber?: string | null } | null;
};

const CUSTOMER_FIELDS = `id displayName defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber }`;

function toCustomer(node: CustomerNode): ShopifyCreditCustomer {
  return {
    id: node.id,
    name: node.displayName?.trim() || "Unnamed Shopify customer",
    email: node.defaultEmailAddress?.emailAddress ?? undefined,
    phone: node.defaultPhoneNumber?.phoneNumber ?? undefined,
  };
}

export async function searchShopifyCustomers(
  conn: ShopifyCreditConn,
  query: string,
  first = 10,
): Promise<ShopifyCreditCustomer[]> {
  const data = await gql<{ customers: { nodes: CustomerNode[] } }>(
    conn,
    `query CreditCustomers($query: String!, $first: Int!) {
      customers(first: $first, query: $query) { nodes { ${CUSTOMER_FIELDS} } }
    }`,
    { query, first },
  );
  return data.customers.nodes.map(toCustomer);
}

export async function getShopifyCustomer(
  conn: ShopifyCreditConn,
  id: string,
): Promise<ShopifyCreditCustomer | null> {
  const data = await gql<{ customer: CustomerNode | null }>(
    conn,
    `query CreditCustomer($id: ID!) { customer(id: $id) { ${CUSTOMER_FIELDS} } }`,
    { id },
  );
  return data.customer ? toCustomer(data.customer) : null;
}

/**
 * The Shopify customer with this email, else this phone. Only an exact, single
 * match counts: two customers sharing a phone is a question for staff.
 */
export async function findShopifyCustomerByContact(
  conn: ShopifyCreditConn,
  contact: { email?: string; phone?: string },
): Promise<ShopifyCreditCustomer | null> {
  const email = contact.email?.trim().toLowerCase();
  if (email) {
    const hits = await searchShopifyCustomers(conn, `email:${searchValue(email)}`, 2);
    const exact = hits.filter((hit) => hit.email?.trim().toLowerCase() === email);
    if (exact.length === 1) return exact[0]!;
  }
  const phone = toE164Phone(contact.phone);
  if (phone) {
    const hits = await searchShopifyCustomers(conn, `phone:${searchValue(phone)}`, 2);
    if (hits.length === 1) return hits[0]!;
  }
  return null;
}

function foldName(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * The one Shopify customer with this full name. Two people sharing a name is
 * never a match: staff must pick. Used when the app account's email or phone
 * does not reach Shopify (a store-made address, for example).
 */
export async function findShopifyCustomerByName(
  conn: ShopifyCreditConn,
  name: { firstName?: string; lastName?: string },
): Promise<ShopifyCreditCustomer | null> {
  const wanted = foldName(`${name.firstName ?? ""} ${name.lastName ?? ""}`);
  if (!wanted.includes(" ")) return null;
  const hits = await searchShopifyCustomers(conn, wanted, 10);
  const exact = hits.filter((hit) => foldName(hit.name) === wanted);
  return exact.length === 1 ? exact[0]! : null;
}

type TransactionNode = {
  __typename?: string;
  amount: { amount: string };
  createdAt: string;
};

type AccountNode = {
  id: string;
  balance: { amount: string; currencyCode: string };
  transactions: { nodes: TransactionNode[]; pageInfo: { hasNextPage: boolean } };
};

const KIND_BY_TYPENAME: Record<string, ShopifyCreditTransactionKind> = {
  StoreCreditAccountCreditTransaction: "credit",
  StoreCreditAccountDebitTransaction: "debit",
  StoreCreditAccountDebitRevertTransaction: "debit_revert",
  StoreCreditAccountExpirationTransaction: "expiration",
};

/** The account in the shop's currency; a customer holds at most one per currency. */
export function pickStoreCreditAccount(accounts: AccountNode[], shopCurrency: string): ShopifyStoreCredit {
  const account = accounts.find((a) => a.balance.currencyCode === shopCurrency);
  if (!account) return { balance: 0, currency: shopCurrency, transactions: [], more: false };
  return {
    balance: money(Number(account.balance.amount)),
    currency: account.balance.currencyCode,
    transactions: account.transactions.nodes.map((node) => ({
      kind: KIND_BY_TYPENAME[node.__typename ?? ""] ?? "other",
      amount: money(Number(node.amount.amount)),
      createdAt: node.createdAt,
    })),
    more: account.transactions.pageInfo.hasNextPage,
  };
}

export async function readShopifyStoreCredit(
  conn: ShopifyCreditConn,
  customerId: string,
): Promise<ShopifyStoreCredit> {
  const data = await gql<{
    shop: { currencyCode: string };
    customer: { storeCreditAccounts: { nodes: AccountNode[] } } | null;
  }>(
    conn,
    `query CustomerStoreCredit($id: ID!, $first: Int!) {
      shop { currencyCode }
      customer(id: $id) {
        storeCreditAccounts(first: 5) {
          nodes {
            id
            balance { amount currencyCode }
            transactions(first: $first, reverse: true) {
              nodes { __typename amount { amount } createdAt }
              pageInfo { hasNextPage }
            }
          }
        }
      }
    }`,
    { id: customerId, first: SHOPIFY_CREDIT_TRANSACTIONS_READ },
  );
  if (!data.customer) throw new ShopifyApiError("That Shopify customer no longer exists.");
  return pickStoreCreditAccount(data.customer.storeCreditAccounts.nodes, data.shop.currencyCode);
}

/**
 * Add (positive) or take back (negative) store credit. Returns the new balance.
 * Shopify refuses a debit larger than the balance.
 */
export async function adjustShopifyStoreCredit(
  conn: ShopifyCreditConn,
  customerId: string,
  amount: number,
): Promise<number> {
  const value = money(Math.abs(amount));
  if (value <= 0) throw new Error("Store credit change must not be zero.");
  const { shop } = await gql<{ shop: { currencyCode: string } }>(conn, `query { shop { currencyCode } }`);
  const moneyInput = { amount: value.toFixed(2), currencyCode: shop.currencyCode };

  type Payload = {
    storeCreditAccountTransaction: { account: { balance: { amount: string } } } | null;
    userErrors: ShopifyGraphqlError[];
  };
  if (amount > 0) {
    const data = await gql<{ storeCreditAccountCredit: Payload }>(
      conn,
      `mutation CreditStoreCredit($id: ID!, $creditInput: StoreCreditAccountCreditInput!) {
        storeCreditAccountCredit(id: $id, creditInput: $creditInput) {
          storeCreditAccountTransaction { account { balance { amount } } }
          userErrors { field message }
        }
      }`,
      { id: customerId, creditInput: { creditAmount: moneyInput } },
    );
    throwOnUserErrors(data.storeCreditAccountCredit);
    return money(Number(data.storeCreditAccountCredit.storeCreditAccountTransaction?.account.balance.amount ?? 0));
  }
  const data = await gql<{ storeCreditAccountDebit: Payload }>(
    conn,
    `mutation DebitStoreCredit($id: ID!, $debitInput: StoreCreditAccountDebitInput!) {
      storeCreditAccountDebit(id: $id, debitInput: $debitInput) {
        storeCreditAccountTransaction { account { balance { amount } } }
        userErrors { field message }
      }
    }`,
    { id: customerId, debitInput: { debitAmount: moneyInput } },
  );
  throwOnUserErrors(data.storeCreditAccountDebit);
  return money(Number(data.storeCreditAccountDebit.storeCreditAccountTransaction?.account.balance.amount ?? 0));
}
