import { createSaleRecordStore } from "@/lib/inventory/sale-records";
import type { CustomerSources } from "@/lib/shop-assistant/customer-lookups";
import { fetchShopifyCustomerSales, isShopifyCustomerId } from "@/lib/shopify/customer-directory";
import { dataStore } from "@/lib/storage/data-store";
import { appAccountsFor, getCustomerStoreCredit, getStoreCustomer, storeCreditConn } from "@/lib/trade-credit/shopify-credit";

const sales = createSaleRecordStore();

/**
 * Where one customer's records are read from. Used by the customer route and,
 * when the owner allows figures to go to the model, by the conversation.
 * `runCustomerLookup` checks the store before any of the last four is called.
 *
 * A Shopify customer's purchases are its Shopify orders, which already hold
 * the Register's sales; its buybacks are those of the app accounts that stand
 * for it, given its id so the lookup's checks hold.
 */
export const customerSources: CustomerSources = {
  getCustomer: async (customerId, storeId) => {
    const customer = await getStoreCustomer(storeId, customerId);
    return customer ? { id: customer.id, storeId: customer.storeId } : null;
  },
  // The same call the Customer report's route makes, so the balance matches it to the cent.
  getLedger: async (storeId, customerId) => {
    const { balance, entries } = await getCustomerStoreCredit(storeId, customerId);
    return { balance, entries };
  },
  salesForCustomer: async (storeId, customerId, opts) => {
    if (!isShopifyCustomerId(customerId)) {
      return (await sales.listForCustomer(storeId, customerId, opts)) as unknown as Array<Record<string, unknown>>;
    }
    const conn = await storeCreditConn(storeId);
    if (!conn) return null;
    return (await fetchShopifyCustomerSales(conn, storeId, customerId, opts)) as unknown as Array<Record<string, unknown>>;
  },
  ordersForCustomer: async (customerId, storeId) => {
    if (!isShopifyCustomerId(customerId)) return dataStore.getOrdersByCustomer(customerId);
    const accounts = await appAccountsFor(storeId, customerId);
    const orders = await Promise.all(accounts.map((account) => dataStore.getOrdersByCustomer(account.id)));
    return orders.flat().map((order) => ({ ...order, customerId }));
  },
  // The cards the store bought, not every card scanned: the newest completion's transaction holds that count.
  // A reopened order keeps its old transaction, so only the newest cash or trade one is the current completion.
  cardCountForOrder: async (orderId) => {
    const latest = (await dataStore.getTransactionsByOrder(orderId)).find((tx) => tx.type === "cash" || tx.type === "trade");
    return latest?.cardCount ?? 0;
  },
};
