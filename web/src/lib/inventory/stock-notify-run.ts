import { getConfiguredAppUrl } from "../app-url";
import { inventoryEffectiveQuantity } from "./status";
import { sendEmail } from "../processing/notifications";
import { dataStore } from "../storage/data-store";
import type { InventoryItem } from "../types";
import {
  planStockNotifyRun,
  stockCountsByName,
  type StockNotifyWaiter,
} from "./stock-notify-match";
import {
  listOpenStockNotifyRequests,
  saveStockNotifyRequest,
  type StockNotifyRequest,
} from "./stock-notify-store";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shopLink(slug: string): string {
  const configured = getConfiguredAppUrl();
  const base = /localhost|127\.0\.0\.1/.test(configured)
    ? "https://cardscanner9000.com"
    : configured;
  return `${base}/s/${encodeURIComponent(slug)}/inventory`;
}

function toWaiter(request: StockNotifyRequest): StockNotifyWaiter {
  return {
    id: request.id,
    customerEmail: request.customerEmail,
    createdAt: request.createdAt,
    cards: request.cards,
  };
}

async function sendArrivedEmail(args: {
  to: string;
  storeName: string;
  storeSlug: string;
  cardNames: string[];
}): Promise<boolean> {
  const lines = args.cardNames.map((name) => `<li>${escapeHtml(name)}</li>`).join("");
  const link = shopLink(args.storeSlug);
  const subject =
    args.cardNames.length === 1
      ? `${args.cardNames[0]} is in stock at ${args.storeName}`
      : `${args.cardNames.length} cards are in stock at ${args.storeName}`;
  return sendEmail({
    to: args.to,
    subject,
    html: `<p>You asked us to write when these showed up at <strong>${escapeHtml(args.storeName)}</strong>.</p>
<ul>${lines}</ul>
<p>They're on the shelf now. <a href="${escapeHtml(link)}">See what's in stock</a>.</p>
<p>— ${escapeHtml(args.storeName)}</p>`,
  });
}

export async function runStockNotifyNightly(now = new Date().toISOString()): Promise<{
  stores: number;
  emailed: number;
  cards: number;
  failed: number;
}> {
  const open = await listOpenStockNotifyRequests();
  const stores = await dataStore.listStores();
  let emailed = 0;
  let cards = 0;
  let failed = 0;

  for (const store of stores) {
    const waiting = open.filter((request) => request.storeId === store.id);
    if (waiting.length === 0) continue;
    const inventory = await dataStore.getInventory(store.id);
    const stockByName = stockCountsByName(
      inventory.map((item: InventoryItem) => ({
        name: item.displayName || item.productName || item.title || "",
        quantity: inventoryEffectiveQuantity(item),
      })),
    );
    const plan = planStockNotifyRun({
      requests: waiting.map(toWaiter),
      stockByName,
      now,
    });
    const failedIds = new Set<string>();
    for (const delivery of plan.deliveries) {
      const sent = await sendArrivedEmail({
        to: delivery.customerEmail,
        storeName: store.storeName,
        storeSlug: store.storeSlug || waiting.find((row) => row.id === delivery.requestId)?.storeSlug || "",
        cardNames: delivery.cardNames,
      });
      if (!sent) {
        failedIds.add(delivery.requestId);
        failed += 1;
        continue;
      }
      emailed += 1;
      cards += delivery.cardNames.length;
    }

    for (const planned of plan.requests) {
      if (failedIds.has(planned.id)) continue;
      const previous = waiting.find((row) => row.id === planned.id);
      if (!previous) continue;
      if (JSON.stringify(previous.cards) === JSON.stringify(planned.cards)) continue;
      await saveStockNotifyRequest({ ...previous, cards: planned.cards });
    }
  }

  return { stores: stores.length, emailed, cards, failed };
}
