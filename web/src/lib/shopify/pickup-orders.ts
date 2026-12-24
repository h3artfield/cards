import {
  collectUserErrors,
  SHOPIFY_CURRENT_API_VERSION,
  ShopifyApiError,
  shopifyGraphql,
  type ShopifyGraphqlError,
} from "./client";
import { createPickupDraftOrder, deleteDraftOrder, getDraftOrderState, replaceDraftOrderLines } from "./draft-orders";

type Conn = { shopDomain: string; accessToken: string };

function gql<T>(conn: Conn, query: string, variables?: Record<string, unknown>) {
  return shopifyGraphql<T>(
    conn.shopDomain,
    conn.accessToken,
    query,
    variables,
    SHOPIFY_CURRENT_API_VERSION,
  );
}

function throwOnUserErrors(payload: Record<string, unknown> | undefined) {
  const errors = collectUserErrors(payload);
  if (errors.length) {
    throw new ShopifyApiError(errors.map((e) => e.message).join("; "), errors);
  }
}

export type CreatedPickupOrder = {
  /** Shopify Order GID (preferred) or draft GID when still on the invoice path. */
  id: string;
  name: string;
  kind: "order" | "draft";
  statusPageUrl?: string;
  draftOrderId?: string;
  invoiceUrl?: string;
};

/**
 * Complete a pickup draft as a payment-pending Order (Orders → Unfulfilled).
 * Prefer this over `orderCreate`: that mutation needs `write_orders` + offline
 * tokens, which our client-credentials app token often lacks.
 */
async function completeDraftAsPendingOrder(
  conn: Conn,
  draft: { id: string; name: string; invoiceUrl?: string },
): Promise<CreatedPickupOrder | null> {
  const data = await gql<{
    draftOrderComplete: {
      draftOrder: {
        order: {
          id: string;
          name: string;
          statusPageUrl?: string | null;
        } | null;
      } | null;
      userErrors: ShopifyGraphqlError[];
    };
  }>(
    conn,
    `mutation CompletePickupDraftPending($id: ID!) {
      draftOrderComplete(id: $id, paymentPending: true) {
        draftOrder {
          order { id name statusPageUrl }
        }
        userErrors { field message }
      }
    }`,
    { id: draft.id },
  );
  const order = data.draftOrderComplete.draftOrder?.order;
  // An explicit rejection leaves our new draft holding stock for a week.
  // Never discard it on a timeout or ambiguous response.
  if (!order?.id && data.draftOrderComplete.userErrors?.length) {
    try {
      await deleteDraftOrder(conn, draft.id);
    } catch {
      throw new ShopifyApiError(
        "Pickup was declined, but the draft may still hold stock. Ask staff to check " + draft.name + " before trying again.",
      );
    }
  }
  throwOnUserErrors(data.draftOrderComplete as unknown as Record<string, unknown>);
  if (!order?.id) return null;
  return {
    id: order.id,
    name: order.name,
    kind: "order",
    statusPageUrl: order.statusPageUrl ?? undefined,
    draftOrderId: draft.id,
    invoiceUrl: order.statusPageUrl || draft.invoiceUrl,
  };
}

/**
 * Places a real Shopify order — payment pending, unfulfilled — for pay-in-store
 * pickup. Uses draft → complete (write_draft_orders) so we don't need write_orders.
 */
export async function createPendingPickupOrder(
  conn: Conn,
  input: {
    customerId?: string;
    email?: string;
    phone?: string;
    lines: Array<{ variantId: string; quantity: number; unitPrice?: number }>;
    reserveUntil: string;
    note: string;
    tags: string[];
  },
): Promise<CreatedPickupOrder> {
  void input.phone; // customer phone lives on the Shopify customer / note
  const draft = await createPickupDraftOrder(conn, {
    customerId: input.customerId,
    email: input.email,
    lines: input.lines,
    reserveUntil: input.reserveUntil,
    note: input.note,
    tags: input.tags,
    pickupShippingTitle: "In-store pickup",
  });

  const completed = await completeDraftAsPendingOrder(conn, draft);
  if (completed) return completed;

  // Should be rare — completing always returns an order when successful.
  throw new ShopifyApiError(
    "Shopify completed the pickup draft but did not return an order",
  );
}

/**
 * Pay-online pickup needs a Shopify invoice URL (a cart permalink can't force
 * free in-store pickup). Leave the draft open and send the shopper to that
 * invoice. Completing it first replaces the payment link with the order status
 * page, which is the Shopify customer account on shopify.com.
 */
