import type {
  BuybackOrder,
  ConditionEstimate,
  Customer,
  InventoryItem,
  StoreRule,
  StoreSettings,
  InventoryRemovalNote,
  OfferPriceNote,
  TradeCreditEntry,
} from "../types";

/**
 * The shop assistant answers staff questions from the store's own data.
 *
 * The model only ever picks one of these tools and its arguments. The server
 * runs the tool and fills a fixed template, so no store data is sent to the
 * model and the model never writes a number.
 */
export const SHOP_TOOL_IDS = [
  "sales_summary",
  "cards_to_move",
  "shelf_performance",
  "find_card",
  "buy_estimate",
  "store_credit",
  "top_sellers",
  "sales_by_shelf",
  "slow_stock",
  "valuable_stock",
  "stock_query",
  "sales_query",
  "stuck_orders",
  "calendar_events",
  "offer_price_notes",
  "inventory_removals",
] as const;

export type ShopToolId = (typeof SHOP_TOOL_IDS)[number];

export type ShopFinishArg = "foil" | "nonfoil";

export type ShopSalesPeriod =
  | "today"
  | "yesterday"
  | "date"
  | "month_to_date"
  | "last_7_days"
  | "last_week"
  | "last_month"
  | "range";

/** Which days a sales question is about. `date` goes with "date"; `from` and `to` with "range". */
export type ShopPeriodArgs = {
  period: ShopSalesPeriod;
  date?: string;
  from?: string;
  to?: string;
};

export type ShopQueryOp = "is" | "is_not" | "contains" | "one_of" | "at_least" | "at_most";

/** One condition of a query. `field` is always a name from the query's own list. */
export type ShopQueryCondition = { field: string; op: ShopQueryOp; value: string | number | string[] };

/** A checked query form: which rows, grouped how, sorted how, how many. */
export type ShopQueryArgs = {
  where: ShopQueryCondition[];
  groupBy?: string;
  /** Only when grouped. */
  measures: string[];
  sortBy: string;
  direction: "asc" | "desc";
  limit: number;
  /** Skip this many matching rows before the limit (for paging a long stock list). */
  offset?: number;
};

export type ShopToolArgs = {
  sales_summary: ShopPeriodArgs;
  cards_to_move: Record<string, never>;
  shelf_performance: {
    rank: "slowest" | "fastest";
    kind: "case" | "binder" | "any";
    limit: number;
  };
  find_card: { name: string; finish?: ShopFinishArg };
  buy_estimate: {
    name: string;
    condition: ConditionEstimate;
    finish?: ShopFinishArg;
  };
  store_credit: Record<string, never>;
  top_sellers: ShopPeriodArgs & { by: "units" | "revenue"; limit: number };
  sales_by_shelf: ShopPeriodArgs & { kind: "case" | "binder" | "any" };
  slow_stock: { minPrice: number; olderThanDays: number; limit: number };
  valuable_stock: { by: "price" | "value"; kind: "case" | "binder" | "any"; limit: number };
  stock_query: ShopQueryArgs;
  sales_query: ShopPeriodArgs & ShopQueryArgs;
  stuck_orders: Record<string, never>;
  calendar_events: ShopCalendarArgs;
  offer_price_notes: { orderNumber?: string };
  inventory_removals: { orderNumber?: string };
};

/**
 * What the box shows. Plain strings only: no markdown, so nothing renders as
 * stray asterisks.
 */
export type ShopAnswer = {
  title: string;
  lines: string[];
  columns?: string[];
  rows?: string[][];
  /** How the answer was worked out, or what was left out. */
  note?: string;
  /** The query behind a worked-out answer, shown folded away for whoever wants to see it. */
  how?: string;
  href?: string;
  hrefLabel?: string;
  /** ISO time the underlying data was read. */
  asOf: string;
};

/** Only the customer fields an answer may show. Never email or phone. */
export type ShopCustomerName = Pick<Customer, "id" | "firstName" | "lastName">;

/**
 * One sale from the store's permanent sale records, cut down to what a lookup
 * may read. Who bought it, the ticket and the order are dropped when the
 * records are loaded, before anything is cached or handed to a tool.
 */
export const SHOP_SALE_CHANNELS = ["in_store", "shopify", "ebay", "tcgplayer", "other"] as const;
export type ShopSaleChannel = (typeof SHOP_SALE_CHANNELS)[number];

