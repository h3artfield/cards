/**
 * Read-only inspection of the live store and the variant registry.
 * This file has no write, delete, or update calls.
 * Run: npx tsx scripts/audit-live-registry-readonly.ts
 */
import { readFileSync } from "node:fs";
import { loadEnvLocal } from "./lib/script-env";

loadEnvLocal();

const LIVE_REVISION_AT = "2026-12-07T23:39:58.639090Z";

async function main() {
  const { getAdminFirestore } = await import("../src/lib/firebase/admin");
  const firestore = getAdminFirestore();
  if (!firestore) throw new Error("Firestore is not configured");
  const db = firestore;

  async function count(collectionName: string): Promise<number> {
    const snap = await db.collection(collectionName).count().get();
    return snap.data().count;
  }

  const registryNames = [
    "collectibleVariantRegistry",
    "collectibleVariantAliases",
    "collectibleVariantAssignments",
  ] as const;
  const counts: Record<string, number> = {};
  for (const name of registryNames) counts[name] = await count(name);
  counts.inventory = await count("inventory");
  counts.orders = await count("orders");
  counts.cards = await count("cards");

  const registry = (await db.collection("collectibleVariantRegistry").limit(50).get()).docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      createdAt: data.createdAt ?? null,
      updatedAt: data.updatedAt ?? null,
      name: data.name ?? null,
      setCode: data.setCode ?? null,
      collectorNumber: data.collectorNumber ?? null,
      finish: data.baseFinish?.value ?? null,
      finishState: data.baseFinish?.state ?? null,
      treatment: data.treatment?.labels ?? [],
      marketKind: data.market?.kind ?? null,
      automaticOfferEligible: data.automaticOfferEligible ?? null,
      fingerprintProbe: String(data.fingerprint ?? "").includes("phase4-probe"),
    };
  });
  const aliases = (await db.collection("collectibleVariantAliases").limit(50).get()).docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      variantId: data.variantId ?? null,
      createdAt: data.createdAt ?? null,
      probe: String(data.fingerprint ?? "").includes("phase4-probe"),
    };
  });
  const assignments = (await db.collection("collectibleVariantAssignments").limit(50).get()).docs.map((doc) => {
    const data = doc.data();
    return {
      cardId: doc.id,
      orderId: data.orderId ?? null,
      variantId: data.variantId ?? null,
      operator: data.operator ?? null,
      updatedAt: data.updatedAt ?? null,
      hasManual: Boolean(data.manual),
    };
  });

  const assignmentChecks = [];
  for (const row of assignments) {
    const card = await db.collection("cards").doc(row.cardId).get();
    const data = card.data() ?? {};
    assignmentChecks.push({
      cardId: row.cardId,
      cardExists: card.exists,
      orderFinish: data.finish ?? null,
      orderIdAgrees: !row.orderId || data.orderId === row.orderId,
    });
  }

  let finishEditsSinceRevision = 0;
  let logRead: "ok" | "unavailable" = "ok";
  try {
    const logs = await db.collection("adminLogs").orderBy("at", "desc").limit(80).get();
    for (const doc of logs.docs) {
      const data = doc.data();
      const at = String(data.at ?? "");
      if (at < LIVE_REVISION_AT) continue;
      const changes = data.changes as { finish?: string } | undefined;
      if (data.action === "edit_card" && changes && "finish" in changes) finishEditsSinceRevision += 1;
    }
  } catch {
    logRead = "unavailable";
  }

  const report = JSON.parse(readFileSync("scripts/fixtures/variant-phase4-report.json", "utf8")) as {
    duplicates: Array<{ key: string; rows: Array<{ id: string; quantity: number; shopifyProductId: string; purchasePrice: number | null }> }>;
    orderLinked: Array<{ inventoryId: string; barcode: string; quantity: number; shopifyProductId: string; purchasePrice: number | null }>;
  };
  const samples = [
    ...report.duplicates.slice(0, 2).flatMap((group) => group.rows.map((row) => ({
      id: row.id,
      barcode: group.key,
      quantity: row.quantity,
      shopifyProductId: row.shopifyProductId,
      purchasePrice: row.purchasePrice,
    }))),
    ...report.orderLinked.slice(0, 3).map((row) => ({
      id: row.inventoryId,
      barcode: row.barcode,
      quantity: row.quantity,
      shopifyProductId: row.shopifyProductId,
      purchasePrice: row.purchasePrice,
    })),
  ];
  const intact = [];
  for (const sample of samples) {
    const snap = await db.collection("inventory").doc(sample.id).get();
    const data = snap.data() ?? {};
    const shopify = String(data.shopifyListing?.productId ?? "");
    intact.push({
      id: sample.id,
      exists: snap.exists,
      keyAgrees: (data.cardLinkKey ?? "") === sample.barcode,
      quantityAgrees: Number(data.quantity ?? data.quantityOnHand ?? 0) === Number(sample.quantity ?? 0),
      shopifyAgrees: shopify === (sample.shopifyProductId ?? ""),
      purchasePriceAgrees: (data.purchasePrice ?? null) === (sample.purchasePrice ?? null),
      listPricePresent: typeof data.listPrice === "number",
    });
  }

  console.log(JSON.stringify({
    readOnly: true,
    wrote: false,
    counts,
    registry,
    aliases,
    assignments,
    assignmentChecks,
    finishEditsSinceRevision,
    logRead,
    intact,
  }, null, 2));
}

void main();
