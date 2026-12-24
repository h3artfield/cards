import type { CardFlowV2EvidenceBundle, CardCandidateBundle } from "./card-flow-v2/types";
import type { CardFlowV2MarketBundle } from "./card-flow-v2/market/types";
import type { CardFlowV2AuditRecord } from "./card-flow-v2/audit/types";

export type {
  CardFlowV2EvidenceBundle,
  CardCandidateBundle,
  CardFlowV2MarketBundle,
  CardFlowV2AuditRecord,
};

export type CardCategory =
  | "pokemon"
  | "magic"
  | "yugioh"
  | "sports"
  | "other";

export type ItemType = "raw" | "graded" | "unknown";

export type OrderStatus =
  | "draft"
  | "scanning"
  | "submitted"
  | "processing"
  | "under_review"
  | "offer_ready"
  | "accepted"
  | "declined"
  | "paid"
  | "cancelled";

export type CardStatus =
  | "pending"
  | "processing"
  | "processed"
  | "manual_review"
  | "approved"
  | "rejected"
  | "do_not_buy";

export type ConditionEstimate = "NM" | "LP" | "MP" | "HP" | "DMG";

/** Store staff override of AI pre-grade condition. */
export interface ConditionOverride {
  condition: ConditionEstimate;
  previousCondition?: ConditionEstimate;
  changedByName: string;
  changedAt: string;
}

/** Audit when staff edits offer fields via Edit. */
export interface StaffEditRecord {
  changedByName: string;
  changedAt: string;
}

/**
 * A price a manager set by hand. These are append-only: nothing in the app
 * deletes or rewrites one, and the name is the person signed in when they saved it.
 */
export interface OfferPriceNote {
  id: string;
  storeId: string;
  orderId: string;
  orderNumber: string;
  cardId?: string;
  cardName?: string;
  authorName: string;
  authorStaffId?: string;
  createdAt: string;
  /** What the manager wrote. Kept as they wrote it. */
  note: string;
  previousCash: number | null;
  previousCredit: number | null;
  cash: number | null;
  credit: number | null;
}

/**
 * A copy a clerk took out of inventory while removing it from a pickup,
 * because it was already sold or was not on the shelf. Append-only: nothing
 * in the app deletes or rewrites one. The name is the person signed in.
 */
export interface InventoryRemovalNote {
  id: string;
  storeId: string;
  createdAt: string;
  authorName: string;
  authorStaffId?: string;
  inventoryItemId: string;
  cardName: string;
  setName?: string;
  cardNumber?: string;
  /** Copies taken off the row. 0 when the row was already gone. */
  quantity: number;
  /** True when the inventory row was already at zero or missing. */
  alreadyGone: boolean;
  orderId: string;
  orderNumber: string;
}

/**
 * One use of Missing on a pickup. Append-only. `shelf` puts the copy back on
 * sale. `inventory` means the copy is not in the shop.
 */
export interface PickupMissingNote {
  id: string;
  storeId: string;
  createdAt: string;
  authorName: string;
  authorStaffId?: string;
  inventoryItemId: string;
  cardName: string;
  orderId: string;
  orderNumber: string;
  disposition: "shelf" | "inventory";
}

export type BuyDecision = "cash" | "trade" | "pass";

/** Customer auth provider for buyback end-users (not store staff). */
export type CustomerAuthProvider = "guest" | "email" | "google" | "apple";

export type CustomerEmailVerificationMode =
  | "optional"
  | "required_before_submit"
  | "required_before_order_history"
  | "required_before_ready_email";

export interface Customer {
  id: string;
  role: "customer";
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  /** Store this customer signed up at */
  storeId?: string;
  emailVerified: boolean;
  emailVerifiedAt?: string;
  authProviders: CustomerAuthProvider[];
  googleProviderId?: string;
  appleProviderId?: string;
  /** Guest checkout — no password / limited account access */
  isGuest?: boolean;
  guestId?: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
  /** Public name shown on the stream and the Hall of Champions. */
  challengerDisplayName?: string;
  /** Lowercase key used to keep display names unique. */
  challengerDisplayNameKey?: string;
  challengerConsentAt?: string;
  challengerAgeConfirmedAt?: string;
  /** The Shopify customer whose store credit is this customer's credit. */
  shopifyCustomerId?: string;
  /** "match": found by email or phone. "staff": picked by hand, so never re-matched. */
  shopifyCustomerLinkedBy?: "match" | "staff";
  /** Server-only — never returned to clients */
  passwordHash?: string;
  emailVerificationTokenHash?: string;
  emailVerificationSentAt?: string;
  passwordResetTokenHash?: string;
  passwordResetSentAt?: string;
}

export interface OrderCustomerInfo {
  customerId?: string;
  guestId?: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone?: string;
  emailVerified: boolean;
  authProvider?: CustomerAuthProvider;
}