export async function createPayOnlinePickupOrder(
  conn: Conn,
  input: {
    email?: string;
    lines: Array<{ variantId: string; quantity: number; unitPrice?: number }>;
    reserveUntil: string;
    note: string;
    tags: string[];
  },
): Promise<CreatedPickupOrder> {
  const draft = await createPickupDraftOrder(conn, {
    email: input.email,
    lines: input.lines,
    reserveUntil: input.reserveUntil,
    note: input.note,
    tags: input.tags,
    pickupShippingTitle: "In-store pickup",
  });
  if (!draft.invoiceUrl) {
    throw new ShopifyApiError("Shopify did not return a checkout link");
  }

  return {
    id: draft.id,
    name: draft.name,
    kind: "draft",
    draftOrderId: draft.id,
    invoiceUrl: draft.invoiceUrl,
  };
}

export type PickupOrderState = {
  status: "OPEN" | "PAID" | "CANCELLED" | "MISSING";
  order?: {
    id: string;
    name: string;
    lineItems: Array<{
      id: string;
      quantity: number;
      sku?: string | null;
      variantId?: string | null;
      price?: string | null;
    }>;
  };
};

export async function getPickupOrderState(
  conn: Conn,
  orderId: string,
): Promise<PickupOrderState> {
  const data = await gql<{
    order: {
      id: string;
      name: string;
      cancelledAt: string | null;
      fullyPaid: boolean;
      displayFinancialStatus: string | null;
      lineItems: {
        nodes: Array<{
          id: string;
          quantity: number;
          sku: string | null;
          variant: { id: string } | null;
          originalUnitPriceSet: { shopMoney: { amount: string } } | null;
        }>;
      };
    } | null;
  }>(
    conn,
    `query PickupOrderState($id: ID!) {
      order(id: $id) {
        id
        name
        cancelledAt
        fullyPaid
        displayFinancialStatus
        lineItems(first: 100) {
          nodes {
            id
            quantity
            sku
            variant { id }
            originalUnitPriceSet { shopMoney { amount } }
          }
        }
      }
    }`,
    { id: orderId },
  );

  const order = data.order;
  if (!order) return { status: "MISSING" };
  if (order.cancelledAt) return { status: "CANCELLED" };
  const paid =
    order.fullyPaid ||
    order.displayFinancialStatus === "PAID" ||
    order.displayFinancialStatus === "PARTIALLY_PAID";
  return {
    status: paid ? "PAID" : "OPEN",
    order: {
      id: order.id,
      name: order.name,
      lineItems: order.lineItems.nodes.map((n) => ({
        id: n.id,
        quantity: n.quantity,
        sku: n.sku,
        variantId: n.variant?.id ?? null,
        price: n.originalUnitPriceSet?.shopMoney.amount ?? null,
      })),
    },
  };
}

export async function cancelPickupShopifyOrder(
  conn: Conn,
  orderId: string,
): Promise<void> {
  const data = await gql<{
    orderCancel: {
      orderCancelUserErrors: Array<{ field?: string[] | null; message: string }>;
    };
  }>(
    conn,
    `mutation CancelPickupOrder($orderId: ID!) {
      orderCancel(orderId: $orderId, reason: CUSTOMER, restock: true, notifyCustomer: false) {
        orderCancelUserErrors { field message }
      }
    }`,
    { orderId },
  );
  const errors = data.orderCancel.orderCancelUserErrors ?? [];
  if (errors.length) {
    throw new ShopifyApiError(
      errors.map((e) => e.message).join("; "),
      errors.map((e) => ({ message: e.message, field: e.field ?? undefined })),
    );
  }
}

function variantNum(id: string | null | undefined): string {
  return (id ?? "").match(/(\d+)$/)?.[1] ?? "";
}

/**
 * Takes one copy of a card off a pickup's Shopify order or draft.
 * A paid order is refunded for that copy. An unpaid order is edited.
 * The rest of the order stays.
 */
export async function removeOnePickupCopyOnShopify(
  conn: Conn,
  input: {
    shopifyOrderId?: string;
    draftOrderId: string;
    variantId: string;
    remaining: Array<{ variantId: string; quantity: number; unitPrice?: number }>;
  },
): Promise<void> {
  const orderGid =
    input.shopifyOrderId && input.shopifyOrderId.includes("/Order/") ? input.shopifyOrderId : null;

  if (!orderGid && input.draftOrderId) {
    const draft = await getDraftOrderState(conn, input.draftOrderId);
    if (draft.status === "MISSING") return;
    if (draft.status === "COMPLETED" && draft.order?.id) {
      await removeOneOrderCopy(conn, draft.order.id, input.variantId);
      return;
    }
    if (draft.status !== "COMPLETED") {
      await replaceDraftOrderLines(conn, input.draftOrderId, input.remaining);
    }
    return;
  }

  if (orderGid) await removeOneOrderCopy(conn, orderGid, input.variantId);
}

