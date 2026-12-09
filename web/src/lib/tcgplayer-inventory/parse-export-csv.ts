import {
  buildHeaderIndex,
  getCell,
  normalizeHeader,
  parseCsv,
  parseMoney,
  stripUtf8Bom,
} from "../shipping/csv-utils";
import type { CardCategory } from "../types";
import { buildTcgplayerListingKey } from "./listing-key";
import type { TcgplayerInventoryCsvRow } from "./types";

function parseIntQty(raw: string): number {
  const n = Number.parseInt(raw.replace(/[^0-9-]/g, ""), 10);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function mapProductLineToCategory(productLine: string): CardCategory {
  const line = productLine.trim().toLowerCase();
  if (line.includes("pokemon")) return "pokemon";
  if (line.includes("magic")) return "magic";
  if (line.includes("yugioh") || line.includes("yu-gi-oh")) return "yugioh";
  if (line.includes("sport")) return "sports";
  return "other";
}

function buildDisplayName(row: {
  title: string;
  productName: string;
  setName: string;
  number: string;
  condition: string;
}): string {
  const base =
    row.title.trim() ||
    row.productName.trim() ||
    [row.setName, row.number].filter(Boolean).join(" ");
  if (!row.condition.trim()) return base;
  return `${base} — ${row.condition.trim()}`;
}

/** Derive inventory counts from TCGplayer export columns.
 * Add to Quantity (else Total Quantity) → quantityOnHand (authoritative physical count).
 * My Store Reserve Qty → tcgplayerReportedReserve (TCGplayer reporting only; NOT an app hold).
 * quantityAvailable is computed at read time from on-hand minus app holds. */
export function resolveInventoryQuantities(
  storeReserveQty: number,
  totalQuantity: number,
): {
  quantityOnHand: number;
  tcgplayerReportedReserve: number;
  quantityAvailable: number;
  quantity: number;
} {
  const quantityOnHand = Math.max(0, totalQuantity);
  const tcgplayerReportedReserve = Math.max(0, storeReserveQty);
  const quantityAvailable = quantityOnHand;
  return {
    quantityOnHand,
    tcgplayerReportedReserve,
    quantityAvailable,
    quantity: quantityAvailable,
  };
}

/** Match headers like "TCG Low Price With Shipping" when Excel truncates the label. */
function getCellByHeaderPrefix(
  row: string[],
  headers: string[],
  index: Map<string, number>,
  prefix: string,
): string {
  const normPrefix = normalizeHeader(prefix);
  for (const header of headers) {
    const norm = normalizeHeader(header);
    if (!norm.startsWith(normPrefix)) continue;
    const idx = index.get(norm);
    if (idx != null && row[idx] != null) {
      return String(row[idx]).trim();
    }
  }
  return "";
}

function resolveTcgLowPrice(
  directLow: number,
  lowPrice: number,
  lowWithShipping: number,
): number {
  if (lowWithShipping > 0) return lowWithShipping;
  if (lowPrice > 0) return lowPrice;
  if (directLow > 0) return directLow;
  return 0;
}

function readMyStorePrice(
  row: string[],
  headers: string[],
  index: Map<string, number>,
): number {
  const raw =
    getCellByHeaderPrefix(row, headers, index, "My Store Price") ||
    getCell(
      row,
      index,
      "My Store Price",
      "MyStorePrice",
      "Store Price",
      "My Store Channel Price",
      "Saved Price",
    );
  return parseMoney(raw);
}

/**
 * Binder / in-store scans that only carry id, condition, qty and a marketplace
 * price — not a full TCGplayer kiosk export. Qty is physical shelf stock.
 */
export function isInStoreQuantityExportHeaders(headers: string[]): boolean {
  const index = buildHeaderIndex(headers);
  const hasAdd = index.has(normalizeHeader("Add to Quantity"));
  const hasId =
    index.has(normalizeHeader("TCGplayer Id")) ||
    index.has(normalizeHeader("TCGplayer ID")) ||
    index.has(normalizeHeader("TCGPlayer Id")) ||
    index.has(normalizeHeader("Product Id"));
  const hasName =
    index.has(normalizeHeader("Product Name")) ||
    index.has(normalizeHeader("ProductName")) ||
    index.has(normalizeHeader("Title"));
  const hasSplit =
    index.has(normalizeHeader("In Store")) || index.has(normalizeHeader("Online"));
  return hasAdd && hasId && !hasName && !hasSplit;
}

export function parseTcgplayerInventoryExportCsv(
  text: string,
): { rows: TcgplayerInventoryCsvRow[]; skipped: number } {
  const parsed = parseCsv(stripUtf8Bom(text));
  if (parsed.length < 2) return { rows: [], skipped: 0 };

  const headers = parsed[0]!;
  const index = buildHeaderIndex(headers);
  const hasInStore = index.has(normalizeHeader("In Store"));
  const hasOnline = index.has(normalizeHeader("Online"));
  // The store keeps its online count in Add to Quantity; Total Quantity is not its stock.
  const hasAddToQuantity = index.has(normalizeHeader("Add to Quantity"));
  const inStoreQuantityExport = isInStoreQuantityExportHeaders(headers);
  const rows: TcgplayerInventoryCsvRow[] = [];
  let skipped = 0;

  for (let i = 1; i < parsed.length; i++) {
    const row = parsed[i]!;
    const raw: Record<string, string> = {};
    headers.forEach((h, col) => {
      raw[h] = row[col] ?? "";
    });

    const tcgplayerProductId = getCell(
      row,
      index,
      "TCGplayer Id",
      "TCGplayer ID",
      "TCGPlayer Id",
      "Product Id",
      "Product ID",
    );
    if (!tcgplayerProductId) {
      skipped += 1;
      continue;
    }

    const productLine =
      getCell(row, index, "Product Line", "ProductLine") ||
      (inStoreQuantityExport ? "Magic: The Gathering" : "");
    const setName = getCell(row, index, "Set Name", "SetName", "Set");
    const productName = getCell(row, index, "Product Name", "ProductName");
    const title = getCell(row, index, "Title");
    const number = getCell(row, index, "Number", "Card Number", "CardNumber");
    const rarity = getCell(row, index, "Rarity");
    const condition = getCell(row, index, "Condition");
    const tcgMarketplacePrice = parseMoney(
      getCell(
        row,
        index,
        "TCG Marketplace Price",
        "TCGMarketplacePrice",
        "Marketplace Price",
        "Price",
      ),
    );
    let tcgMarketPrice = parseMoney(
      getCell(row, index, "TCG Market Price", "TCGMarketPrice", "Market Price"),
    );
    // Binder scans only carry marketplace price; use it for shelf rules until JustTCG fills in.
    if (tcgMarketPrice <= 0 && tcgMarketplacePrice > 0) tcgMarketPrice = tcgMarketplacePrice;
    const tcgDirectLow = parseMoney(
      getCell(row, index, "TCG Direct Low", "TCGDirectLow"),
    );
    const tcgLowPrice = parseMoney(
      getCell(row, index, "TCG Low Price", "TCGLowPrice", "Low Price"),
    );
    const tcgLowPriceWithShipping = parseMoney(
      getCellByHeaderPrefix(row, headers, index, "TCG Low Price With") ||
        getCell(
          row,
          index,
          "TCG Low Price With Shipping",
          "TCGLowPriceWithShipping",
        ),
    );
    const resolvedTcgLowPrice = resolveTcgLowPrice(
      tcgDirectLow,
      tcgLowPrice,
      tcgLowPriceWithShipping,
    );
    const quantityInStore = hasInStore
      ? parseIntQty(getCell(row, index, "In Store"))
      : inStoreQuantityExport
        ? parseIntQty(getCell(row, index, "Add to Quantity"))
        : undefined;
    const quantityOnline = hasOnline
      ? parseIntQty(getCell(row, index, "Online"))
      : inStoreQuantityExport
        ? 0
        : undefined;
    const splitSum = (quantityInStore ?? 0) + (quantityOnline ?? 0);
    // A smaller Quantity means the two columns are the same copies, not two piles.
    const statedQuantity = parseIntQty(
      getCell(row, index, "Quantity", "Total Quantity", "TotalQuantity", "Qty"),
    );
    const totalQuantity =
      hasInStore || hasOnline || inStoreQuantityExport
        ? statedQuantity > 0 && statedQuantity < splitSum
          ? statedQuantity
          : inStoreQuantityExport
            ? (quantityInStore ?? 0)
            : splitSum
        : hasAddToQuantity
          ? parseIntQty(getCell(row, index, "Add to Quantity"))
          : parseIntQty(getCell(row, index, "Total Quantity", "TotalQuantity", "Quantity"));
    const shelfLocation = getCell(row, index, "Location", "Shelf Location").trim();
    const ingestedRaw = getCell(row, index, "Ingestion Date", "Injestion Date", "Date Added").trim();
    const ingestedMs = ingestedRaw ? Date.parse(ingestedRaw) : NaN;
    const storeReserveQty = parseIntQty(
      getCell(
        row,
        index,
        "My Store Reserve Qty",
        "My Store Reserve Quantity",
        "Store Reserve Qty",
      ),
    );
    const myStorePrice = readMyStorePrice(row, headers, index);
    // Full kiosk exports: My Store Price only. Binder scans: marketplace price is the shelf cue.
    const storePrice =
      myStorePrice > 0 ? myStorePrice : inStoreQuantityExport && tcgMarketplacePrice > 0 ? tcgMarketplacePrice : 0;

    const quantities = resolveInventoryQuantities(storeReserveQty, totalQuantity);
    const listPrice = storePrice;
    const listingKey = buildTcgplayerListingKey(tcgplayerProductId, condition);
    const category = mapProductLineToCategory(productLine);

    rows.push({
      tcgplayerProductId,
      productLine,
      setName,
      productName,
      title,
      number,
      rarity,
      condition,
      tcgMarketPrice,
      tcgLowPrice: resolvedTcgLowPrice,
      totalQuantity,
      storeReserveQty,
      storePrice,
      tcgMarketplacePrice,
      listingKey,
      displayName: buildDisplayName({
        title,
        productName,
        setName,
        number,
        condition,
      }),
      category,
      quantity: quantities.quantity,
      quantityOnHand: quantities.quantityOnHand,
      tcgplayerReportedReserve: quantities.tcgplayerReportedReserve,
      quantityAvailable: quantities.quantityAvailable,
      listPrice,
      ...(hasInStore || hasOnline || inStoreQuantityExport
        ? { quantityInStore: quantityInStore ?? 0, quantityOnline: quantityOnline ?? 0 }
        : {}),
      ...(shelfLocation ? { shelfLocation } : {}),
      ...(Number.isFinite(ingestedMs) ? { ingestedAt: new Date(ingestedMs).toISOString() } : {}),
      raw,
    });
  }

  return { rows, skipped };
}