export type ShopSaleRow = {
  inventoryItemId: string;
  at: string;
  /** The day in the store's time zone, YYYY-MM-DD. */
  shopDay: string;
  quantity: number;
  unitPrice: number;
  /** Where it sold. A value the app does not know is "other", never guessed to be one of the rest. */
  channel: ShopSaleChannel;
  /** Worked out from a drop in stock, with no order behind it; the price is a guess. */
  inferred: boolean;
  name: string;
  /** The product's own name, when the record has it: what the Daily report shows. */
  productName?: string;
  setName?: string;
  productLine?: string;
  category?: string;
  rarity?: string;
  condition?: string;
  itemType?: string;
  shelfLocation?: string;
};

/**
 * A buyback order cut down to what "what's stuck?" may read: its number, where it is and when it last moved.
 * Who the customer is, what was offered and every note are dropped when the orders are loaded.
 */
export type ShopOpenOrder = {
  orderNumber: string;
  status: BuybackOrder["status"];
  createdAt: string;
  submittedAt?: string;
  processingStartedAt?: string;
  processingHeartbeatAt?: string;
  lastCompletedStep?: string;
  cardCount: number;
  cardsProcessedCount: number;
};

/** A stretch of the store's event calendar: shop-local days, both included, and optionally one category. */
export type ShopCalendarArgs = { from: string; to: string; category?: string };

/**
 * A published event on the store's calendar, cut down to what is already public plus whether it has
 * flyers. Descriptions, signups and prices are dropped when the events are loaded.
 */
export type ShopCalendarEvent = {
  id: string;
  title: string;
  category: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  hasPortraitFlyer: boolean;
  hasLandscapeFlyer: boolean;
  /** True when the event came from, or was put on, the Shopify calendar. */
  onShopify: boolean;
  syncedAt?: string;
  /** Shared by the dates of one weekly series. Left out of the table the person sees. */
  seriesId?: string;
};

/** Everything a tool may read. `load.ts` fills only what the tool asks for. */
export type ShopToolData = {
  storeId: string;
  inventory: InventoryItem[];
  /** The permanent sale records. Empty when the store has none yet. */
  sales: ShopSaleRow[];
  customers: ShopCustomerName[];
  creditEntries: TradeCreditEntry[];
  /** Buy percentages and condition multipliers. Null when the store has none yet. */
  settings: StoreSettings | null;
  /** The store's buy rules, active or not. */
  rules: StoreRule[];
  /** Buyback orders that are not paid or cancelled. Empty when the route gives no way to read them. */
  openOrders: ShopOpenOrder[];
  /** The store's published calendar events. Empty when the route gives no way to read them. */
  events: ShopCalendarEvent[];
  /** Manager price overrides. Empty when the tool did not ask for them. */
  priceNotes?: OfferPriceNote[];
  /** Copies a clerk removed from inventory off a pickup. Empty when the tool did not ask for them. */
  inventoryRemovals?: InventoryRemovalNote[];
};

export type ShopToolNeed =
  | "inventory"
  | "sales"
  | "customers"
  | "creditEntries"
  | "settings"
  | "rules"
  | "openOrders"
  | "events"
  | "priceNotes"
  | "inventoryRemovals";

export type ShopToolContext = {
  /** Injected so tests are repeatable. */
  now: Date;
};

export type ShopArgsResult<T> =
  | { ok: true; args: T }
  | { ok: false; error: string };

export type ShopTool<Id extends ShopToolId = ShopToolId> = {
  id: Id;
  /** One line for the chooser prompt. Describes the question, holds no data. */
  describe: string;
  /**
   * The answer lists customers. The box asks for a confirming Enter before it
   * shows one, so it cannot appear on a counter screen unasked.
   */
  sensitive: boolean;
  /**
   * Offered in the conversation only. The search box's chooser is not shown
   * it: its form is too much for a one-line pick, and the box has no way to
   * let the model correct a form that was refused.
   */
  chatOnly?: boolean;
  needs: ReadonlyArray<ShopToolNeed>;
  validateArgs(raw: unknown): ShopArgsResult<ShopToolArgs[Id]>;
  run(
    args: ShopToolArgs[Id],
    data: ShopToolData,
    ctx: ShopToolContext,
  ): ShopAnswer;
};
