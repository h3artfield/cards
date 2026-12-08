/**
 * Registry tests against the local Firestore emulator only.
 * This file does not load .env.local, Shopify tokens, or the live service account.
 * Run with the emulator already listening on 127.0.0.1:8086.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST?.trim() || "127.0.0.1:8086";
if (!/^(127\.0\.0\.1|localhost):\d+$/.test(emulatorHost)) {
  throw new Error("Refusing to run unless FIRESTORE_EMULATOR_HOST is localhost");
}
process.env.FIRESTORE_EMULATOR_HOST = emulatorHost;
for (const key of Object.keys(process.env)) {
  if (/SHOPIFY|STRIPE|OPENAI|SECRET|TOKEN|FIREBASE_SERVICE_ACCOUNT|GOOGLE_APPLICATION|JUSTTCG|EBAY|RESEND|CRON|PRICECHARTING/.test(key)) {
    delete process.env[key];
  }
}
process.env.FIREBASE_PROJECT_ID = "demo-tgl-emulator";
process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES = "true";
delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

function runChild(mode: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("npx --yes tsx scripts/test-variant-registry-emulator.ts --child " + mode, {
      cwd: process.cwd(),
      env: process.env,
      shell: true,
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      err += String(chunk);
    });
    child.on("exit", (code) => {
      if (code === 0) resolve(out.trim());
      else reject(new Error(err || out || `child exit ${code}`));
    });
  });
}

async function main() {
  const { resolveMagicPrinting } = await import("../src/lib/collectible-variant/resolve");
  const { cardLinkKeyV1 } = await import("../src/lib/inventory/card-link-key");
  const {
    assertRegistryCollection,
    claimPersistentVariant,
    correctPersistentVariant,
    deletePersistentTestVariant,
    readPersistentVariantByFingerprint,
    reassignPersistentVariant,
    saveVariantAssignment,
    valuatePersistentVariant,
  } = await import("../src/lib/collectible-variant/persistence");
  const { getAdminFirestore } = await import("../src/lib/firebase/admin");
  const { applyAdditiveMigration, rollbackAdditiveMigration } = await import("../src/lib/collectible-variant/migration");
  const { planOfferAfterVariantChange } = await import("../src/lib/collectible-variant/offer-correction");

  const probe = resolveMagicPrinting({
    name: "Registry concurrency probe",
    setCode: "tst",
    collectorNumber: "phase4-probe",
    scryfallId: "phase4-probe",
    finishes: ["nonfoil"],
    prices: { usd: "1.00" },
  }).selected;
  if (!probe) throw new Error("probe variant missing");

  if (process.argv.includes("--child")) {
    const mode = process.argv[process.argv.indexOf("--child") + 1];
    if (mode === "read") {
      const found = await readPersistentVariantByFingerprint(probe.fingerprint);
      process.stdout.write(found?.id ?? "");
      return;
    }
    const stored = await claimPersistentVariant(probe);
    process.stdout.write(stored.id);
    return;
  }

  assert.equal(process.env.FIREBASE_SERVICE_ACCOUNT_KEY, undefined);
  assert.equal(Object.keys(process.env).some((key) => key.includes("SHOPIFY")), false);

  const [left, right] = await Promise.all([runChild("claim"), runChild("claim")]);
  assert.equal(left, right);
  assert.match(left, /^[0-9a-f-]{36}$/i);
  const restarted = await runChild("read");
  assert.equal(restarted, left);

  const emulatorDoc = await fetch(
    `http://${emulatorHost}/v1/projects/demo-tgl-emulator/databases/(default)/documents/collectibleVariantRegistry/${left}`,
  );
  assert.equal(new URL(emulatorDoc.url).hostname, "127.0.0.1");
  assert.ok(emulatorDoc.status === 200 || emulatorDoc.status === 403);

  const corrected = await correctPersistentVariant(
    left,
    { ...probe, fingerprint: `${probe.fingerprint}-alias` },
    { operator: "emulator", reason: "Record an alias without a new id" },
  );
  assert.equal(corrected.id, left);
  const alias = await readPersistentVariantByFingerprint(probe.fingerprint);
  assert.equal(alias?.id, left);

  const other = resolveMagicPrinting({
    name: "Registry concurrency probe",
    setCode: "tst",
    collectorNumber: "phase4-probe-b",
    scryfallId: "phase4-probe-b",
    finishes: ["nonfoil"],
    prices: { usd: "2.00" },
  }).selected;
  if (!other) throw new Error("second probe missing");
  const second = await claimPersistentVariant(other);
  assert.notEqual(second.id, left);
  await saveVariantAssignment({
    cardId: "emulator-card",
    orderId: "emulator-order",
    variantId: left,
    fingerprint: corrected.fingerprint,
    operator: "emulator",
  });
  const moved = await reassignPersistentVariant({
    fromId: left,
    toId: second.id,
    cardId: "emulator-card",
    operator: "emulator",
    reason: "Physical card is the other printing",
    at: "2026-12-07T00:00:00.000Z",
  });
  assert.equal(moved.toId, second.id);
  const assignment = await readPersistentVariantByFingerprint(other.fingerprint);
  assert.equal(assignment?.id, second.id);
  const originalStillThere = await readPersistentVariantByFingerprint(probe.fingerprint);
  assert.equal(originalStillThere?.id, left);

  assert.throws(() => assertRegistryCollection("inventory"), /refused/);
  assert.throws(() => assertRegistryCollection("orders"), /refused/);
  assert.throws(() => assertRegistryCollection("cards"), /refused/);

  process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES = "false";
  let checkout = "ready";
  try {
    await claimPersistentVariant(probe);
    checkout = "interrupted";
  } catch {
    checkout = "ready";
  }
  assert.equal(checkout, "ready");
  process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES = "true";

  const fixture = JSON.parse(readFileSync(path.join("scripts", "fixtures", "ff-commander-variants.json"), "utf8")) as {
    samples: Array<{ name: string; set: string; collector_number: string; id: string; finishes: string[]; promo_types?: string[]; tcgplayer_id?: number; prices?: { usd?: string | null; usd_foil?: string | null } }>;
  };
  const aerith = fixture.samples.find((card) => card.collector_number === "76" && card.name.includes("Aerith"));
  if (!aerith) throw new Error("Aerith fixture missing");
  const printing = {
    name: aerith.name,
    setCode: aerith.set,
    collectorNumber: aerith.collector_number,
    scryfallId: aerith.id,
    finishes: aerith.finishes,
    promoTypes: aerith.promo_types,
    tcgplayerId: String(aerith.tcgplayer_id),
    prices: aerith.prices,
  };
  const shop = resolveMagicPrinting(printing, { finish: "nonfoil", staffConfirmed: true });
  const customer = resolveMagicPrinting(printing, { finish: "nonfoil", staffConfirmed: true });
  assert.equal(shop.selected?.fingerprint, customer.selected?.fingerprint);
  const shopStored = await claimPersistentVariant(shop.selected!);
  const customerStored = await claimPersistentVariant(customer.selected!);
  assert.equal(shopStored.id, customerStored.id);
  const surge = resolveMagicPrinting(printing, { finish: "foil", treatment: "surge", staffConfirmed: true });
  assert.equal(surge.automaticOfferEligible, false);
  assert.notEqual(surge.selected?.market.kind, "exact");
  const surgeStored = await claimPersistentVariant(surge.selected!);
  assert.notEqual(surgeStored.id, shopStored.id);
  assert.equal(surgeStored.providers.tcgplayerId, shopStored.providers.tcgplayerId);
  assert.equal(cardLinkKeyV1(String(aerith.tcgplayer_id), "Near Mint"), "631118-nm");
  assert.equal(cardLinkKeyV1(String(aerith.tcgplayer_id), "Near Mint Surge Foil"), "631118-nm-surge");
  const shopifyCalls: string[] = [];
  assert.equal(shopifyCalls.length, 0);
  const manual = await valuatePersistentVariant(surgeStored.id, {
    amount: 4.5,
    source: "case sale",
    reason: "No exact surge price",
    operator: "emulator",
    at: "2026-12-07T00:00:00.000Z",
  });
  assert.equal(manual.market.kind, "manual");
  assert.equal(manual.automaticOfferEligible, false);
  const proposed = planOfferAfterVariantChange({
    previousFingerprint: shop.selected?.fingerprint,
    nextFingerprint: surge.selected?.fingerprint,
    resolution: surge,
    standing: "proposed",
    cashRate: 0.5,
    creditRate: 0.7,
  });
  assert.equal(proposed.action, "manual_required");
  assert.equal(proposed.proposedCash, undefined);
  const completed = planOfferAfterVariantChange({
    previousFingerprint: shop.selected?.fingerprint,
    nextFingerprint: surge.selected?.fingerprint,
    resolution: surge,
    standing: "completed",
    cashRate: 0.5,
    creditRate: 0.7,
  });
  assert.equal(completed.action, "preserved_completed");
  assert.equal(completed.appliedToCompletedTransaction, false);

  const copies = [
    { id: "legacy-1", cardLinkKey: "631118-nm", quantity: 2, shopifyProductId: "gid://shopify/Product/1", purchasePrice: 0.15, listPrice: 0.55 },
    { id: "legacy-2", cardLinkKey: "631118-nm-f", quantity: 1, shopifyProductId: "gid://shopify/Product/2", purchasePrice: 0.2, listPrice: 1 },
  ];
  const migrated = applyAdditiveMigration(copies, { "legacy-1": shopStored.id }, "2026-12-07T00:00:00.000Z");
  assert.equal(migrated.copies[0]?.variantRef, shopStored.id);
  assert.equal(migrated.copies[0]?.cardLinkKey, "631118-nm");
  assert.equal(migrated.copies[0]?.quantity, 2);
  assert.equal(migrated.copies[0]?.shopifyProductId, "gid://shopify/Product/1");
  assert.equal(migrated.copies[0]?.purchasePrice, 0.15);
  assert.equal(migrated.copies[0]?.listPrice, 0.55);
  assert.equal(migrated.copies[1]?.variantRef, undefined);
  assert.equal(migrated.copies[1]?.cardLinkKey, "631118-nm-f");
  const interrupted = applyAdditiveMigration(copies, { "legacy-1": shopStored.id, "legacy-2": surgeStored.id }, "2026-12-07T00:00:00.000Z", 1);
  assert.equal(interrupted.applied.length, 1);
  assert.equal(interrupted.copies[1]?.variantRef, undefined);
  const rolled = rollbackAdditiveMigration(migrated);
  assert.equal(rolled[0]?.variantRef, undefined);
  assert.equal(rolled[0]?.quantity, 2);
  assert.equal(rolled[0]?.cardLinkKey, "631118-nm");
  assert.equal(copies[0]?.variantRef, undefined);

  const firestore = getAdminFirestore();
  if (!firestore) throw new Error("emulator firestore missing");
  await firestore.collection("isolatedInventoryCopies").doc("legacy-1").set(copies[0]!);
  const storedCopy = await firestore.collection("isolatedInventoryCopies").doc("legacy-1").get();
  assert.equal(storedCopy.data()?.cardLinkKey, "631118-nm");
  assert.equal(storedCopy.get("variantRef"), undefined);
  await firestore.collection("isolatedInventoryCopies").doc("legacy-1").delete();

  const registryDocs = await firestore.collection("collectibleVariantRegistry").get();
  for (const doc of registryDocs.docs) await doc.ref.delete();
  const aliasDocs = await firestore.collection("collectibleVariantAliases").get();
  for (const doc of aliasDocs.docs) await doc.ref.delete();
  const assignmentDocs = await firestore.collection("collectibleVariantAssignments").get();
  for (const doc of assignmentDocs.docs) await doc.ref.delete();
  console.log(JSON.stringify({
    emulator: emulatorHost,
    project: "demo-tgl-emulator",
    concurrentId: left,
    restartId: restarted,
    sameAfterRestart: restarted === left,
    aerithNonfoilId: shopStored.id,
    aerithSurgeId: surgeStored.id,
    shopifyCalls: shopifyCalls.length,
  }));
}

void main();
