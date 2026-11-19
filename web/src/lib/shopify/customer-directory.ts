import { storeDay } from "../reports/daily-reports";
import type { Customer } from "../types";
import { SHOPIFY_CURRENT_API_VERSION, ShopifyApiError, shopifyGraphql } from "./client";
import { SHOPIFY_CUSTOMER_PREFIX } from "./customer-id";
import type { ShopifyCreditConn } from "./store-credit";

/**
 * The store's Shopify customers, as the admin lists and the assistant read
 * them. Shopify is the customer list for a store that keeps store credit
 * there; the app's own accounts are only the people who signed up through it.
 */

const PAGE_SIZE = 250;
/** Enough for a shop's whole list; a store past it is told, never quietly cut. */
export const SHOPIFY_DIRECTORY_MAX = 20_000;
const DIRECTORY_TTL_MS = 10 * 60_000;

export { isShopifyCustomerId } from "./customer-id";

export type ShopifyDirectoryCustomer = Customer & {
  source: "shopify";
  ordersCount?: number;
  amountSpent?: number;
};

type CustomerNode = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  createdAt: string;
  updatedAt?: string | null;
  numberOfOrders?: string | number | null;
  amountSpent?: { amount: string } | null;
  defaultEmailAddress?: { emailAddress?: string | null } | null;
  defaultPhoneNumber?: { phoneNumber?: string | null } | null;
};

/** One Shopify customer in the app's customer shape. Shopify has no login here, so no auth fields. */
export function directoryCustomer(storeId: string, node: CustomerNode): ShopifyDirectoryCustomer {
  let firstName = node.firstName?.trim() ?? "";
  let lastName = node.lastName?.trim() ?? "";
  // Shopify often fills only one side, or neither, and puts the full name in
  // displayName. Without this, "Aiden Towery" with an empty first name searches
  // as "Towery" only, and typing "aiden" never finds them.
  const display = node.displayName?.trim() ?? "";
  if (display && (!firstName || !lastName)) {
    const [first, ...rest] = display.split(/\s+/);
    if (!firstName) firstName = first ?? "";
    if (!lastName) lastName = rest.join(" ");
  }
  const orders = Number(node.numberOfOrders);
  const spent = Number(node.amountSpent?.amount);
  return {
    id: node.id,
    role: "customer",
    firstName,
    lastName,
    email: node.defaultEmailAddress?.emailAddress?.trim() ?? "",
    phone: node.defaultPhoneNumber?.phoneNumber?.trim() ?? "",
    storeId,
    emailVerified: false,
    authProviders: [],
    createdAt: node.createdAt,
    updatedAt: node.updatedAt ?? node.createdAt,
    source: "shopify",
    ...(Number.isFinite(orders) ? { ordersCount: orders } : {}),
    ...(Number.isFinite(spent) ? { amountSpent: spent } : {}),
  };
}

const CUSTOMER_FIELDS = `id firstName lastName displayName createdAt updatedAt numberOfOrders
  amountSpent { amount } defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber }`;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Shopify answers a busy app with THROTTLED; waiting a moment and asking again is what it expects. */
async function gql<T>(conn: ShopifyCreditConn, query: string, variables?: Record<string, unknown>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await shopifyGraphql<T>(conn.shopDomain, conn.accessToken, query, variables, SHOPIFY_CURRENT_API_VERSION);
    } catch (err) {
      if (attempt < 5 && err instanceof ShopifyApiError && /throttl/i.test(err.message)) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
}

