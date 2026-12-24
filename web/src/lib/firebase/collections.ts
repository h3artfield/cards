export const COLLECTIONS = {
  stores: "stores",
  storeSettings: "storeSettings",
  storeRules: "storeRules",
  adminUsers: "adminUsers",
  customers: "customers",
  orders: "orders",
  cards: "cards",
  inventory: "inventory",
  /** Lock docs for new-stock barcode claims. Not inventory and not read by the register. */
  inventoryStockClaims: "inventoryStockClaims",
  /** Replay receipts for a CSV apply. Not inventory. */
  inventoryImportReceipts: "inventoryImportReceipts",
  /** A spreadsheet run waiting for review. Not inventory until it is added. */
  intakeJobs: "intakeJobs",
  transactions: "transactions",
  tradeCreditEntries: "tradeCreditEntries",
  collectionCards: "collectionCards",
  /** Last binder total for a customer, shown immediately and then repriced. */
  collectionValueCache: "collectionValueCache",
  shopTickets: "shopTickets",
  pickupReservations: "pickupReservations",
  shopifyExportJobs: "shopifyExportJobs",
  counters: "counters",
  adminLogs: "adminLogs",
  /** Append-only notes from a manager changing an offer price. */
  offerPriceNotes: "offerPriceNotes",
  /** Append-only log of copies a clerk removed from inventory off a pickup. */
  inventoryRemovals: "inventoryRemovals",
  /** Append-only log of Missing on a pickup: who, when, and what happened to the copy. */
  pickupMissingNotes: "pickupMissingNotes",
  feedback: "feedback",
  pricechartingProductsCurrent: "pricecharting_products_current",
  cardPriceSnapshots: "card_price_snapshots",
  pricechartingImportRuns: "pricecharting_import_runs",
  pricechartingDailyReports: "pricecharting_daily_reports",
  storeEvents: "storeEvents",
  storeEventSignups: "storeEventSignups",
  inventoryImportSnapshots: "inventoryImportSnapshots",
  catalogCards: "catalogCards",
  catalogOracleCards: "catalogOracleCards",
  catalogSyncState: "catalogSyncState",
  edhrecCommanderMeta: "edhrecCommanderMeta",
  /** Overnight Magic news digest. Not inventory. */
  magicNews: "magicNews",
  /** Paper snowflakes cut by visitors. A subcollection under each store. Not inventory. */
  snowflakes: "snowflakes",
  /** Christmas pictures visitors generated. A subcollection under each store. Not inventory. */
  christmasCards: "christmasCards",
  edhrecSyncRuns: "edhrecSyncRuns",
  storeDecks: "storeDecks",
  cardCrosswalk: "cardCrosswalk",
  goldenCatalogImportRuns: "goldenCatalogImportRuns",
  catalogRulings: "catalogRulings",
  catalogRulingsStaging: "catalogRulingsStaging",
  catalogRulingsVersions: "catalogRulingsVersions",
  mtgKnowledgeSources: "mtgKnowledgeSources",
  mtgKnowledgeChunks: "mtgKnowledgeChunks",
  mtgKnowledgeAliases: "mtgKnowledgeAliases",
  mtgKnowledgeIngestionRuns: "mtgKnowledgeIngestionRuns",
  mtgKnowledgeEvaluations: "mtgKnowledgeEvaluations",
  catalogCoverageAdjudications: "catalogCoverageAdjudications",
  catalogCoverageAdjudicationSessions: "catalogCoverageAdjudicationSessions",
  /** Commander strategy + matchup intelligence (derived — NOT canonical Oracle). */
  topdeckImportRuns: "topdeckImportRuns",
  topdeckTournaments: "topdeckTournaments",
  topdeckPodGames: "topdeckPodGames",
  topdeckDeckInstances: "topdeckDeckInstances",
  topdeckPlayers: "topdeckPlayers",
  deckSemanticProfiles: "deckSemanticProfiles",
  deckStrategyAssignments: "deckStrategyAssignments",
  deckBuildJobs: "deckBuildJobs",
  customerSavedDecks: "customerSavedDecks",
  challengerApprovedDecks: "challengerApprovedDecks",
  customerEditableDecks: "customerEditableDecks",
  stockNotifyRequests: "stockNotifyRequests",
  stockNotifyPreferences: "stockNotifyPreferences",
  strategyTaxonomy: "strategyTaxonomy",
  commanderMatchupObservations: "commanderMatchupObservations",
  strategyMatchupObservations: "strategyMatchupObservations",
  commanderMatchupModels: "commanderMatchupModels",
  strategyMatchupModels: "strategyMatchupModels",
  semanticInteractionModels: "semanticInteractionModels",
  matchupModelRuns: "matchupModelRuns",
  /**
   * Canonical collectible variants. Isolated from inventory, orders, cards,
   * and Shopify. Writes require COLLECTIBLE_VARIANT_REGISTRY_WRITES=true.
   */
  collectibleVariantRegistry: "collectibleVariantRegistry",
  collectibleVariantAliases: "collectibleVariantAliases",
  collectibleVariantAssignments: "collectibleVariantAssignments",
} as const;

export const STORE_SETTINGS_DOC = "default";
export const DEFAULT_STORE_ID = "the-game-lodge";
