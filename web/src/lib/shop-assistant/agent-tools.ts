import { SHOP_PERIODS } from "./period";
import { QUERY_MAX_LIMIT, QUERY_OPS, SALES_QUERY_FIELDS, SALES_QUERY_MEASURES, STOCK_QUERY_FIELDS, STOCK_QUERY_MEASURES } from "./query";
import { listShopTools } from "./registry";
import type { AgentToolDefinition } from "./openai-tools";
import type { ShopToolId } from "./types";

/**
 * The tool menu as the conversation model sees it: the registry's own
 * descriptions plus a JSON Schema for each tool's arguments. The schemas are
 * guidance for the model only. The registry's validators remain the check.
 */

const FINISH = { type: "string", enum: ["foil", "nonfoil"], description: "Only if the person said foil or non-foil." };
const CARD_NAME = { type: "string", description: "The card name as the person typed it, without condition or the word foil." };

const PERIOD = {
  period: { type: "string", enum: [...SHOP_PERIODS] },
  date: { type: "string", description: 'YYYY-MM-DD. Required when period is "date".' },
  from: { type: "string", description: 'YYYY-MM-DD, first day. Required when period is "range".' },
  to: { type: "string", description: 'YYYY-MM-DD, last day. Required when period is "range".' },
};

function queryForm(fields: string[], measures: string[]): Record<string, unknown> {
  return {
    where: {
      type: "array",
      description: "Conditions that must all hold. Leave out for everything.",
      items: {
        type: "object",
        properties: {
          field: { type: "string", enum: fields },
          op: { type: "string", enum: QUERY_OPS },
          value: { description: "Text, a number, or for one_of a list of text." },
        },
        required: ["field", "op", "value"],
      },
    },
    groupBy: { type: "string", enum: fields, description: "A text field. Leave out to list the rows themselves." },
    measures: { type: "array", items: { type: "string", enum: measures }, description: "Only with groupBy." },
    sortBy: { type: "string", description: "A field, or when grouped a measure." },
    direction: { type: "string", enum: ["desc", "asc"] },
    limit: { type: "integer", minimum: 1, maximum: QUERY_MAX_LIMIT },
    offset: {
      type: "integer",
      minimum: 0,
      description: "Skip this many matching rows before the limit (page through a long list).",
    },
  };
}

const PARAMETERS: Record<ShopToolId, Record<string, unknown>> = {
  stuck_orders: { type: "object", properties: {} },
  calendar_events: {
    type: "object",
    properties: {
      from: { type: "string", description: 'First day, like "2026-11-23".' },
      to: { type: "string", description: 'Last day, like "2026-11-29".' },
      category: { type: "string", description: "Optional: one category id, such as pokemon or commander." },
    },
    required: ["from", "to"],
  },
  stock_query: { type: "object", properties: queryForm(STOCK_QUERY_FIELDS, STOCK_QUERY_MEASURES) },
  sales_query: {
    type: "object",
    properties: { ...PERIOD, ...queryForm(SALES_QUERY_FIELDS, SALES_QUERY_MEASURES) },
    required: ["period"],
  },
  sales_summary: { type: "object", properties: PERIOD, required: ["period"] },
  top_sellers: {
    type: "object",
    properties: { ...PERIOD, by: { type: "string", enum: ["revenue", "units"] }, limit: { type: "integer", minimum: 1, maximum: 20 } },
    required: ["period"],
  },
  sales_by_shelf: {
    type: "object",
    properties: { ...PERIOD, kind: { type: "string", enum: ["case", "binder", "any"] } },
    required: ["period"],
  },
  valuable_stock: {
    type: "object",
    properties: {
      by: { type: "string", enum: ["price", "value"] },
      kind: { type: "string", enum: ["case", "binder", "any"] },
      limit: { type: "integer", minimum: 1, maximum: 25 },
    },
  },
  slow_stock: {
    type: "object",
    properties: {
      minPrice: { type: "number", minimum: 0 },
      olderThanDays: { type: "integer", minimum: 14, maximum: 365 },
      limit: { type: "integer", minimum: 1, maximum: 25 },
    },
  },
  cards_to_move: { type: "object", properties: {} },
  shelf_performance: {
    type: "object",
    properties: {
      rank: { type: "string", enum: ["slowest", "fastest"] },
      kind: { type: "string", enum: ["case", "binder", "any"] },
      limit: { type: "integer", minimum: 1, maximum: 5 },
    },
    required: ["rank"],
  },
  find_card: {
    type: "object",
    properties: { name: CARD_NAME, finish: FINISH },
    required: ["name"],
  },
  buy_estimate: {
    type: "object",
    properties: {
      name: CARD_NAME,
      condition: { type: "string", enum: ["NM", "LP", "MP", "HP", "DMG"] },
      finish: FINISH,
    },
    required: ["name"],
  },
  store_credit: { type: "object", properties: {} },
  offer_price_notes: {
    type: "object",
    properties: {
      orderNumber: { type: "string", description: "Optional. One order number, to list only that order's price notes." },
    },
  },
  inventory_removals: {
    type: "object",
    properties: {
      orderNumber: { type: "string", description: "Optional. One pickup order number, to list only the cards removed from that order." },
    },
  },
};

export function agentToolDefinitions(): AgentToolDefinition[] {
  return listShopTools().map((tool) => ({
    name: tool.id,
    description: tool.describe,
    parameters: PARAMETERS[tool.id],
  }));
}