export interface CustomerSession {
  customerId: string;
  email: string;
  role: "customer";
}

/** Store staff yes/no on including this card in the order offer. */
export type StaffCardDecision = "yes" | "no";

export type RuleType =
  | "do_not_buy"
  | "manual_review"
  | "adjust_percentage"
  | "note_only"
  | "min_purchase_price"
  | "rarity_buy_override"
  | "round_up_offers";

export const RULE_TYPE_LABELS: Record<RuleType, string> = {
  do_not_buy: "Do not buy",
  manual_review: "Manager check",
  adjust_percentage: "Percentage change",
  note_only: "Notes only",
  min_purchase_price: "Min purchase price (by rarity)",
  rarity_buy_override: "Always buy (by rarity)",
  round_up_offers: "Round cash & trade up ($)",
};

export interface BuybackOrder {
  id: string;
  orderNumber: string;
  customerId: string;
  /** Store this order belongs to */
  storeId?: string;
  storeSlug?: string;
  /** Snapshot of submitter at order creation */
  customer?: OrderCustomerInfo;
  status: OrderStatus;
  createdAt: string;
  submittedAt?: string;
  reviewedAt?: string;
  totalMarketEstimate?: number;
  totalCashOffer?: number;
  totalTradeOffer?: number;
  manualReviewCount?: number;
  customerNotes?: string;
  adminNotes?: string;
  /** Store day (YYYY-MM-DD, America/Chicago) the customer will bring the cards in. */
  dropOffDate?: string;
  /** Final offer path chosen by store: cash or trade total. */
  offerType?: "cash" | "trade";
  /** When the store finalized the buy (cash/trade) or cancelled. */
  completedAt?: string;
  /** Amount actually paid on completion (cash or trade credit). */
  purchaseAmount?: number;
  /** Audit trail when staff reopens a finalized order. */
  reopenHistory?: OrderReopenRecord[];
  /** Customer notification delivery status (006W). */
  orderNotifications?: OrderNotifications;
  /** Directive 008 — Cloud Run Job / worker tracking. */
  processingJobId?: string;
  processingAttemptId?: string;
  processingStartedAt?: string;
  processingHeartbeatAt?: string;
  lastCompletedStep?: string;
  orderProcessingTimings?: OrderProcessingTimings;
}

export interface OrderProcessingTimings {
  workerMode: string;
  pipelineMode: string;
  jobExecutionId?: string;
  startedAt: string;
  completedAt?: string;
  totalMs?: number;
  cardsProcessed: number;
  cardsSkipped: number;
  cardsFailed: number;
}

export interface CardProcessingTimings {
  workerMode?: "after" | "cloud_run_job";
  pipelineMode?: "legacy_dual" | "v2_primary";
  v2EvidenceMs?: number;
  v2IdentityMs?: number;
  v2MarketMs?: number;
  v2AuditPreviewMs?: number;
  v2InfluenceMs?: number;
  storeRulesMs?: number;
  v1VisionMs?: number;
  v1PricingMs?: number;
  v1FullAnalysisMs?: number;
  totalMs?: number;
  startedAt?: string;
  completedAt?: string;
  apiCallCounts?: {
    openai?: number;
    ebay?: number;
    pricecharting?: number;
    tcgplayer?: number;
    scryfall?: number;
    pokemonTcg?: number;
  };
}

export interface OrderNotifications {
  readyForReviewEmail?: ReadyForReviewEmailNotification;
}

export interface ReadyForReviewEmailNotification {
  attemptedAt: string;
  sentAt?: string;
  status: "sent" | "failed" | "skipped";
  provider: "resend";
  to?: string;
  messageId?: string;
  error?: string;
}

export interface OrderReopenRecord {
  reopenedByName: string;
  reopenedAt: string;
  previousStatus: OrderStatus;
  previousCompletedAt?: string;
  previousOfferType?: "cash" | "trade";
  previousPurchaseAmount?: number;
}

export type PurchaseType = "cash" | "trade" | "cancelled";

/** Ledger row when an order is completed or cancelled. */
export interface BuybackTransaction {
  id: string;
  storeId: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  type: PurchaseType;
  amount: number;
  cardCount: number;
  createdAt: string;
}

export type TradeCreditEntryType =
  | "issued"
  | "spent"
  | "reversal"
  | "adjustment";

/**
 * Append-only trade credit ledger row, scoped to one customer at one store.
 * Amount is signed dollars: positive adds credit, negative removes it.
 */
export interface TradeCreditEntry {
  id: string;
  storeId: string;
  customerId: string;
  type: TradeCreditEntryType;
  amount: number;
  orderId?: string;
  orderNumber?: string;
  transactionId?: string;
  /** Shop ticket the credit was spent on. */
  ticketId?: string;
  note?: string;
  createdByAdminId?: string;
  createdByName?: string;
  createdAt: string;
  /** Whether this change reached the customer's Shopify store credit. */
  shopify?: {
    status: "sent" | "failed";
    at: string;
    customerId?: string;
    error?: string;
  };
}

