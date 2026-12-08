/**
 * Read-only inventory snapshot, then local classification.
 * Writes a report file only. Does not update inventory, orders, or Shopify.
 * Run: npx tsx scripts/variant-replay-readonly.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { loadEnvLocal } from "./lib/script-env";
import { classifyCatalogReplay, type ReplayCatalogCard } from "../src/lib/collectible-variant/replay";

loadEnvLocal();
if (process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("This read-only snapshot must not run with the emulator host set.");
}

type SnapshotRow = {
  id: string;
  cardLinkKey: string;
  name: string;
  cardNumber: string;
  productId: string;
  condition: string;
  quantity: number;
  listPrice: number | null;
  shopifyProductId: string;
  orderId: string;
};

function catalogFromRaw(raw: Record<string, unknown>, productId: string): ReplayCatalogCard {
  return {
    name: String(raw.name ?? ""),
    setCode: String(raw.set ?? ""),
    collectorNumber: String(raw.collector_number ?? ""),
    scryfallId: String(raw.id ?? ""),
    lang: String(raw.lang ?? ""),
    finishes: Array.isArray(raw.finishes) ? raw.finishes.filter((row): row is string => typeof row === "string") : [],
    promoTypes: Array.isArray(raw.promo_types) ? raw.promo_types.filter((row): row is string => typeof row === "string") : [],
    prices: raw.prices as ReplayCatalogCard["prices"],
    tcgplayerId: productId,
  };
}

async function scryfallByProduct(ids: string[]): Promise<Map<string, ReplayCatalogCard>> {
  const found = new Map<string, ReplayCatalogCard>();
  const cachePath = "scripts/fixtures/scryfall-tcgplayer-cache.json";
  try {
    const cached = JSON.parse(readFileSync(cachePath, "utf8")) as Record<string, ReplayCatalogCard | null>;
    for (const [id, card] of Object.entries(cached)) {
      if (card) found.set(id, card);
    }
  } catch {
    // No cache yet.
  }
  const cache: Record<string, ReplayCatalogCard | null> = {};
  for (const [id, card] of found) cache[id] = card;
  let requests = 0;
  for (const id of ids) {
    if (cache[id] !== undefined) continue;
    let res = await fetch(`https://api.scryfall.com/cards/tcgplayer/${id}`, {
      headers: {
        "User-Agent": "CardBuyback/1.0 (+https://buyback-web-staging-rrogeqxyea-uc.a.run.app)",
        Accept: "application/json",
      },
    });
    if (res.status === 429) {
      const wait = Math.min(Number(res.headers.get("retry-after") ?? 60), 90) * 1000;
      await new Promise((resolve) => setTimeout(resolve, wait));
      res = await fetch(`https://api.scryfall.com/cards/tcgplayer/${id}`, {
        headers: { "User-Agent": "CardBuyback/1.0 (+https://buyback-web-staging-rrogeqxyea-uc.a.run.app)", Accept: "application/json" },
      });
    }
    requests += 1;
    if (res.ok) {
      const raw = (await res.json()) as Record<string, unknown>;
      const card = catalogFromRaw(raw, id);
      found.set(id, card);
      cache[id] = card;
    } else {
      cache[id] = null;
    }
    if (requests % 25 === 0) writeFileSync(cachePath, JSON.stringify(cache));
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  writeFileSync(cachePath, JSON.stringify(cache));
  return found;
}

async function main() {
  const { getAdminFirestore } = await import("../src/lib/firebase/admin");
  const firestore = getAdminFirestore();
  if (!firestore) throw new Error("Firestore is not configured");
  const snap = await firestore.collection("inventory").where("storeId", "==", "the-game-lodge").get();
  const rows: SnapshotRow[] = snap.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      cardLinkKey: String(data.cardLinkKey ?? ""),
      name: String(data.productName ?? data.displayName ?? ""),
      cardNumber: String(data.cardNumber ?? ""),
      productId: String(data.tcgplayerProductId ?? data.tcgplayerId ?? "").trim(),
      condition: String(data.tcgplayerCondition ?? data.condition ?? ""),
      quantity: Number(data.quantity ?? data.quantityOnHand ?? 0),
      listPrice: typeof data.listPrice === "number" ? data.listPrice : null,
      shopifyProductId: String(data.shopifyListing?.productId ?? ""),
      orderId: String(data.orderId ?? ""),
    };
  });
  const byKey = new Map<string, SnapshotRow[]>();
  for (const row of rows) {
    if (!row.cardLinkKey) continue;
    const list = byKey.get(row.cardLinkKey) ?? [];
    list.push(row);
    byKey.set(row.cardLinkKey, list);
  }
  const productIds = [...new Set(rows.map((row) => row.productId).filter((id) => /^\d+$/.test(id)))];
  console.log(JSON.stringify({ snapshotRows: rows.length, productIds: productIds.length }));
  const catalog = await scryfallByProduct(productIds);
  const counts: Record<string, number> = {};
  const examples: Record<string, Array<{ id: string; name: string; key: string; number: string }>> = {};
  let providerMapped = 0;
  let unresolvedVariant = 0;
  let needsStaff = 0;
  let printingAgrees = 0;
  let finishComparable = 0;
  let finishAgrees = 0;
  const started = Date.now();
  for (const row of rows) {
    const group = byKey.get(row.cardLinkKey) ?? [row];
    const products = new Set(group.map((item) => item.productId));
    const names = new Set(group.map((item) => item.name));
    const card = row.productId ? catalog.get(row.productId) : undefined;
    if (card) {
      providerMapped += 1;
      const storedNumber = row.cardNumber.trim().toLowerCase().replace(/^0+(?=\d)/, "");
      const catalogNumber = card.collectorNumber.trim().toLowerCase().replace(/^0+(?=\d)/, "");
      if (storedNumber && storedNumber === catalogNumber) printingAgrees += 1;
      const ending = row.cardLinkKey.split("-").pop();
      if (ending === "f" || ending === "nm" || ending === "lp" || ending === "mp" || ending === "hp") {
        finishComparable += 1;
        const foils = card.finishes.includes("foil");
        const nonfoils = card.finishes.includes("nonfoil");
        if ((ending === "f" && foils) || (ending !== "f" && nonfoils)) finishAgrees += 1;
      }
    }
    const findings = classifyCatalogReplay({
      cardLinkKey: row.cardLinkKey,
      cardNumber: row.cardNumber,
      text: [row.name, row.condition].join(" | "),
      listPrice: row.listPrice ?? undefined,
      duplicate: group.length > 1,
      differentProductOnKey: products.size > 1 || names.size > 1,
      catalog: card,
    });
    if (findings.includes("ambiguous_physical_finish") || findings.includes("physical_inspection")) {
      unresolvedVariant += 1;
      needsStaff += 1;
    }
    for (const finding of findings) {
      counts[finding] = (counts[finding] ?? 0) + 1;
      const list = examples[finding] ?? [];
      if (list.length < 8) list.push({ id: row.id, name: row.name, key: row.cardLinkKey, number: row.cardNumber || card?.collectorNumber || "" });
      examples[finding] = list;
    }
  }
  const report = {
    readAt: new Date().toISOString(),
    wroteInventory: false,
    rows: rows.length,
    productIds: productIds.length,
    providerMapped,
    providerCoverage: rows.length ? providerMapped / rows.length : 0,
    printingAgrees,
    finishComparable,
    finishAgrees,
    elapsedMs: Date.now() - started,
    unresolvedVariant,
    needsStaff,
    counts,
    examples,
  };
  writeFileSync("scripts/fixtures/variant-replay-report.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ rows: report.rows, productIds: productIds.length, providerMapped, counts }, null, 2));
}

void main();
