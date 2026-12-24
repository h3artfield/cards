import { createHash, randomUUID } from "node:crypto";
import { COLLECTIONS } from "../firebase/collections";
import { getAdminFirestore } from "../firebase/admin";
import {
  stockNotifyRequestClosed,
  stockNotifyPoolKey,
  type StockNotifyDelivery,
  type StockNotifyWaiter,
  type StockNotifyCardState,
} from "./stock-notify-match";

export type StockNotifyRequest = {
  id: string;
  customerId: string;
  customerEmail: string;
  storeId: string;
  storeSlug: string;
  cardNames: string[];
  cards: StockNotifyCardState[];
  /** True once every card was emailed and none of those copies are still held. */
  closed: boolean;
  createdAt: string;
  updatedAt?: string;
};

const memoryRequests = new Map<string, StockNotifyRequest>();

function cardsFromNames(names: string[]): StockNotifyCardState[] {
  return names.map((name) => ({ name, holding: false }));
}

function hydrate(raw: Partial<StockNotifyRequest> & { id: string }): StockNotifyRequest {
  const cardNames = (raw.cardNames ?? raw.cards?.map((card) => card.name) ?? [])
    .map((name) => name.trim())
    .filter(Boolean);
  const cards =
    raw.cards && raw.cards.length > 0
      ? raw.cards.map((card) => ({
          name: card.name,
          ...(card.notifiedAt ? { notifiedAt: card.notifiedAt } : {}),
          ...(card.stopToken ? { stopToken: card.stopToken } : {}),
          holding: Boolean(card.holding),
        }))
      : cardsFromNames(cardNames);
  return {
    id: raw.id,
    customerId: raw.customerId ?? "",
    customerEmail: raw.customerEmail ?? "",
    storeId: raw.storeId ?? "",
    storeSlug: raw.storeSlug ?? "",
    cardNames,
    cards,
    closed: Boolean(raw.closed),
    createdAt: raw.createdAt ?? new Date(0).toISOString(),
    updatedAt: raw.updatedAt,
  };
}

type Owner = Pick<StockNotifyRequest, "customerId" | "storeId">;
type Customer = Owner & Pick<StockNotifyRequest, "customerEmail" | "storeSlug">;
type Settings = { paused: boolean; muted: string[] };
type Watch = { requests: StockNotifyRequest[]; settings: Settings };
export type WatchAction = { action: "pause" | "resume" } | { action: "stop" | "watch"; name: string };
const memorySettings = new Map<string, Settings>();
const ownerKey = (o: Owner) =>
  createHash("sha256")
    .update(JSON.stringify([o.customerId, o.storeId]))
    .digest("hex");
const defaults = (): Settings => ({ paused: false, muted: [] });
const key = stockNotifyPoolKey;
const sort = (a: StockNotifyRequest, b: StockNotifyRequest) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

// Read and write the same customer's requests atomically. In particular a stale
// overnight snapshot must never undo an opt-out or send a second notification.
async function withWatch<T>(owner: Owner, apply: (w: Watch) => T): Promise<T> {
  const db = getAdminFirestore(),
    id = ownerKey(owner);
  function update(
    rows: StockNotifyRequest[],
    settings: Settings,
    save: (r: StockNotifyRequest) => void,
    saveSettings: (s: Settings) => void
  ) {
    const watch: Watch = {
      requests: rows
        .filter((r) => r.storeId === owner.storeId && r.customerId === owner.customerId)
        .sort(sort),
      settings: { paused: !!settings.paused, muted: [...settings.muted] },
    };
    const original = new Map(watch.requests.map((r) => [r.id, JSON.stringify(r.cards)]));
    const result = apply(watch);
    for (const r of watch.requests) {
      if (original.get(r.id) === JSON.stringify(r.cards)) continue;
      r.cardNames = r.cards.map((c) => c.name);
      r.closed = stockNotifyRequestClosed(r.cards);
      r.updatedAt = new Date().toISOString();
      save(r);
    }
    // Touch the preference doc on every insert, including an empty first query.
    if (
      JSON.stringify(settings) !== JSON.stringify(watch.settings) ||
      original.size !== watch.requests.length
    )
      saveSettings(watch.settings);
    return result;
  }
  if (!db) {
    if (process.env.NODE_ENV === "production") throw Error("Watchlist storage unavailable");
    return update(
      [...memoryRequests.values()].map(hydrate),
      memorySettings.get(id) ?? defaults(),
      (r) => memoryRequests.set(r.id, structuredClone(r)),
      (s) => memorySettings.set(id, s)
    );
  }
  const requests = db.collection(COLLECTIONS.stockNotifyRequests);
  const prefs = db.collection(COLLECTIONS.stockNotifyPreferences).doc(id);
  return db.runTransaction(async (tx) => {
    const [snapshot, entry] = await Promise.all([
      tx.get(requests.where("customerId", "==", owner.customerId)),
      tx.get(prefs),
    ]);
    return update(
      snapshot.docs.map((doc) => hydrate({ ...doc.data(), id: doc.id })),
      entry.exists ? (entry.data() as Settings) : defaults(),
      (r) => {
        tx.set(requests.doc(r.id), r);
      },
      (s) => {
        tx.set(prefs, s);
      }
    );
  });
}

