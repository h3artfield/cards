/**
 * Who hears that a waited-on card is on the shelf.
 *
 * Copies go to the earliest request first. Someone already emailed still
 * holds their copy until the shelf count drops, so a later person is not
 * told about a copy that was already promised.
 */

export type StockNotifyCardState = {
  name: string;
  notifiedAt?: string;
  stopToken?: string;
  holding: boolean;
};

export type StockNotifyWaiter = {
  id: string;
  customerEmail: string;
  createdAt: string;
  cards: StockNotifyCardState[];
};

export type StockNotifyDelivery = {
  requestId: string;
  customerEmail: string;
  cardNames: string[];
};

export function normalizeStockNotifyName(name: string): string {
  return name.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");
}

/** "Sol Ring (Borderless)" waits in the same line as "Sol Ring". */
export function stockNotifyPoolKey(name: string): string {
  return normalizeStockNotifyName(name)
    .replace(/\s+\([^)]*\)\s*$/g, "")
    .trim();
}

export function stockCountsByName(
  items: Array<{ name: string; quantity: number }>
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const quantity = Math.max(0, Math.floor(item.quantity));
    const key = stockNotifyPoolKey(item.name);
    if (!key || quantity <= 0) continue;
    counts.set(key, (counts.get(key) ?? 0) + quantity);
  }
  return counts;
}

function byRequestAge(a: { request: StockNotifyWaiter }, b: { request: StockNotifyWaiter }): number {
  const created = a.request.createdAt.localeCompare(b.request.createdAt);
  if (created !== 0) return created;
  return a.request.id.localeCompare(b.request.id);
}

export function planStockNotifyRun(args: {
  requests: readonly StockNotifyWaiter[];
  stockByName: ReadonlyMap<string, number>;
  now: string;
}): { requests: StockNotifyWaiter[]; deliveries: StockNotifyDelivery[] } {
  const next = args.requests.map((request) => ({
    ...request,
    cards: request.cards.map((card) => ({ ...card })),
  }));

  const groups = new Map<string, Array<{ request: StockNotifyWaiter; card: StockNotifyCardState }>>();
  for (const request of next) {
    for (const card of request.cards) {
      const key = stockNotifyPoolKey(card.name);
      const slots = groups.get(key) ?? [];
      slots.push({ request, card });
      groups.set(key, slots);
    }
  }

  const named = new Map<string, string[]>();
  for (const [key, slots] of groups) {
    const quantity = Math.max(0, Math.floor(args.stockByName.get(key) ?? 0));
    const ordered = [...slots].sort(byRequestAge);
    if (quantity <= 0) {
      for (const slot of ordered) slot.card.holding = false;
      continue;
    }

    const holding = ordered.filter((slot) => slot.card.notifiedAt && slot.card.holding);
    const kept = new Set(holding.slice(0, quantity));
    for (const slot of holding) {
      if (!kept.has(slot)) slot.card.holding = false;
    }
    const free = quantity - kept.size;
    const pending = ordered.filter((slot) => !slot.card.notifiedAt).slice(0, free);
    for (const slot of pending) {
      slot.card.notifiedAt = args.now;
      slot.card.holding = true;
      const lines = named.get(slot.request.id) ?? [];
      lines.push(slot.card.name);
      named.set(slot.request.id, lines);
    }
  }

  const deliveries: StockNotifyDelivery[] = [];
  for (const request of next) {
    const cardNames = named.get(request.id);
    if (!cardNames?.length || !request.customerEmail.trim()) continue;
    deliveries.push({
      requestId: request.id,
      customerEmail: request.customerEmail,
      cardNames,
    });
  }

  return { requests: next, deliveries };
}

export function stockNotifyRequestClosed(cards: readonly StockNotifyCardState[]): boolean {
  return cards.every((card) => card.notifiedAt && !card.holding);
}
