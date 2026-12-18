import { inventoryEffectiveQuantity, isCatalogImportItem } from "../inventory/status";
import { storeDay, STORE_TIME_ZONE } from "../reports/daily-reports";
import type { InventoryItem } from "../types";
import { plural } from "./format";
import { addDays } from "./period";
import type { ShopAnswer, ShopSaleRow } from "./types";

/** Compare two complete report weeks. Keep printings, finishes and conditions separate by row. */
export function restockCheck(inventory: InventoryItem[], sales: ShopSaleRow[], now: Date) {
  const today = storeDay(now);
  const from = addDays(today, -7);
  const before = addDays(today, -14);
  const to = addDays(today, -1);
  const priorEnd = addDays(today, -8);
  const byId = new Map(inventory.map((item) => [item.id, item]));
  const grouped = new Map<string, { recent: number; prior: number; sale: ShopSaleRow }>();
  let recent = 0,
    prior = 0;
  for (const sale of sales) {
    if (sale.inferred || !Number.isSafeInteger(sale.quantity) || sale.quantity < 1) continue;
    const day = storeDay(sale.at);
    if (day < before || day > to) continue;
    const row = grouped.get(sale.inventoryItemId) ?? { recent: 0, prior: 0, sale };
    if (day >= from) {
      row.recent += sale.quantity;
      recent += sale.quantity;
      row.sale = sale;
    } else {
      row.prior += sale.quantity;
      prior += sale.quantity;
    }
    grouped.set(sale.inventoryItemId, row);
  }
  let skipped = 0;
  const checks = [];
  for (const [id, row] of grouped) {
    if (!row.recent) continue;
    const item = byId.get(id);
    if (!item || !isCatalogImportItem(item) || item.status === "withdrawn") {
      skipped++;
      continue;
    }
    const available = inventoryEffectiveQuantity(item);
    if (!Number.isSafeInteger(available)) {
      skipped++;
      continue;
    }
    if (available >= row.recent) continue;
    checks.push({ ...row, available, id });
  }
  checks.sort(
    (a, b) =>
      Number(b.available === 0) - Number(a.available === 0) ||
      b.recent - b.available - (a.recent - a.available) ||
      a.id.localeCompare(b.id),
  );
  const top = checks[0];
  const summary = top
    ? `Check ${plural(checks.length, "listing", "listings")} with fewer copies available than sold ${from} through ${to}. Start with ${top.sale.name} (${top.recent} sold, ${top.available} available).`
    : recent
      ? "No checked listing had fewer copies available than it sold in the last seven full days."
      : "No recorded sales in the last seven full days. There is no recent demand signal to rank.";
  const answer: ShopAnswer = {
    title: "Restock review",
    asOf: now.toISOString(),
    href: "/admin/reports?section=inventory",
    hrefLabel: "Check inventory",
    lines: [
      `Recorded units sold across channels (${STORE_TIME_ZONE}): ${recent} from ${from} through ${to}, versus ${prior} from ${before} through ${priorEnd}.`,
      summary,
    ],
    columns: ["Item", "Set · condition", "Sold", "Prior 7 days", "Available"],
    rows: checks
      .slice(0, 15)
      .map(({ sale, recent, prior, available }) => [
        sale.name,
        [sale.setName, sale.condition].filter(Boolean).join(" · "),
        String(recent),
        String(prior),
        String(available),
      ]),
    note: [
      checks.length > 15 ? "Showing the first 15." : "",
      skipped
        ? `Excluded ${plural(skipped, "listing", "listings")} without comparable current stock from the ranking.`
        : "",
      "Sales records can be incomplete. Inferred stock drops are excluded. Availability reflects holds across channels. Verify copies, variants and inbound orders before buying.",
    ]
      .filter(Boolean)
      .join(" "),
    how: "Compare each catalog row with its own last seven complete days. Zero available comes first, then the largest gap. These are observations only. No demand forecast, purchase quantity or order was generated.",
  };
  return { answer, summary, flagged: checks.length };
}