async function removeOneOrderCopy(conn: Conn, orderId: string, variantId: string): Promise<void> {
  const state = await getPickupOrderState(conn, orderId);
  if (state.status === "MISSING" || state.status === "CANCELLED") return;
  const match = state.order?.lineItems.find((line) => variantNum(line.variantId) === variantNum(variantId));
  if (!match) return;
  if (state.status === "PAID") {
    await refundPickupLine(conn, orderId, match.id, 1);
    return;
  }
  await editOrderLineQuantity(conn, orderId, variantId, Math.max(0, match.quantity - 1));
}

async function editOrderLineQuantity(
  conn: Conn,
  orderId: string,
  variantId: string,
  quantity: number,
): Promise<void> {
  const began = await gql<{
    orderEditBegin: {
      calculatedOrder: {
        id: string;
        lineItems: { nodes: Array<{ id: string; quantity: number; variant: { id: string } | null }> };
      } | null;
      userErrors: ShopifyGraphqlError[];
    };
  }>(
    conn,
    `mutation BeginPickupEdit($id: ID!) {
      orderEditBegin(id: $id) {
        calculatedOrder {
          id
          lineItems(first: 100) {
            nodes { id quantity variant { id } }
          }
        }
        userErrors { field message }
      }
    }`,
    { id: orderId },
  );
  throwOnUserErrors(began.orderEditBegin as unknown as Record<string, unknown>);
  const calculated = began.orderEditBegin.calculatedOrder;
  if (!calculated) throw new ShopifyApiError("Shopify did not open the order for editing");
  const line = calculated.lineItems.nodes.find((node) => variantNum(node.variant?.id) === variantNum(variantId));
  if (!line) return;
  const edited = await gql<{
    orderEditSetQuantity: { userErrors: ShopifyGraphqlError[] };
  }>(
    conn,
    `mutation SetPickupLineQty($id: ID!, $lineItemId: ID!, $quantity: Int!) {
      orderEditSetQuantity(id: $id, lineItemId: $lineItemId, quantity: $quantity, restock: true) {
        userErrors { field message }
      }
    }`,
    { id: calculated.id, lineItemId: line.id, quantity },
  );
  throwOnUserErrors(edited.orderEditSetQuantity as unknown as Record<string, unknown>);
  const committed = await gql<{
    orderEditCommit: { userErrors: ShopifyGraphqlError[] };
  }>(
    conn,
    `mutation CommitPickupEdit($id: ID!) {
      orderEditCommit(id: $id, notifyCustomer: false, staffNote: "Card missing at the counter") {
        userErrors { field message }
      }
    }`,
    { id: calculated.id },
  );
  throwOnUserErrors(committed.orderEditCommit as unknown as Record<string, unknown>);
}

async function refundPickupLine(conn: Conn, orderId: string, lineItemId: string, quantity: number): Promise<void> {
  const suggested = await gql<{
    order: {
      suggestedRefund: {
        suggestedTransactions: Array<{
          gateway: string | null;
          parentTransaction: { id: string } | null;
          amountSet: { shopMoney: { amount: string } };
        }>;
      } | null;
    } | null;
  }>(
    conn,
    `query PickupRefundQuote($id: ID!, $lineItemId: ID!, $quantity: Int!) {
      order(id: $id) {
        suggestedRefund(refundLineItems: [{ lineItemId: $lineItemId, quantity: $quantity }]) {
          suggestedTransactions {
            gateway
            parentTransaction { id }
            amountSet { shopMoney { amount } }
          }
        }
      }
    }`,
    { id: orderId, lineItemId, quantity },
  );
  const transactions = (suggested.order?.suggestedRefund?.suggestedTransactions ?? []).filter(
    (tx) => tx.parentTransaction?.id && tx.gateway,
  );
  const data = await gql<{
    refundCreate: { userErrors: ShopifyGraphqlError[] };
  }>(
    conn,
    `mutation RefundMissingPickupCard($input: RefundInput!) {
      refundCreate(input: $input) {
        userErrors { field message }
      }
    }`,
    {
      input: {
        orderId,
        note: "Card missing at the counter",
        notify: false,
        refundLineItems: [{ lineItemId, quantity, restockType: "CANCEL" }],
        ...(transactions.length
          ? {
              transactions: transactions.map((tx) => ({
                orderId,
                parentId: tx.parentTransaction!.id,
                amount: tx.amountSet.shopMoney.amount,
                gateway: tx.gateway,
                kind: "REFUND",
              })),
            }
          : {}),
      },
    },
  );
  throwOnUserErrors(data.refundCreate as unknown as Record<string, unknown>);
}
