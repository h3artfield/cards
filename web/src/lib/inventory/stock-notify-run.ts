import { getConfiguredAppUrl } from "../app-url";
import { inventoryEffectiveQuantity } from "./status";
import { sendEmail } from "../processing/notifications";
import { dataStore } from "../storage/data-store";
import { planStockNotifyRun, stockCountsByName } from "./stock-notify-match";
import {
  listOpenStockNotifyRequests,
  prepareStockQueue,
  claimStockMessages,
  releaseFailedStockMessages,
  type Arrival,
  type StockNotifyRequest,
} from "./stock-notify-store";

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function stockEmail(storeName: string, slug: string, arrivals: Arrival[]) {
  const configured = getConfiguredAppUrl();
  const base = /localhost|127\.0\.0\.1/.test(configured) ? "https://cardscanner9000.com" : configured;
  const shop = base + "/s/" + encodeURIComponent(slug);
  const lines = arrivals
    .map(({ name, requestId, token }) => {
      const query = new URLSearchParams({ id: requestId, token });
      const href =
        base + "/api/store/" + encodeURIComponent(slug) + "/inventory/stock-notify/stop?" + query;
      return (
        '<li style="margin:12px 0"><strong>' +
        escapeHtml(name) +
        '</strong> · <a href="' +
        escapeHtml(href) +
        '">Turn off alerts for this card</a></li>'
      );
    })
    .join("");
  return {
    subject:
      (arrivals.length === 1 ? arrivals[0].name + " is" : arrivals.length + " cards are") +
      " in stock at " +
      storeName,
    html:
      "<p>Back in stock at <strong>" +
      escapeHtml(storeName) +
      "</strong></p><ul>" +
      lines +
      "</ul>" +
      '<p><a href="' +
      escapeHtml(shop) +
      '/inventory">See what’s in stock</a></p>' +
      "<p>Availability can change. This email does not reserve a copy.</p>" +
      '<p><a href="' +
      escapeHtml(shop) +
      '/collection?watchlist=1">Manage watchlist or pause all restock emails</a></p>',
  };
}

export async function runStockNotifyNightly(now = new Date().toISOString()) {
  const open = await listOpenStockNotifyRequests();
  const stores = await dataStore.listStores();
  let emailed = 0,
    cards = 0,
    failed = 0;
  for (const store of stores) {
    const people = new Map(open.filter((r) => r.storeId === store.id).map((r) => [r.customerId, r]));
    if (!people.size) continue;
    const waiting: StockNotifyRequest[] = [];
    const owners = [...people.values()];
    for (let i = 0; i < owners.length; i += 8) {
      const batch = await Promise.all(owners.slice(i, i + 8).map(prepareStockQueue));
      waiting.push(...batch.flat());
    }
    if (!waiting.length) continue;
    const inventory = await dataStore.getInventory(store.id);
    const stockByName = stockCountsByName(
      inventory.map((item) => ({
        name: item.displayName || item.productName || item.title || "",
        quantity: inventoryEffectiveQuantity(item),
      }))
    );
    const plan = planStockNotifyRun({ requests: waiting, stockByName, now });
    // Claim and save before sending. An overlapping job sees the claim, and
    // the next customer's failure can't replay a successful delivery.
    for (const owner of people.values()) {
      const rows = waiting.filter((r) => r.customerId === owner.customerId);
      if (
        !rows.some(
          (r) =>
            plan.deliveries.some((d) => d.requestId === r.id) ||
            plan.requests
              .find((p) => p.id === r.id)
              ?.cards.some((c, i) => c.holding !== r.cards[i]?.holding)
        )
      )
        continue;
      const claimed = await claimStockMessages(owner, plan.requests, plan.deliveries, now);
      if (!claimed.length) continue;
      const current = rows.find((r) => r.id === claimed[0].requestId)!;
      let sent = false;
      try {
        // A saved list can predate an email change or account deletion.
        const player = await dataStore.getCustomer(owner.customerId);
        if (player?.email && (!player.storeId || player.storeId === store.id))
          sent = await sendEmail({
            to: player.email,
            ...stockEmail(store.storeName, current.storeSlug || store.storeSlug || "", claimed),
          });
      } catch {
        /* Release only this delivery. Never restore a stopped request. */
      }
      if (!sent) {
        await releaseFailedStockMessages(owner, claimed);
        failed++;
      } else {
        emailed++;
        cards += claimed.length;
      }
    }
  }
  return { stores: stores.length, emailed, cards, failed };
}
