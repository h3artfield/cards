import { createSaleRecordStore } from "@/lib/inventory/sale-records";
import type { CustomerSources } from "@/lib/shop-assistant/customer-lookups";
import { dataStore } from "@/lib/storage/data-store";
import { getCustomerStoreCredit } from "@/lib/trade-credit/shopify-credit";

const sales = createSaleRecordStore();

/**
 * Where one customer's records are read from. Used by the customer route and,
 * when the owner allows figures to go to the model, by the conversation.
 * `runCustomerLookup` checks the store before any of the last four is called.
 */
export const customerSources: CustomerSources = {
  getCustomer: async (customerId) => {
    const customer = await dataStore.getCustomer(customerId);
    return customer ? { id: customer.id, storeId: customer.storeId } : null;
  },
  // The same call the Customer report's route makes, so the balance matches it to the cent.
  getLedger: async (storeId, customerId) => {
    const { balance, entries } = await getCustomerStoreCredit(storeId, customerId);
    return { balance, entries };
  },
  salesForCustomer: async (storeId, customerId, opts) =>
    (await sales.listForCustomer(storeId, customerId, opts)) as unknown as Array<Record<string, unknown>>,
  ordersForCustomer: (customerId) => dataStore.getOrdersByCustomer(customerId),
  // The cards the store bought, not every card scanned: the newest completion's transaction holds that count.
  // A reopened order keeps its old transaction, so only the newest cash or trade one is the current completion.
  cardCountForOrder: async (orderId) => {
    const latest = (await dataStore.getTransactionsByOrder(orderId)).find((tx) => tx.type === "cash" || tx.type === "trade");
    return latest?.cardCount ?? 0;
  },
};
