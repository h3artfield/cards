import { createHash, randomUUID } from "node:crypto";
import { getAdminFirestore } from "../firebase/admin";
import { COLLECTIONS } from "../firebase/collections";
import { singleMailbox } from "../pickup/confirmation-email";
import { defaultFromAddress } from "../processing/notifications";
import { officialArticleUrl } from "./signals";
import type { WizardsSignal } from "./types";

const HOUR = 3600000;
const subject = "POTENTIAL CARD SPIKE";
const hash = (input: string) => createHash("sha256").update(input).digest("hex");

type Pending = {
  key: string;
  alertIds: string[];
  text: string;
  routing: string;
  accepted?: number[];
  enriched: boolean;
  created: number;
  lease: string;
  until: number;
};
type Ledger = { started: number; seen: Record<string, number>; pending: Pending | null };
type Delivery = {
  status: "disabled" | "baseline" | "quiet" | "busy" | "accepted" | "expired";
  count: number;
};

function spikeAlertsEnabled() {
  return process.env.MAGIC_NEWS_SPIKE_ENABLED?.trim() === "1";
}

function clean(value: string) {
  return value
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

function candidate(signal: WizardsSignal, now: number) {
  if (signal.direction !== "up" || !signal.oracleId || !signal.cardName || !signal.rationale) return null;
  const published = Date.parse(signal.publishedAt);
  const verified = Date.parse(signal.verifiedAt);
  // Some articles provide only a calendar date, normalized by the reader to midnight UTC.
  const ageLimit = published % (24 * HOUR) === 0 ? 36 * HOUR : 24 * HOUR;
  if (
    !Number.isFinite(published) ||
    published > now ||
    now - published > ageLimit ||
    !Number.isFinite(verified) ||
    verified > now + 60000 ||
    now - verified > 6 * HOUR
  )
    return null;
  const source = officialArticleUrl(signal.sourceUrl);
  if (!source) return null;
  const id = hash(source.toLowerCase() + "|" + signal.oracleId.toLowerCase());
  const name = clean(signal.cardName);
  const query = encodeURIComponent("MTG " + name);
  const text = [
    name + (signal.format ? " · " + clean(signal.format) : ""),
    "Wizards reported — " + clean(signal.fact),
    "Why demand could rise — " + clean(signal.rationale),
    "Uncertainty — " + clean(signal.uncertainty),
    "Source — " + clean(signal.title),
    source,
    "Published " +
      (published % (24 * HOUR) === 0
        ? new Date(published).toISOString().slice(0, 10) + " (date only)"
        : new Date(published).toISOString()),
    ...(signal.effectiveAt ? ["Effective " + clean(signal.effectiveAt)] : []),
    "Verified " + new Date(verified).toISOString(),
    "",
    "TCGplayer — https://www.tcgplayer.com/search/magic/product?q=" +
      encodeURIComponent(name) +
      "&productLineName=magic",
    "eBay listings — https://www.ebay.com/sch/i.html?_nkw=" + query + "&LH_BIN=1&_sop=15",
    "Recent sold listings — https://www.ebay.com/sch/i.html?_nkw=" + query + "&LH_Sold=1&LH_Complete=1",
  ].join("\n");
  return { id, text, published, signal };
}

/** One private message per configured inbox. Never use shop settings or a request-supplied address. */
export async function deliverSpikeAlerts(signals: WizardsSignal[], now = Date.now()): Promise<Delivery> {
  if (!spikeAlertsEnabled()) return { status: "disabled", count: 0 };
  const primary = singleMailbox(process.env.MAGIC_NEWS_SPIKE_RECIPIENT);
  const raw = process.env.MAGIC_NEWS_SPIKE_SECOND_RECIPIENT?.trim();
  const second = singleMailbox(raw);
  if (!primary || (raw && !second)) throw Error("Invalid alert routing");
  const recipients = second && second.toLowerCase() !== primary.toLowerCase() ? [primary, second] : [primary];
  const token = process.env.RESEND_API_KEY?.trim();
  const db = getAdminFirestore();
  if (!token || !db) throw new Error("Spike delivery unavailable");
  const ref = db.collection(COLLECTIONS.magicNews).doc("spikeDelivery");
  const items = new Map<string, NonNullable<ReturnType<typeof candidate>>>();
  for (const signal of signals) {
    const row = candidate(signal, now);
    if (row && !items.has(row.id)) items.set(row.id, row);
  }

  const lease = randomUUID();
  const from = defaultFromAddress();
  const routing = hash(from + "|" + recipients.join("|"));
  const result = await db.runTransaction(async (tx) => {
    const state = (await tx.get(ref)).data() as Ledger | undefined;
    const delivery = (status: Delivery["status"]): Delivery => ({ status, count: 0 });
    if (!state) {
      const seen = Object.fromEntries([...items.keys()].map((id) => [id, now]));
      tx.create(ref, { started: now, seen, pending: null });
      return delivery("baseline");
    }
    let pending = state.pending;
    if (pending && pending.until > now) return delivery("busy");
    // A duplicate retry beyond the provider's 24-hour idempotency window is unsafe.
    if (pending && now - pending.created >= 23 * HOUR) {
      tx.update(ref, { pending: null, lastExpired: now });
      return delivery("expired");
    }
    if (!pending) {
      const fresh = [...items.values()]
        .filter((item) => !state.seen[item.id])
        .sort((a, b) => b.published - a.published)
        .slice(0, 25);
      if (!fresh.length) return delivery("quiet");
      const ids = fresh.map((item) => item.id);
      const text = [
        "Possible upward price move based on Wizards news. Prices and availability are unverified.",
        "Compare the same printing, condition, language and shipping against pre-announcement sales. No earlier price or future gain is guaranteed.",
        "Detected " + new Date(now).toISOString(),
        ...fresh.map((item) => item.text),
      ].join("\n\n");
      pending = {
        key: hash(ids.join("|")),
        alertIds: ids,
        text,
        routing,
        enriched: false,
        created: now,
        lease,
        until: now + 120000,
      };
    } else {
      if (pending.routing !== routing) throw new Error("Pending mail routing changed");
      pending = { ...pending, lease, until: now + 120000 };
    }
    // Retain identities well beyond the publication window without growing the document forever.
    const seen = Object.fromEntries(Object.entries(state.seen).filter(([, at]) => now - at < 96 * HOUR));
    for (const id of pending.alertIds) seen[id] = now;
    tx.update(ref, { pending, seen });
    return pending;
  });
  if ("status" in result) return result;
  if (!result.enriched) {
    // No provider I/O inside a retriable transaction. Only the winner looks up fresh listings.
    // Freeze the final text before submitting to Resend so a retry has the exact same body.
    const checks = await Promise.all(
      result.alertIds.slice(0, 4).map(async (id) => {
        const item = items.get(id);
        if (!item) return "";
        try {
          const { findSpikeListings } = await import("./listing-check");
          const lines = await findSpikeListings(item.signal);
          return lines.length ? [clean(item.signal.cardName) + " — listing check", ...lines].join("\n") : "";
        } catch {
          return "";
        }
      }),
    );
    result.text = [result.text, ...checks.filter(Boolean)].join("\n\n");
    result.enriched = true;
    const owned = await db.runTransaction(async (tx) => {
      const state = (await tx.get(ref)).data() as Ledger;
      if (state.pending?.lease !== lease) return false;
      tx.update(ref, { pending: result });
      return true;
    });
    if (!owned) return { status: "busy", count: 0 };
  }
  const accepted = new Set(result.accepted ?? []);
  for (const [index, to] of recipients.entries()) {
    if (accepted.has(index)) continue;
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        "Idempotency-Key": "magic-news/" + result.key + (index ? "/" + index : ""),
      },
      body: JSON.stringify({ to, from, subject, text: result.text }),
    });
    if (!response.ok || !(await response.json()).id) throw new Error("Spike email was not acknowledged");
    accepted.add(index);
    const owned = await db.runTransaction(async (tx) => {
      const state = (await tx.get(ref)).data() as Ledger;
      if (state.pending?.lease !== lease) return false;
      tx.update(
        ref,
        accepted.size === recipients.length
          ? { pending: null, lastAccepted: now }
          : { pending: { ...state.pending, accepted: [...accepted] } },
      );
      return true;
    });
    if (!owned) return { status: "busy", count: 0 };
  }
  return { status: "accepted", count: result.alertIds.length };
}