export async function fetchShopifyCustomerDirectory(conn: ShopifyCreditConn, storeId: string): Promise<{ customers: ShopifyDirectoryCustomer[]; complete: boolean }> {
  const customers: ShopifyDirectoryCustomer[] = [];
  let after: string | null = null;
  for (;;) {
    const data: { customers: { nodes: CustomerNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await gql(
      conn,
      `query CustomerDirectory($first: Int!, $after: String) {
        customers(first: $first, after: $after, sortKey: NAME) {
          nodes { ${CUSTOMER_FIELDS} }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { first: PAGE_SIZE, after },
    );
    customers.push(...data.customers.nodes.map((node) => directoryCustomer(storeId, node)));
    if (!data.customers.pageInfo.hasNextPage || !data.customers.pageInfo.endCursor) return { customers, complete: true };
    if (customers.length >= SHOPIFY_DIRECTORY_MAX) return { customers, complete: false };
    after = data.customers.pageInfo.endCursor;
  }
}

export async function fetchShopifyDirectoryCustomer(conn: ShopifyCreditConn, storeId: string, id: string): Promise<ShopifyDirectoryCustomer | null> {
  const data = await gql<{ customer: CustomerNode | null }>(
    conn,
    `query DirectoryCustomer($id: ID!) { customer(id: $id) { ${CUSTOMER_FIELDS} } }`,
    { id },
  );
  return data.customer ? directoryCustomer(storeId, data.customer) : null;
}

type Cached = { at: number; list: Promise<{ customers: ShopifyDirectoryCustomer[]; complete: boolean }> };
const cache = new Map<string, Cached>();

/** The whole list, read at most every ten minutes per store and shared by everyone asking. */
export function cachedShopifyCustomerDirectory(
  conn: ShopifyCreditConn,
  storeId: string,
  now: number = Date.now(),
): Promise<{ customers: ShopifyDirectoryCustomer[]; complete: boolean }> {
  const hit = cache.get(storeId);
  if (hit && now - hit.at < DIRECTORY_TTL_MS) return hit.list;
  const entry: Cached = { at: now, list: fetchShopifyCustomerDirectory(conn, storeId) };
  cache.set(storeId, entry);
  entry.list.catch(() => {
    if (cache.get(storeId) === entry) cache.delete(storeId);
  });
  return entry.list;
}

export function clearShopifyCustomerDirectoryCache(): void {
  cache.clear();
}

function foldPersonName(customer: { firstName?: string; lastName?: string }): string {
  return `${customer.firstName ?? ""} ${customer.lastName ?? ""}`
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The app's accounts plus the Shopify customers. An app account already linked
 * to a Shopify customer is left out: the Shopify entry stands for that person.
 * An app account whose full name matches exactly one Shopify customer is left
 * out the same way, so the list does not offer two people with one name.
 */
export function mergeCustomerLists<T extends Customer>(app: T[], shopify: ShopifyDirectoryCustomer[]): Array<T | ShopifyDirectoryCustomer> {
  const inShopify = new Set(shopify.map((c) => c.id));
  const byName = new Map<string, number>();
  for (const c of shopify) {
    const key = foldPersonName(c);
    if (!key.includes(" ")) continue;
    byName.set(key, (byName.get(key) ?? 0) + 1);
  }
  return [
    ...app.filter((c) => {
      if (c.shopifyCustomerId && inShopify.has(c.shopifyCustomerId)) return false;
      const key = foldPersonName(c);
      return !(key.includes(" ") && byName.get(key) === 1);
    }),
    ...shopify,
  ];
}

/** One line of a Shopify order, in the shape the app's sale records use. */
export type ShopifyOrderSale = {
  storeId: string;
  customerId: string;
  shopDay: string;
  quantity: number;
  unitPrice: number;
  productName: string;
  setName?: string;
};

type OrderNode = {
  processedAt: string;
  cancelledAt?: string | null;
  lineItems: {
    nodes: Array<{
      title: string;
      variantTitle?: string | null;
      currentQuantity: number;
      originalUnitPriceSet: { shopMoney: { amount: string } };
    }>;
  };
};

export function orderSales(storeId: string, customerId: string, orders: OrderNode[]): ShopifyOrderSale[] {
  const out: ShopifyOrderSale[] = [];
  for (const order of orders) {
    if (order.cancelledAt) continue;
    for (const line of order.lineItems.nodes) {
      if (!(line.currentQuantity > 0)) continue;
      const variant = line.variantTitle?.trim();
      out.push({
        storeId,
        customerId,
        shopDay: storeDay(order.processedAt),
        quantity: line.currentQuantity,
        unitPrice: Math.round(Number(line.originalUnitPriceSet.shopMoney.amount) * 100) / 100,
        productName: line.title,
        ...(variant && variant !== "Default Title" ? { setName: variant } : {}),
      });
    }
  }
  return out;
}

const ORDER_PAGE = 10;
const ORDER_PAGES_MAX = 20;

/** What a Shopify customer bought, newest first, inside the days given (both ends included). */
export async function fetchShopifyCustomerSales(
  conn: ShopifyCreditConn,
  storeId: string,
  customerId: string,
  opts: { fromDay?: string; toDay?: string } = {},
): Promise<ShopifyOrderSale[]> {
  const terms = [`customer_id:${customerId.slice(SHOPIFY_CUSTOMER_PREFIX.length)}`];
  if (opts.fromDay) terms.push(`processed_at:>=${opts.fromDay}`);
  if (opts.toDay) terms.push(`processed_at:<=${opts.toDay}T23:59:59`);
  const sales: ShopifyOrderSale[] = [];
  let after: string | null = null;
  for (let page = 0; page < ORDER_PAGES_MAX; page += 1) {
    const data: { orders: { nodes: OrderNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await gql(
      conn,
      `query CustomerOrders($query: String!, $first: Int!, $after: String) {
        orders(first: $first, after: $after, query: $query, sortKey: PROCESSED_AT, reverse: true) {
          nodes {
            processedAt
            cancelledAt
            lineItems(first: 30) {
              nodes { title variantTitle currentQuantity originalUnitPriceSet { shopMoney { amount } } }
            }
          }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { query: terms.join(" "), first: ORDER_PAGE, after },
    );
    sales.push(...orderSales(storeId, customerId, data.orders.nodes));
    if (!data.orders.pageInfo.hasNextPage || !data.orders.pageInfo.endCursor) break;
    after = data.orders.pageInfo.endCursor;
  }
  return sales;
}