function add(w: Watch, customer: Customer, names: string[]) {
  const seen = new Map<string, string>();
  for (const r of w.requests)
    if (!r.closed) for (const c of r.cards) if (!c.notifiedAt || c.holding) seen.set(key(c.name), r.id);
  const muted = new Set(w.settings.muted.map(key));
  const unique = new Map(names.map((n) => [key(n), n.trim()]));
  const added: string[] = [];
  let skipped = 0,
    existingId = "";
  for (const [pool, name] of unique) {
    if (muted.has(pool)) {
      skipped++;
      continue;
    }
    if (seen.has(pool)) {
      existingId = seen.get(pool)!;
      continue;
    }
    added.push(name);
  }
  if (added.length) {
    existingId = randomUUID();
    w.requests.push({
      customerId: customer.customerId,
      customerEmail: customer.customerEmail,
      storeId: customer.storeId,
      storeSlug: customer.storeSlug,
      id: existingId,
      cardNames: added,
      cards: cardsFromNames(added),
      closed: false,
      createdAt: new Date().toISOString(),
    });
  }
  return { requestId: existingId, cardCount: added.length, skipped, paused: w.settings.paused };
}

export function createStockNotifyRequest(customer: Customer & { cardNames: string[] }) {
  return withWatch(customer, (w) => add(w, customer, customer.cardNames));
}