/** Derived view of a customer's trade credit at one store. */
export interface TradeCreditBalance {
  storeId: string;
  customerId: string;
  /** Negative means the customer owes the store (e.g. a spent order was reopened). */
  balance: number;
  issued: number;
  spent: number;
  entryCount: number;
  lastEntryAt?: string;
}

export type CollectionCardStatus =
  | "owned"
  | "sent_to_buyback"
  | "sold_to_store";

/**
 * A card the customer owns, scanned into their binder at one store rather
 * than sold. Carries enough scan data to become a buyback ScannedCard later
 * without re-scanning.
 */
export interface CollectionCard {
  id: string;
  storeId: string;
  customerId: string;
  frontImageUrl: string;
  backImageUrl?: string;
  itemType: ItemType;
  category?: CardCategory;
  displayName: string;
  setName?: string;
  cardNumber?: string;
  catalogSource?: import("./card-flow-v2/types").CatalogSource;
  catalogId?: string;
  /** Magic printing + oracle ids — required for deck building. */
  scryfallId?: string;
  oracleId?: string;
  /** Illustration credit for this specific printing. */
  artist?: string;
  /** Magic type line — persisted so the binder can highlight commanders. */
  typeLine?: string;
  /** Read-time hint from catalog / type line. Not required in storage. */
  canBeCommander?: boolean;
  conditionEstimate?: ConditionEstimate;
  identityConfidence?: number;
  identityLocked?: boolean;
  /** Set when identification could not name the card. */
  needsReview?: boolean;
  /** Copies of this printing in the binder. Unset means 1. */
  quantity?: number;
  /** Paper finish. Unset means non-foil. */
  finish?: "nonfoil" | "foil" | "etched";
  /** The player set the condition and finish. Import defaults are not shown as if they were. */
  detailsChosen?: boolean;
  /**
   * Catalog facts attached when the binder is read, so the collection can be
   * filtered the way the shop is. Not written back onto the saved card.
   */
  colors?: string[];
  colorIdentity?: string[];
  rarity?: string;
  cmc?: number;
  manaCost?: string;
  oracleText?: string;
  legalities?: Record<string, string | undefined>;
  visionJson?: Record<string, unknown>;
  status: CollectionCardStatus;
  buybackOrderId?: string;
  buybackCardId?: string;
  sentToBuybackAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type ShopTicketStatus = "open" | "completed" | "voided";

export interface ShopTicketLine {
  inventoryItemId: string;
  displayName: string;
  setName?: string;
  /** The shelf's condition text when the line was added ("Near Mint", "Lightly Played Foil"). Unset on older tickets. */
  condition?: string;
  /** The finish when the line was added, so a foil never reads as a non-foil. Unset on older tickets. */
  finish?: "nonfoil" | "foil" | "etched";
  quantity: number;
  unitPrice: number;
}

/**
 * An in-store sale rung up by staff. This is the only place trade credit can
 * be spent — online checkout goes through Shopify, which takes card only.
 */
export interface ShopTicket {
  id: string;
  storeId: string;
  ticketNumber: string;
  status: ShopTicketStatus;
  /** Required to apply trade credit; walk-ins can stay anonymous. */
  customerId?: string;
  customerName?: string;
  lines: ShopTicketLine[];
  subtotal: number;
  tradeCreditApplied: number;
  cashDue: number;
  note?: string;
  createdByAdminId?: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  voidedAt?: string;
}

export type PickupReservationStatus =
  | "active"
  | "completed"
  | "expired"
  | "cancelled";

export interface PickupReservationLine {
  inventoryItemId: string;
  displayName: string;
  variantId?: string;
  quantity: number;
  unitPrice: number;
}

/** A counter hold, Shopify order, or legacy draft holding singles for in-store pickup. */
export interface PickupReservation {
  id: string;
  storeId: string;
  status: PickupReservationStatus;
  customerId?: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  shopifyCustomerId?: string;
  /** Legacy draft GID when the hold still lives as a draft invoice. */
  draftOrderId?: string;
  fulfillment?: "counter";
  /** Local pickup reference or Shopify order/draft number. */
  draftOrderName: string;
  /** Paid online through checkout; collected in store. */
  payOnline?: boolean;
  invoiceUrl?: string;
  /** Staff handed a paid-online order over at the counter. */
  pickedUpAt?: string;
  /** Staff emailed the customer that this pickup is ready. */
  readyEmailSentAt?: string;
  /** Staff pulled the cards for this pickup. */
  orderPulledAt?: string;
  lines: PickupReservationLine[];
  subtotal: number;
  reserveUntil: string;
  /** Real Shopify Order GID once placed (unfulfilled until picked up). */
  shopifyOrderId?: string;
  /** Customer + support confirmation email was sent. */
  confirmationEmailSentAt?: string;
  /** Persist the two outcomes independently so retries skip accepted mail. */
  confirmationDelivery?: {
    customer: "sent" | "failed" | "unconfigured" | "not_requested";
    staff: "sent" | "failed" | "unconfigured";
  };
  lastError?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  releasedAt?: string;
}

/** Lifecycle of a physical card in store inventory. */
export type InventoryStatus = "on_hand" | "listed" | "sold" | "withdrawn";

/** Sales channel where inventory was sold or listed. */
export interface InventoryChangeLogEntry {
  at: string;
  /** "moved": copies fixed onto another card's line; `to` says how many and where (or from where). */
  field: "location" | "condition" | "finish" | "online" | "quantity" | "price" | "name" | "note" | "lock" | "moved";
  from: string;
  to: string;
  /** Who saved this change. Missing on edits from before staff sign-in was recorded. */
  by?: string;
}

export interface InventorySaleLogEntry {
  at: string;
  quantity: number;
  unitPrice: number;
  channel: InventorySalesChannel;
  /** Where the card sat when it sold. Missing on sales recorded before this was kept. */
  location?: string;
}

export type InventorySalesChannel =
  | "shopify"
  | "ebay"
  | "tcgplayer"
  | "in_store"
  | "other";

/** Where this inventory row originated. Legacy rows omit source (buyback). */
export type InventorySource =
  | "buyback"
  | "tcgplayer_import"
  | "shopify_import"
  /** Entered by a clerk — cards from packs we opened or an off-flow trade. */
  | "manual";

/** Shopify listing metadata stored on inventory (canonical for sold detection). */
export interface InventoryShopifyListing {
  sku: string;
  productId: string;
  variantId: string;
  inventoryItemId: string;
  exportPrice: number;
  exportedAt: string;
  exportedBy?: string;
  productAdminUrl?: string;
  productOnlineUrl?: string;
  /** Units last pushed to Shopify — compared against CSV quantity on re-import. */
  syncedQuantity?: number;
  /**
   * The quantity a clerk just told Shopify to hold. The inventory webhook
   * echoes that number back; matching it is our own edit, not a sale.
   * Cleared when that echo arrives.
   */
  staffReportedQuantity?: number;
  staffReportedAt?: string;
  /**
   * Product status last pushed to Shopify. Sold-out rows go to DRAFT so they
   * leave the storefront, and return to ACTIVE if a later CSV restocks the SKU.
   */
  syncedStatus?: "ACTIVE" | "DRAFT";
  syncedAt?: string;
  syncError?: string;
}

/**
 * Store inventory — buyback singles (legacy) or TCGplayer CSV imports.
 * Buyback rows include orderId/cardId; imports use tcgplayerListingKey + quantity.
 */
export interface InventoryItem {
  id: string;
  storeId: string;
  /** buyback when unset (legacy). */
  source?: InventorySource;
  /** Clerk who entered a manual row, for audit. */
  addedBy?: string;
  orderId?: string;
  orderNumber?: string;
  cardId?: string;
  displayName: string;
  category?: CardCategory;
  setName?: string;
  cardNumber?: string;
  playerName?: string;
  condition?: ConditionEstimate;
  itemType?: ItemType;
  slabCompany?: string;
  slabGrade?: string;
  frontImageUrl?: string;
  marketPrice?: number;
  purchaseType?: "cash" | "trade";
  purchasePrice?: number;
  acquiredAt: string;
  transactionId?: string;
  /** TCGplayer catalog product id — upsert key component. */
  tcgplayerProductId?: string;
  /** Set on newly created rows when canonical inventory references are enabled. */
  canonicalVariantId?: string;
  /** Normalized condition string from TCGplayer export. */
  tcgplayerCondition?: string;
  /** Stable upsert key: productId + condition. */
  tcgplayerListingKey?: string;
  productLine?: string;
  productName?: string;
  title?: string;
  rarity?: string;
  /** Sellable units — for TCGplayer imports, mirrors Total Quantity (`quantityOnHand`). */
  quantity?: number;
  /** Total inventory from TCGplayer CSV Total Quantity column. */
  quantityOnHand?: number;
  /** Application-held units (store reservations / holds) — subtracted from available. */
  quantityReserved?: number;
  /** Units committed to open orders — subtracted from available. */
  quantityCommitted?: number;
  /** Units flagged damaged and not sellable — subtracted from available. */
  quantityDamaged?: number;
  /** Customer-facing sellable units (derived or explicit). */
  quantityAvailable?: number;
  /** TCGplayer My Store Reserve Qty from CSV — reporting only, NOT an application hold. */
  tcgplayerReportedReserve?: number;
  /**
   * The two halves of `quantityOnHand` when the store tracks them: units on
   * the shelf and units set aside for online orders. Shopify gets the total;
   * the storefront only ships from the online half.
   */
  quantityInStore?: number;
  quantityOnline?: number;
  /** Permanent label / QR key, e.g. "593337-nm-f" (see card-link-key.ts). */
  cardLinkKey?: string;
  /** Where staff find it, e.g. "1-2" (cabinet 1, bottom shelf), "Binder U", "Bulk". */
  shelfLocation?: string;
  /** Where the location rules now put it after a price change; staff confirm the move. */
  suggestedLocation?: string;
  suggestedLocationAt?: string;
  /** A suggestion staff chose not to follow; not raised again until the rules change their answer. */
  keptLocationFor?: string;
  /** Free-text staff note, e.g. "moved to case for display". */
  staffNote?: string;
  /** Manual edits from the inventory sheet, newest last (capped). */
  changeLog?: InventoryChangeLogEntry[];
  /** When the store first took the card into stock, from the inventory list. */
  ingestedAt?: string;
  /** Last JustTCG price refresh. */
  marketPriceAt?: string;
  marketPriceSource?: "justtcg" | "tcgplayer_csv";
  /** Store list price from TCGplayer (My Store Price). */
  listPrice?: number;
  /** When set, the overnight price refresh leaves this shelf price alone. */
  priceLocked?: boolean;
  tcgMarketPrice?: number;
  /** TCGplayer lowest listing for this row's condition (same basis as scan offers). */
  tcgLowPrice?: number;
  tcgLowPriceAt?: string;
  lastTcgplayerImportAt?: string;
  /** Import that last added copies to this row; "Labels for latest import" prints only those copies. */
  lastImportBatchAt?: string;
  lastImportAddedQuantity?: number;
  lastImportAddedInStore?: number;
  /** Position in the file that last added copies, so labels print in that order. */
  lastImportOrdinal?: number;
  /** Stable upsert key for Shopify variant GID. */
  shopifyVariantKey?: string;
  lastShopifyImportAt?: string;
  /** When product image was copied to Firebase Storage. */
  imageCachedAt?: string;
  /** Bumped when proxy persist pipeline changes; old cross-game caches are ignored. */
  imageCacheVersion?: number;
  /** Set when CDN + fallbacks could not resolve an image (skip re-try). */
  imageCacheFailedAt?: string;
  /** Defaults to on_hand when unset (legacy records). */
  status?: InventoryStatus;
  /** When the card was listed on a sales channel. */
  listedAt?: string;
  /** Active Shopify listing for this inventory unit. */
  shopifyListing?: InventoryShopifyListing;
  /** When the card sold. */
  soldAt?: string;
  soldChannel?: InventorySalesChannel;
  soldPrice?: number;
  /** External order reference (e.g. Shopify order id). */
  soldOrderId?: string;
  soldLineItemId?: string;
  /**
   * Shopify order line items already applied to this row, newest last. Guards
   * against double-decrementing multi-copy rows when a webhook is redelivered.
   */
  shopifySoldLineItemIds?: string[];
  /** Shop tickets already rung up against this row, so a retried completion
   * cannot decrement it twice. */
  ticketSaleRefs?: string[];
  /** Every sale against this row, newest last (capped). Multi-copy rows only get
   * `soldAt` on the final copy, so reports count recent sales from here. */
  saleLog?: InventorySaleLogEntry[];
  /** Denormalized Scryfall catalog — golden-table dimensions for browse/clerk. */
  catalogScryfallId?: string;
  catalogOracleId?: string;
  catalogColorIdentity?: string[];
  catalogColors?: string[];
  catalogTypeLine?: string;
  catalogCommanderFormatLegal?: boolean;
  catalogCanBeSoleCommander?: boolean;
  catalogManaCost?: string;
  catalogCmc?: number;
  catalogOracleText?: string;
  catalogKeywords?: string[];
  catalogOracleTags?: string[];
  catalogRarity?: string;
  catalogSetCode?: string;
  catalogSyncedAt?: string;
  catalogMatchMethod?: "tcgplayer_id" | "set_search" | "name_search" | "name_fuzzy" | "manual" | "skipped" | "unresolved";
  /** Terminal identity outcome from review or enrichment. */
  catalogLinkOutcome?:
    | "confirmed_printing"
    | "confirmed_oracle_only"
    | "token_product"
    | "composite_product"
    | "non_card_product"
    | "identity_conflict"
    | "unresolved";
  /** Composite / token product modeling when a single printing ID is insufficient. */
  compositeInventoryIdentity?: {
    listingId: string;
    componentPrintingIds: string[];
    componentOracleIds: string[];
    productIdentityType: "double_sided_token" | "paired_card_product" | "composite";
  };
  /** Append-only audit trail for identity review decisions. */
  catalogIdentityDecisions?: Array<{
    previousOracleId?: string;
    previousScryfallId?: string;
    selectedOracleId?: string;
    selectedScryfallId?: string;
    outcome:
      | "confirmed_printing"
      | "confirmed_oracle_only"
      | "token_product"
      | "composite_product"
      | "non_card_product"
      | "identity_conflict"
      | "unresolved";
    decisionMethod: string;
    reviewer: string;
    decidedAt: string;
    supportingEvidence: string[];
  }>;
}

export interface ScannedCard {
  id: string;
  orderId: string;
  frontImageUrl: string;
  backImageUrl: string;
  itemType: ItemType;
  category?: CardCategory;
  detectedName?: string;
  brand?: string;
  setName?: string;
  setCode?: string;
  year?: string;
  cardNumber?: string;
  catalogSource?: import("./card-flow-v2/types").CatalogSource;
  catalogId?: string;
  scanMatchDistance?: number;
  playerName?: string;
  team?: string;
  variant?: string;
  parallel?: string;
  autograph?: boolean;
  relicPatch?: boolean;
  serialNumbered?: boolean;
  slabCompany?: string;
  slabGrade?: string;
  slabCertNumber?: string;
  conditionEstimate?: ConditionEstimate;
  /** Paper finish the customer chose. The shop can correct it before the card is shelved. */
  finish?: "nonfoil" | "foil" | "etched";
  /** Named treatment confirmed for this copy, such as "Surge Foil". */
  variantTreatment?: string;
  variantFingerprint?: string;
  /** When staff confirmed the finish. Processing keeps the later confirmation. */
  variantConfirmedAt?: string;
  /**
   * Where this copy should sell once it is added to inventory.
   * `both` is online and in-store. `instore` stays on the shelf.
   */
  stockChannel?: "both" | "instore";
  /** Inventory row this copy was shelved onto. */
  inventoryItemId?: string;
  /** Set when Add to inventory has put this copy on the shelf and the register. */
  inventoryShelvedAt?: string;
  /** Copies the customer is bringing. Unset on photo scans means 1. */
  quantity?: number;
  conditionConfidence?: number;
  /** Store override of pre-grade condition with audit trail. */
  conditionOverride?: ConditionOverride;
  lastStaffEdit?: StaffEditRecord;
  /** Staff yes/no — overrides buyback report default for running total. */
  staffDecision?: StaffCardDecision;
  buyDecision?: BuyDecision;
  visionJson?: Record<string, unknown>;
  pricingJson?: Record<string, unknown>;
  marketPrice?: number;
  /** Set when staff enter a price for the current finish after exact pricing is unavailable. */
  variantManualMarket?: boolean;
  /** Distinguishes a real zero from a finish that has no price yet. */
  offerValuation?: "exact" | "manual" | "unavailable";
  /**
   * Holds the card out of a purchase until staff confirm the new price.
   * Revision 00862 treats staffDecision "yes" as payable even at $0, so a hold
   * also stores staffDecision "no". This app still shows the card as needing a
   * price, and it will not complete the purchase while the hold is set.
   */
  offerHold?: "confirm_price" | "manual_price";
  /** A value entered for this card on this order. It is not a provider price for every copy. */
  manualValuation?: {
    amount: number;
    source: string;
    reason: string;
    operator: string;
    at: string;
    variantFingerprint?: string;
  };
  cashOffer?: number;
  tradeOffer?: number;
  conditionLadder?: ConditionLadderEntry[];
  status: CardStatus;
  warnings?: string[];
  ruleMatches?: string[];
  resaleAnalysis?: CardResaleAnalysis;
  identityVerification?: CardIdentityVerification;
  conditionReport?: CardConditionReport;
  salesComps?: CardSalesComps;
  /** Observational Card Flow V2 evidence — does not affect offers when enabled. */
  cardFlowV2Evidence?: CardFlowV2EvidenceBundle;
  /** Observational Card Flow V2 identity candidates + lock gate. */
  cardFlowV2Identity?: CardCandidateBundle;
  /** Cleared from Pricing → Staff queue without confirming a printing (e.g. test cards). */
  staffConfirmationQueueDismissedAt?: string;
  /** Observational Card Flow V2 shadow market report. */
  cardFlowV2Market?: CardFlowV2MarketBundle;
  /** Observational Card Flow V2 audit vs production pricing — does not change offers. */
  cardFlowV2Audit?: CardFlowV2AuditRecord;
  /** Directive 006 — shadow offer preview; never updates production offer fields. */
  cardFlowV2OfferPreview?: import("./card-flow-v2/offer/types").V2OfferPreview;
  /** Directive 006M — policy version metadata for all V2 bundles on this card. */
  cardFlowV2VersionMetadata?: import("./card-flow-v2/version-metadata").CardFlowV2VersionMetadata;
  /** Directive 006Q — staff-reviewed manual market comps (human-reviewed only). */
  cardFlowV2ManualComps?: import("./card-flow-v2/market/manual-market-comp").ManualMarketComp[];
  /** Directive 008 — per-card processing timings. */
  processingTimings?: CardProcessingTimings;
  processingAttemptId?: string;
  lastCompletedStep?: string;
  /** Directive 012 — Shopify product export state */
  shopifyExport?: import("./shopify/types").ShopifyCardExport;
  createdAt: string;
}

export type IdentityVerdict = "confirmed" | "likely" | "mismatch" | "inconclusive";

export interface CardIdentityVerification {
  verdict: IdentityVerdict;
  matchScore: number;
  referenceImageUrl?: string;
  referenceSource?: string;
  sameArtwork: boolean;
  sameSetAndNumber: boolean;
  summary: string;
  notes?: string[];
  verifiedAt: string;
  model?: string;
  /** How many catalog candidates were compared during recovery. */
  candidatesChecked?: number;
  /** True when identity was corrected to a different catalog printing. */
  correctedMatch?: boolean;
}

export interface CardConditionReport {
  centering: number;
  corners: number;
  edges: number;
  surface: number;
  estimatedGrade: string;
  gradeRange?: string;
  centeringCap?: number;
  compositeScore?: number;
  /** True when the card is a certified slab — OpenCV subgrades are not used. */
  slabCertified?: boolean;
  certifiedSlabCompany?: string;
  certifiedSlabGrade?: string;
  frontCentering?: { leftRight: string; topBottom: string };
  backCentering?: { leftRight: string; topBottom: string };
  disclaimer: string;
  gradedAt: string;
  serviceAvailable: boolean;
  raw?: Record<string, unknown>;
}

export interface SoldComp {
  price: number;
  date?: string;
  source: string;
  condition?: string;
  title?: string;
}

export interface CardSalesComps {
  recentSales: SoldComp[];
  trend: "rising" | "falling" | "stable" | "unknown";
  trendNote?: string;
  avgRecentSale?: number;
  dataSource: string;
  compConfidence?: "high" | "medium" | "low";
  compMethod?: "trimmed_mean" | "median" | "single_tier" | "catalog_tier";
  fetchedAt: string;
}

export type ResaleSentiment = "bullish" | "bearish" | "neutral";
export type SalesFrequency = "high" | "medium" | "low" | "unknown";
export type ResaleRecommendation = "buy" | "pass" | "review" | "negotiate";

export interface CardResaleAnalysis {
  sentiment: ResaleSentiment;
  salesFrequency: SalesFrequency;
  /** Estimated recent market clearing price in USD (from available price tiers). */
  latestSaleEstimate?: number;
  latestSaleNote?: string;
  /** Agent-recommended cash buy price (final authority). */
  suggestedCashOffer?: number;
  suggestedTradeOffer?: number;
  /** @deprecated Use suggestedCashOffer */
  maxBuyPrice?: number;
  targetResalePrice?: number;
  estimatedMarginPercent?: number;
  recommendation: ResaleRecommendation;
  summary: string;
  /** Why the agent chose suggestedCashOffer. */
  priceRationale?: string;
  liquidityNotes?: string;
  risks: string[];
  opportunities: string[];
  confidence: number;
  analyzedAt: string;
  model?: string;
  /** Snapshot passed to the model for transparency. */
  marketSnapshot?: MarketSnapshot;
}

export interface MarketSnapshot {
  cardName: string;
  setName?: string;
  cardNumber?: string;
  category?: string;
  rarity?: string;
  condition?: ConditionEstimate;
  setReleaseDate?: string;
  listedMarketPrice?: number;
  cashOffer?: number;
  tradeOffer?: number;
  priceSource?: string;
  priceEstimated?: boolean;
  tcgplayer?: Record<string, { low?: number; mid?: number; market?: number; high?: number }>;
  cardmarket?: Record<string, number>;
  liquidityScore?: number;
  priceSpreadPercent?: number;
  dataNotes?: string[];
}

export interface ConditionLadderEntry {
  condition: ConditionEstimate;
  label: string;
  multiplier: number;
  marketValue: number;
  cashOffer: number;
  tradeOffer: number;
  isEstimated?: boolean;
}

export interface StoreRule {
  id: string;
  storeId?: string;
  title: string;
  active: boolean;
  priority: number;
  appliesToCategories: CardCategory[];
  ruleType: RuleType;
  ruleText: string;
  structuredFilters?: Record<string, unknown>;
  cashPercentOverride?: number;
  tradePercentOverride?: number;
  ownerNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoreSettings {
  posProvider?: import('./register-provider').RegisterProvider;
  id: string;
  storeName: string;
  /** URL slug for customer QR /s/{storeSlug} links */
  storeSlug: string;
  /** Logo shown on customer and admin pages (Storage URL or inline data URL) */
  storeLogoUrl?: string;
  ownerEmail: string;
  /** Primary contact name (public signup) */
  ownerName?: string;
  phone?: string;
  address?: string;
  website?: string;
  defaultCashPercent: number;
  defaultTradePercent: number;
  slabCashPercent: number;
  slabTradePercent: number;
  manualReviewThreshold: number;
  minimumOffer: number;
  conditionMultipliers: Record<ConditionEstimate, number>;
  emailNotificationsEnabled: boolean;
  smsNotificationsEnabled: boolean;
  /** Allow guest checkout on /s/[slug] (Directive 013) */
  customerGuestModeEnabled?: boolean;
  customerEmailVerificationMode?: CustomerEmailVerificationMode;
  /** Self-service signup remains private until its first confirmed activation. */
  signupPending?: boolean;
  signupCampaign?: string;
  /** SaaS billing — undefined for legacy stores provisioned before Stripe */
  subscription?: StoreSubscription;
  /** Directive 012 — Shopify catalog export integration */
  shopifyIntegration?: import("./shopify/types").ShopifyIntegration;
  /** Public events calendar — /s/{slug}/calendar and Shopify embed */
  calendarSettings?: import("./store-calendar/types").CalendarSettings;
}

export type StoreSubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "incomplete";

export interface StoreSubscription {
  provider: "stripe";
  status: StoreSubscriptionStatus;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  currentPeriodEnd?: string;
  updatedAt: string;
}

export type AdminRole = "platform" | "store";

export interface AdminUser {
  id: string;
  email: string;
  passwordHash: string;
  role: AdminRole;
  /** Set for store owners — the store they manage */
  storeId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSession {
  userId: string;
  email: string;
  role: AdminRole;
  /** Fixed store for store-role users */
  storeId?: string;
  /** Platform admin: currently selected store dashboard */
  activeStoreId?: string;
}

export interface VisionResult {
  category: CardCategory;
  itemType: ItemType;
  cardName: string;
  brand?: string;
  setName?: string;
  setCode?: string;
  year?: string;
  cardNumber?: string;
  playerName?: string;
  team?: string;
  variant?: string;
  /** Card language when known (e.g. jp, en) — used for Japanese catalog routing. */
  language?: string;
  parallel?: string;
  autograph?: boolean;
  relicPatch?: boolean;
  serialNumbered?: boolean;
  slabCompany?: string;
  slabGrade?: string;
  slabCertNumber?: string;
  conditionEstimate: ConditionEstimate;
  visibleDamage?: string;
  confidence: number;
  /** Printing rarity when known (from catalog / staff confirmation). */
  rarity?: string;
  /** Agent-generated marketplace queries (sports enrichment). */
  agentSearchQueries?: string[];
  /** AI vision market estimate from photo analysis (secondary to API comps). */
  visionPriceEstimate?: VisionPriceEstimate;
}

export interface VisionPriceEstimate {
  marketPrice: number;
  rangeLow?: number;
  rangeHigh?: number;
  confidence: number;
  rationale?: string;
  conditionNote?: string;
}

export interface PricingResult {
  marketPrice: number;
  source: string;
  sourceUrl?: string;
  raw?: Record<string, unknown>;
  /** True when price is a placeholder, not from a live provider lookup. */
  estimated?: boolean;
  matchQuery?: string;
  /** Individual comps used to derive marketPrice. */
  comps?: SoldComp[];
  compsExcluded?: SoldComp[];
  compMethod?: "trimmed_mean" | "median" | "single_tier" | "catalog_tier";
  compCount?: number;
  compConfidence?: "high" | "medium" | "low";
  /** When comps come from multiple providers (catalog + PriceCharting + eBay). */
  sources?: string[];
}

export interface RuleEngineResult {
  doNotBuy: boolean;
  manualReview: boolean;
  cashPercentOverride?: number;
  tradePercentOverride?: number;
  matchedRules: string[];
  notes: string[];
}

export type FeedbackStatus = "new" | "reviewed";

/** Store-submitted card report feedback for platform review. */
export interface CardFeedback {
  id: string;
  storeId: string;
  storeName?: string;
  orderId: string;
  orderNumber?: string;
  cardId: string;
  cardDisplayName: string;
  message: string;
  submittedByEmail: string;
  submittedByRole: AdminRole;
  createdAt: string;
  status: FeedbackStatus;
  cardSnapshot: {
    category?: CardCategory;
    setName?: string;
    cardNumber?: string;
    marketPrice?: number;
    cashOffer?: number;
    tradeOffer?: number;
    warnings?: string[];
    staffDecision?: StaffCardDecision;
    cardStatus?: CardStatus;
    frontImageUrl?: string;
    resaleAnalysis?: CardResaleAnalysis;
    identityVerification?: CardIdentityVerification;
    conditionReport?: CardConditionReport;
    salesComps?: CardSalesComps;
  };
}