function stop(w: Watch, name: string) {
  const pool = key(name);
  if (!w.settings.muted.some((n) => key(n) === pool)) w.settings.muted.push(name);
  // Remove all overlapping list imports, without affecting other cards.
  for (const r of w.requests)
    if (!r.closed)
      r.cards = r.cards.filter((c) => {
        if (key(c.name) !== pool) return true;
        c.holding = false;
        return !!c.notifiedAt;
      });
}
export function stockWatchlist(customer: Customer, edit?: WatchAction) {
  return withWatch(customer, (w) => {
    if (edit?.action === "pause") w.settings.paused = true;
    if (edit?.action === "resume") w.settings.paused = false;
    if (edit?.action === "stop") {
      const name = w.requests.flatMap((r) => r.cards).find((c) => key(c.name) === key(edit.name))?.name;
      if (name) stop(w, name);
    }
    if (edit?.action === "watch") {
      const name = w.settings.muted.find((n) => key(n) === key(edit.name));
      if (name) {
        w.settings.muted = w.settings.muted.filter((n) => key(n) !== key(name));
        // Re-enabling a card invalidates old emailed links for that card.
        for (const r of w.requests)
          for (const c of r.cards) if (key(c.name) === key(name)) delete c.stopToken;
        add(w, customer, [name]);
      }
    }
    const rows = new Map<string, { name: string; status: "waiting" | "sent" | "off" }>();
    // Include past deliveries so people with older emails (no opt-out link)
    // can also turn those cards off, even after the store sells out.
    for (const r of w.requests)
      for (const c of r.cards) {
        if (!c.notifiedAt) continue;
        rows.set(key(c.name), { name: c.name, status: "sent" });
      }
    for (const r of w.requests)
      if (!r.closed)
        for (const c of r.cards) {
          if (!c.notifiedAt) rows.set(key(c.name), { name: c.name, status: "waiting" });
        }
    for (const name of w.settings.muted) rows.set(key(name), { name, status: "off" });
    return {
      paused: w.settings.paused,
      cards: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
}

// A random single-card capability. GET only previews. POST explicitly confirms.
export async function emailCardStop(slug: string, id: string, token: string, confirm: boolean) {
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(id) || !/^[-a-f0-9]{36}$/.test(token)) return null;
  const db = getAdminFirestore();
  const r = db
    ? (await db.collection(COLLECTIONS.stockNotifyRequests).doc(id).get()).data()
    : memoryRequests.get(id);
  if (
    !r?.customerId ||
    !r.storeId ||
    r.storeSlug !== slug ||
    !r.cards?.some((c: StockNotifyCardState) => c.stopToken === token)
  )
    return null;
  return withWatch({ customerId: r.customerId, storeId: r.storeId }, (w) => {
    const card = w.requests.find((row) => row.id === id)?.cards.find((c) => c.stopToken === token);
    if (!card) return null;
    if (confirm) stop(w, card.name);
    return card.name;
  });
}

export async function listOpenStockNotifyRequests(): Promise<StockNotifyRequest[]> {
  const db = getAdminFirestore();
  const rows = db
    ? (await db.collection(COLLECTIONS.stockNotifyRequests).get()).docs.map((doc) =>
        hydrate({ ...doc.data(), id: doc.id })
      )
    : [...memoryRequests.values()].map(hydrate);
  return rows.filter((r) => !r.closed && r.customerId && r.customerEmail);
}

// Existing imports may contain many requests for the same player/card. Keep
// the already-notified copy, otherwise the earliest pending request.
export function prepareStockQueue(owner: Owner) {
  return withWatch(owner, (w) => {
    const muted = new Set(w.settings.muted.map(key));
    const open = w.requests.filter((r) => !r.closed);
    const winners = new Map<string, StockNotifyCardState>();
    const lastDelivery = new Map<string, string>();
    for (const r of w.requests)
      for (const c of r.cards) {
        const pool = key(c.name);
        if (c.notifiedAt && c.notifiedAt > (lastDelivery.get(pool) ?? ""))
          lastDelivery.set(pool, c.notifiedAt);
      }
    for (const r of open)
      for (const c of r.cards) {
        const pool = key(c.name);
        if (muted.has(pool) || (c.notifiedAt && !c.holding)) continue;
        // Old requests made before a delivery are already satisfied, even if
        // that copy has since sold. Preserve a later explicit re-subscription.
        if (!c.notifiedAt && (lastDelivery.get(pool) ?? "") > r.createdAt) continue;
        const prev = winners.get(pool);
        if (!prev || (!prev.notifiedAt && c.notifiedAt)) winners.set(pool, c);
      }
    for (const r of open) {
      r.cards = r.cards.filter((c) => (c.notifiedAt && !c.holding) || winners.get(key(c.name)) === c);
      if (w.settings.paused) for (const c of r.cards) c.holding = false;
    }
    return w.settings.paused ? [] : open.filter((r) => !stockNotifyRequestClosed(r.cards));
  });
}

export type Arrival = { name: string; token: string; requestId: string };
export function claimStockMessages(
  owner: Owner,
  planned: StockNotifyWaiter[],
  deliveries: StockNotifyDelivery[],
  now: string
) {
  return withWatch(owner, (w) => {
    const claimed: Arrival[] = [];
    if (w.settings.paused) return claimed;
    const muted = new Set(w.settings.muted.map(key));
    for (const r of w.requests) {
      const plan = planned.find((p) => p.id === r.id);
      if (!plan || r.closed) continue;
      const names = new Set(deliveries.find((d) => d.requestId === r.id)?.cardNames.map(key));
      for (const c of r.cards) {
        const target = plan.cards.find((t) => key(t.name) === key(c.name));
        if (!target) continue;
        if (c.notifiedAt) {
          if (target.notifiedAt === c.notifiedAt && !target.holding) c.holding = false;
          continue;
        }
        if (!names.has(key(c.name)) || muted.has(key(c.name))) continue;
        c.notifiedAt = now;
        c.holding = true;
        c.stopToken = randomUUID();
        claimed.push({ name: c.name, token: c.stopToken, requestId: r.id });
      }
    }
    return claimed;
  });
}
export function releaseFailedStockMessages(owner: Owner, claimed: Arrival[]) {
  const tokens = new Set(claimed.map((c) => c.token));
  return withWatch(owner, (w) => {
    const muted = new Set(w.settings.muted.map(key));
    for (const r of w.requests)
      r.cards = r.cards.filter((c) => {
        if (!c.stopToken || !tokens.has(c.stopToken)) return true;
        if (muted.has(key(c.name))) return false;
        delete c.notifiedAt;
        delete c.stopToken;
        c.holding = false;
        return true;
      });
  });
}
