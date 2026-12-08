/**
 * Boots the Next.js app against the Firestore emulator and runs the release
 * workflows over HTTP. Production .env.local values are not passed through.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const STORE = "phase5-gate";
const SLUG = "phase5-gate";
const CUSTOMER_ID = "phase5-gate-customer";
const SECRET = "isolated-phase5-secret";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("No port"));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

function envKeys(file: string): string[] {
  const keys: string[] = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=/);
    if (match) keys.push(match[1]!);
  }
  return keys;
}

function childEnv(port: number, fetchLog: string): NodeJS.ProcessEnv {
  const envFile = path.join(ROOT, ".env.local");
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    PATHEXT: process.env.PATHEXT,
    SystemRoot: process.env.SystemRoot,
    SYSTEMROOT: process.env.SYSTEMROOT,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    APPDATA: process.env.APPDATA,
    LOCALAPPDATA: process.env.LOCALAPPDATA,
    USERPROFILE: process.env.USERPROFILE,
    HOME: process.env.HOME,
    COMSPEC: process.env.COMSPEC,
  };
  for (const key of envKeys(envFile)) env[key] = "isolated-blocked";
  for (const key of Object.keys(env)) {
    if (/SECRET|TOKEN|PASSWORD|PRIVATE|CREDENTIAL|API_KEY/i.test(key)) delete env[key];
  }
  Object.assign(env, {
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:8086",
    ADMIN_SESSION_SECRET: SECRET,
    CUSTOMER_SESSION_SECRET: SECRET,
    OPENAI_API_KEY: "isolated-mock-openai",
    ISOLATED_APP_TEST: "1",
    ISOLATED_FETCH_LOG: fetchLog,
    ORDER_PROCESSING_WORKER: "cloud_run_job",
    COLLECTIBLE_VARIANT_REGISTRY_WRITES: "false",
    COLLECTIBLE_VARIANT_STAFF_SELECTION: "true",
    COLLECTIBLE_VARIANT_INVENTORY_REFS: "false",
    NEXT_TELEMETRY_DISABLED: "1",
    NODE_OPTIONS: `--require ${path.join(ROOT, "scripts", "isolated-fetch-preload.cjs")}`,
    PORT: String(port),
  });
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
  delete env.FIREBASE_SERVICE_ACCOUNT;
  const packed = JSON.stringify(env);
  if (/shpat_|sk_live_|sk_test_|AIza|ya29\./.test(packed)) {
    throw new Error("Isolated environment still contains a live credential");
  }
  if (env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8086") {
    throw new Error("Firestore emulator host was not loopback");
  }
  return env;
}

async function waitForServer(port: number, child: ChildProcess): Promise<void> {
  const started = Date.now();
  let output = "";
  child.stdout?.on("data", (chunk) => { output += chunk.toString(); });
  child.stderr?.on("data", (chunk) => { output += chunk.toString(); });
  while (Date.now() - started < 180000) {
    if (child.exitCode != null) throw new Error(`Next exited ${child.exitCode}\n${output.slice(-2000)}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health/firestore`);
      if (res.status < 500) return;
    } catch { /* not up */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Next did not start\n${output.slice(-2000)}`);
}

function csv(rows: string[]): string {
  return [
    "TCGplayer Id,Product Line,Product Name,Title,Number,Set Name,Condition,Add to Quantity,TCG Market Price",
    ...rows,
  ].join("\n");
}

async function main() {
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8086";
  process.env.ADMIN_SESSION_SECRET = SECRET;
  process.env.CUSTOMER_SESSION_SECRET = SECRET;
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const failures: string[] = [];
  const fail = (name: string, detail?: unknown) => failures.push(`${name}${detail != null ? `: ${JSON.stringify(detail)}` : ""}`);
  const port = await freePort();
  const fetchLog = path.join(process.env.TEMP ?? ROOT, "phase5-isolated-fetch.log");
  writeFileSync(fetchLog, "");
  const env = childEnv(port, fetchLog);

  const { dataStore } = await import("../src/lib/storage/data-store");
  const { encryptSecret } = await import("../src/lib/crypto/secret-encryption");
  const { createAdminSessionToken } = await import("../src/lib/auth/admin-session");
  const { createCustomerSessionToken } = await import("../src/lib/auth/customer-session");
  const { DEFAULT_STORE_SETTINGS } = await import("../src/lib/constants");
  const { requireFirestore } = await import("../src/lib/firebase/admin");
  const { isCardIncludedInClerkOffer } = await import("../src/lib/processing/card-buy-decision");

  if (DEFAULT_STORE_SETTINGS.defaultTradePercent !== 0.7 || DEFAULT_STORE_SETTINGS.defaultCashPercent !== 0.5) {
    fail("default rates");
  }

  const db = requireFirestore();
  for (const name of ["inventory", "inventoryStockClaims", "inventoryImportReceipts", "orders", "cards"]) {
    const snap = await db.collection(name).where("storeId", "==", STORE).get();
    for (const doc of snap.docs) await doc.ref.delete();
  }
  const now = new Date().toISOString();
  await dataStore.saveStore({
    ...DEFAULT_STORE_SETTINGS,
    id: STORE,
    storeName: "Phase 5 Gate",
    storeSlug: SLUG,
    ownerEmail: "owner@example.test",
    defaultCashPercent: 0.5,
    defaultTradePercent: 0.7,
    shopifyIntegration: {
      enabled: true,
      authMethod: "legacy_admin_token",
      shopDomain: "mock-shop.myshopify.com",
      accessTokenEncrypted: encryptSecret("isolated-mock-token"),
      defaultLocationId: "gid://shopify/Location/1",
      defaultProductStatus: "ACTIVE",
      publishOnlineStore: false,
      publishShopChannel: false,
      priceStrategy: "manual",
      connectedAt: now,
    },
  });
  await dataStore.upsertCustomer({
    id: CUSTOMER_ID,
    role: "customer",
    firstName: "Phase",
    lastName: "Five",
    email: "phase5-gate@example.test",
    phone: "5550100",
    storeId: STORE,
    emailVerified: true,
    authProviders: ["email"],
    createdAt: now,
    updatedAt: now,
  });

  const adminToken = createAdminSessionToken({
    userId: "phase5-staff",
    email: "staff@example.test",
    role: "platform",
    activeStoreId: STORE,
  });
  const customerToken = createCustomerSessionToken({
    customerId: CUSTOMER_ID,
    email: "phase5-gate@example.test",
    role: "customer",
  });
  const adminHeaders = { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" };
  const customerHeaders = { Authorization: `Bearer ${customerToken}`, "Content-Type": "application/json" };

  const envFile = path.join(ROOT, ".env.local");
  const envHold = path.join(ROOT, ".env.local.isolated-hold");
  renameSync(envFile, envHold);
  const serverLog = path.join(process.env.TEMP ?? ROOT, "phase5-isolated-next.log");
  const serverStream = createWriteStream(serverLog);
  const child = spawn("npx", ["next", "dev", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: ROOT,
    env,
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.pipe(serverStream);
  child.stderr?.pipe(serverStream);
  const base = `http://127.0.0.1:${port}`;
  const timings: Record<string, number> = {};
  async function hit(name: string, url: string, init?: RequestInit) {
    const started = Date.now();
    const res = await fetch(url, init);
    timings[name] = Date.now() - started;
    const text = await res.text();
    let body: unknown = text;
    try { body = text ? JSON.parse(text) : null; } catch { /* text */ }
    return { status: res.status, body: body as Record<string, unknown> };
  }

  try {
    await waitForServer(port, child);

    const search = await hit("search", `${base}/api/admin/inventory/scryfall-search?q=${encodeURIComponent("Aerith, Last Ancient")}`, { headers: adminHeaders });
    const searchText = JSON.stringify(search.body);
    if (search.status !== 200 || !searchText.includes("76")) fail("search", { status: search.status, body: searchText.slice(0, 300) });

    const ordinary = await hit("shop-create", `${base}/api/admin/inventory/manual-add`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        displayName: "Counterspell",
        setName: "2x2",
        cardNumber: "49",
        category: "magic",
        condition: "NM",
        finish: "nonfoil",
        quantity: 1,
        price: 2.5,
        scryfallId: "b5b2b5c6-7c7a-4e3a-9c1a-counterspell49",
        channel: "instore",
      }),
    });
    const ordinaryItem = ordinary.body.item as { cardLinkKey?: string; shopifyListing?: { productId?: string }; quantity?: number } | undefined;
    if (ordinary.status !== 200 || ordinaryItem?.cardLinkKey !== "285681-nm") fail("ordinary inventory", { status: ordinary.status, item: ordinaryItem, error: ordinary.body.error });
    if (!ordinaryItem?.shopifyListing?.productId) fail("ordinary shopify", ordinaryItem?.shopifyListing);

    const surgeAdd = await hit("shop-surge", `${base}/api/admin/inventory/manual-add`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        displayName: "Aerith, Last Ancient",
        setName: "fic",
        cardNumber: "76",
        category: "magic",
        condition: "NM",
        finish: "foil",
        treatment: "Surge Foil",
        quantity: 1,
        price: 4,
        scryfallId: "d041a51c-9a28-4b32-9da3-0f06807959f1",
        channel: "instore",
      }),
    });
    const surgeItem = surgeAdd.body.item as { id?: string; cardLinkKey?: string; cardNumber?: string; shopifyListing?: { productId?: string } } | undefined;
    if (surgeAdd.status !== 200 || surgeItem?.cardLinkKey !== "631118-nm-surge" || surgeItem?.cardNumber !== "76") {
      fail("surge inventory", { status: surgeAdd.status, item: surgeItem, error: surgeAdd.body.error });
    }
    const surgeQr = await hit("surge-qr", `${base}/api/store/${SLUG}/inventory/card?key=631118-nm-surge`);
    const qrItem = (surgeQr.body.item as { cardLinkKey?: string; collectorNumber?: string } | undefined) ?? surgeQr.body as { cardLinkKey?: string; collectorNumber?: string };
    if (surgeQr.status !== 200 || qrItem?.cardLinkKey !== "631118-nm-surge" || qrItem?.collectorNumber !== "76") fail("surge qr", { status: surgeQr.status, body: surgeQr.body });

    const missingPrice = await hit("surge-no-price", `${base}/api/admin/inventory/manual-add`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        displayName: "Aerith, Last Ancient",
        cardNumber: "76",
        finish: "foil",
        treatment: "Surge Foil",
        scryfallId: "d041a51c-9a28-4b32-9da3-0f06807959f1",
      }),
    });
    if (missingPrice.status !== 400) fail("specialty without price", missingPrice.status);

    const camera = await hit("camera", `${base}/api/scan-index/identify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ frontImageUrl: "https://fixture.isolated.test/aerith.jpg" }),
    });
    const identified = camera.body.card as { cardNumber?: string; setCode?: string; name?: string } | undefined;
    if (camera.status !== 200 || camera.body.matched !== true || identified?.cardNumber !== "76" || identified?.setCode !== "fic") {
      fail("camera", { status: camera.status, body: camera.body });
    }
    const ordinaryCamera = await hit("camera-ordinary", `${base}/api/scan-index/identify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ frontImageUrl: "https://fixture.isolated.test/counterspell.jpg" }),
    });
    const ordinaryIdentified = ordinaryCamera.body.card as { cardNumber?: string; name?: string } | undefined;
    if (ordinaryIdentified?.name !== "Counterspell" || ordinaryIdentified?.cardNumber !== "49") fail("ordinary camera", ordinaryCamera.body);

    const orderRes = await hit("customer-order", `${base}/api/orders`, {
      method: "POST",
      headers: customerHeaders,
      body: JSON.stringify({ storeSlug: SLUG }),
    });
    const order = orderRes.body.order as { id?: string } | undefined;
    if (orderRes.status !== 200 || !order?.id) fail("customer order", orderRes.body);
    const orderId = order?.id ?? "";
    const cardRes = await hit("customer-card", `${base}/api/cards`, {
      method: "POST",
      headers: customerHeaders,
      body: JSON.stringify({
        orderId,
        itemType: "raw",
        frontImageUrl: "https://fixture.isolated.test/aerith.jpg",
        category: "magic",
        detectedName: "Aerith, Last Ancient",
        setName: "fic",
        cardNumber: "76",
        catalogSource: "scryfall",
        catalogId: "d041a51c-9a28-4b32-9da3-0f06807959f1",
      }),
    });
    const card = cardRes.body.card as { id?: string; cardNumber?: string } | undefined;
    if (!card?.id || card.cardNumber !== "76") fail("customer card", cardRes.body);
    await hit("submit", `${base}/api/orders/${orderId}/submit`, { method: "POST", headers: customerHeaders });
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const view = await hit(`wait-${attempt}`, `${base}/api/orders/${orderId}`, { headers: adminHeaders });
      const row = ((view.body.cards as Array<Record<string, unknown>> | undefined) ?? []).find((entry) => entry.id === card?.id);
      if (row?.pricingJson || row?.status === "processed" || row?.status === "manual_review") break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    const candidates = await hit("candidates", `${base}/api/admin/variants`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ action: "candidates", cards: [{ cardId: card?.id, scryfallId: "d041a51c-9a28-4b32-9da3-0f06807959f1" }] }),
    });
    const options = ((candidates.body.results as Array<{ options?: Array<{ treatment?: string; priceKind?: string; fingerprint?: string; setAndNumber?: string }> }> | undefined)?.[0]?.options) ?? [];
    const surgeChoice = options.find((option) => option.treatment === "Surge Foil");
    const nonfoilChoice = options.find((option) => option.treatment === "None" && option.priceKind === "exact");
    if (!surgeChoice || surgeChoice.priceKind === "exact" || !nonfoilChoice || !String(surgeChoice.setAndNumber).includes("76")) {
      fail("finish candidates", options);
    }
    const confirmed = await hit("confirm", `${base}/api/admin/variants`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        action: "confirm",
        cardId: card?.id,
        orderId,
        fingerprint: surgeChoice?.fingerprint,
        scryfallId: "d041a51c-9a28-4b32-9da3-0f06807959f1",
        operator: "phase5-staff",
      }),
    });
    if (confirmed.body.persisted !== false || confirmed.body.treatment !== "Surge Foil") fail("confirm without registry", confirmed.body);

    const held = await hit("hold", `${base}/api/admin/orders/${orderId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ cardUpdates: [{ id: card?.id, finish: "foil", staffDecision: "yes" }] }),
    });
    const heldCard = ((held.body?.cards as Array<Record<string, unknown>> | undefined) ?? []).find((row) => row.id === card?.id);
    if (held.status !== 200 || heldCard?.offerValuation !== "unavailable" || heldCard?.staffDecision !== "no" || heldCard?.offerHold !== "manual_price" || heldCard?.cashOffer !== 0) {
      fail("unavailable hold", { status: held.status, card: heldCard, error: held.body?.error ?? held.body });
    }
    if (heldCard && isCardIncludedInClerkOffer(heldCard as never)) fail("legacy would purchase unavailable");
    const refused = await hit("refuse-purchase", `${base}/api/admin/orders/${orderId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ action: "complete_purchase", offerType: "cash" }),
    });
    if (refused.status !== 400) fail("refused purchase", refused.body);
    const forcedYes = await hit("forced-yes", `${base}/api/admin/orders/${orderId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ cardUpdates: [{ id: card?.id, staffDecision: "yes" }] }),
    });
    if (forcedYes.status !== 400) fail("forced yes", forcedYes.body);

    const manual = await hit("manual", `${base}/api/admin/orders/${orderId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({
        priceNote: "Manual value for this surge copy only.",
        cardUpdates: [{ id: card?.id, marketPrice: 10, recordManualValue: true, staffDecision: "yes" }],
      }),
    });
    const priced = ((manual.body.cards as Array<Record<string, unknown>> | undefined) ?? []).find((row) => row.id === card?.id);
    const manualRecord = priced?.manualValuation as { operator?: string; reason?: string; amount?: number; variantFingerprint?: string } | undefined;
    if (priced?.offerValuation !== "manual" || priced?.cashOffer !== 5 || priced?.tradeOffer !== 7 || manualRecord?.amount !== 10 || !manualRecord?.operator || !manualRecord?.reason || !priced?.variantFingerprint) {
      fail("manual valuation", priced);
    }
    const purchased = await hit("purchase", `${base}/api/admin/orders/${orderId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ action: "complete_purchase", offerType: "cash" }),
    });
    const paid = purchased.body.order as { status?: string; purchaseAmount?: number } | undefined;
    if (purchased.status !== 200 || paid?.status !== "paid" || paid?.purchaseAmount !== 5) fail("purchase", { status: purchased.status, order: paid, error: purchased.body.error });
    const shelved = await hit("shelve", `${base}/api/admin/orders/${orderId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ action: "add_to_inventory", channels: { [card?.id ?? ""]: "instore" } }),
    });
    const line = ((shelved.body.shelveLines as Array<{ inventoryItemId?: string; ok?: boolean; warning?: string }> | undefined) ?? [])[0];
    if (!line?.ok || !line.inventoryItemId) fail("shelve", { status: shelved.status, body: shelved.body });
    const shelvedQr = line?.inventoryItemId
      ? await hit("shelved-qr", `${base}/api/store/${SLUG}/inventory/card?key=631118-nm-surge`)
      : { status: 0, body: {} as Record<string, unknown> };
    const shelf = ((shelvedQr.body.item as { quantity?: number; cardLinkKey?: string; collectorNumber?: string } | undefined) ?? shelvedQr.body) as { quantity?: number; cardLinkKey?: string; collectorNumber?: string };
    const shelvedRow = line?.inventoryItemId ? await dataStore.getInventoryItem(line.inventoryItemId) : null;
    if (shelf.quantity == null && (shelf as { qty?: number }).qty != null) shelf.quantity = (shelf as { qty?: number }).qty;
    if (shelf?.cardLinkKey !== "631118-nm-surge" || shelf?.collectorNumber !== "76" || !shelvedRow?.shopifyListing?.productId || shelvedRow.cardNumber !== "76") fail("shelved variant", { shelf, shopify: shelvedRow?.shopifyListing, number: shelvedRow?.cardNumber });
    const again = await hit("shelve-again", `${base}/api/admin/orders/${orderId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ action: "add_to_inventory" }),
    });
    const againQr = await hit("shelved-qr-2", `${base}/api/store/${SLUG}/inventory/card?key=631118-nm-surge`);
    const againItem = ((againQr.body.item as { quantity?: number; qty?: number } | undefined) ?? againQr.body) as { quantity?: number; qty?: number };
    if (againItem.quantity == null && againItem.qty != null) againItem.quantity = againItem.qty;
    if ((againItem?.quantity ?? 0) !== (shelf?.quantity ?? 0)) fail("repeat shelve", { before: shelf?.quantity, after: againItem?.quantity, warning: again.body.shelveWarnings });

    const preserved = await hit("preserve", `${base}/api/admin/orders/${orderId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ cardUpdates: [{ id: card?.id, finish: "nonfoil" }] }),
    });
    const preservedOrder = preserved.body.order as { purchaseAmount?: number } | undefined;
    if (preservedOrder?.purchaseAmount !== 5) fail("paid amount changed", preservedOrder);

    const zeroOrder = await hit("zero-order", `${base}/api/orders`, { method: "POST", headers: customerHeaders, body: JSON.stringify({ storeSlug: SLUG }) });
    const zeroId = (zeroOrder.body.order as { id?: string } | undefined)?.id ?? "";
    const zeroCard = await hit("zero-card", `${base}/api/cards`, {
      method: "POST",
      headers: customerHeaders,
      body: JSON.stringify({ orderId: zeroId, itemType: "raw", frontImageUrl: "https://fixture.isolated.test/counterspell.jpg", category: "magic", detectedName: "Counterspell", cardNumber: "49", catalogId: "b5b2b5c6-7c7a-4e3a-9c1a-counterspell49", catalogSource: "scryfall" }),
    });
    const zeroCardId = (zeroCard.body.card as { id?: string } | undefined)?.id;
    const zeroManual = await hit("zero-manual", `${base}/api/admin/orders/${zeroId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ priceNote: "This copy is bulk.", cardUpdates: [{ id: zeroCardId, marketPrice: 0, recordManualValue: true, staffDecision: "yes" }] }),
    });
    const zeroPriced = ((zeroManual.body.cards as Array<Record<string, unknown>> | undefined) ?? [])[0];
    if (zeroPriced?.offerValuation !== "manual" || zeroPriced?.cashOffer !== 0) fail("manual zero", zeroPriced);
    const zeroPaid = await hit("zero-purchase", `${base}/api/admin/orders/${zeroId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ action: "complete_purchase", offerType: "cash" }),
    });
    const zeroPaidOrder = zeroPaid.body.order as { status?: string; purchaseAmount?: number } | undefined;
    if (zeroPaid.status !== 200 || zeroPaidOrder?.purchaseAmount !== 0) fail("accepted manual zero", { status: zeroPaid.status, order: zeroPaidOrder, error: zeroPaid.body.error });

    const hosts = readFileSync(fetchLog, "utf8");
    if (!hosts.includes("api.openai.com") || !hosts.includes("api.scryfall.com") || !hosts.includes("mock-shop.myshopify.com")) fail("mocked hosts", hosts);
    if (/myshopify\.com/.test(hosts) && !hosts.split(/\r?\n/).filter(Boolean).every((host) => host === "api.openai.com" || host === "api.scryfall.com" || host === "mock-shop.myshopify.com" || host === "blocked-host")) {
      fail("unexpected host", hosts);
    }

    const file = csv([
      "285681,Magic,Counterspell,Counterspell,49,Double Masters 2022,Near Mint,1,1.25",
      "631118,Magic,Aerith Last Ancient,Aerith Last Ancient Surge Foil,76,Final Fantasy Commander,Near Mint Surge Foil,1,0",
      "92948,Magic,Italian Card,Italian Card,18,Set,Lightly Played Italian,1,1",
    ]);
    const applied = await hit("csv", `${base}/api/admin/inventory/tcgplayer-import/apply`, {
      method: "POST",
      headers: { ...adminHeaders, "Idempotency-Key": "phase5-csv-1" },
      body: JSON.stringify({ csv: file, mode: "add", skipConflicts: true }),
    });
    const outcomes = (applied.body.result as { rowOutcomes?: Array<{ action?: string; tcgplayerProductId?: string }>; conflicts?: number } | undefined)?.rowOutcomes ?? [];
    if (applied.status !== 200) fail("csv apply", { status: applied.status, error: applied.body.error });
    const createdSurge = outcomes.find((row) => row.tcgplayerProductId === "631118");
    const createdItalian = outcomes.find((row) => row.tcgplayerProductId === "92948");
    if (createdSurge?.action !== "created" && createdSurge?.action !== "increased") fail("csv surge", outcomes);
    if (createdItalian?.action !== "created") fail("csv language", outcomes);
    const italianQr = await hit("italian-qr", `${base}/api/store/${SLUG}/inventory/card?key=92948-lp-it`);
    const italianPublic = (italianQr.body.item as { cardLinkKey?: string } | undefined) ?? italianQr.body as { cardLinkKey?: string };
    if (italianPublic?.cardLinkKey !== "92948-lp-it") fail("language suffix", italianQr.body);

    const beforeRetry = await hit("before-retry", `${base}/api/store/${SLUG}/inventory/card?key=92948-lp-it`);
    const beforePublic = (beforeRetry.body.item as { qty?: number; quantity?: number } | undefined) ?? beforeRetry.body as { qty?: number; quantity?: number };
    const beforeQty = beforePublic.quantity ?? beforePublic.qty;
    const retried = await hit("csv-retry", `${base}/api/admin/inventory/tcgplayer-import/apply`, {
      method: "POST",
      headers: { ...adminHeaders, "Idempotency-Key": "phase5-csv-1" },
      body: JSON.stringify({ csv: file, mode: "add", skipConflicts: true }),
    });
    const afterRetry = await hit("after-retry", `${base}/api/store/${SLUG}/inventory/card?key=92948-lp-it`);
    const afterPublic = (afterRetry.body.item as { qty?: number; quantity?: number } | undefined) ?? afterRetry.body as { qty?: number; quantity?: number };
    const afterQty = afterPublic.quantity ?? afterPublic.qty;
    if (retried.status !== 200 || afterQty !== beforeQty) fail("csv retry", { beforeQty, afterQty, status: retried.status });

    await dataStore.saveInventoryItem({
      id: "ambiguous-f",
      storeId: STORE,
      displayName: "Mystery Card",
      category: "magic",
      quantity: 1,
      quantityOnHand: 1,
      quantityAvailable: 1,
      status: "on_hand",
      cardLinkKey: "700001-nm-f",
      tcgplayerProductId: "700001",
      tcgplayerCondition: "Near Mint",
      condition: "NM",
      cardNumber: "1",
      setName: "Set",
      shopifyListing: { productId: "gid://shopify/Product/legacy", variantId: "gid://shopify/ProductVariant/legacy", inventoryItemId: "gid://shopify/InventoryItem/legacy" },
      acquiredAt: now,
    } as never);
    await dataStore.saveInventoryItem({
      id: "dup-a",
      storeId: STORE,
      displayName: "Duplicate A",
      category: "magic",
      quantity: 1,
      quantityOnHand: 1,
      quantityAvailable: 1,
      status: "on_hand",
      cardLinkKey: "700002-nm",
      tcgplayerProductId: "700002",
      tcgplayerCondition: "Near Mint",
      condition: "NM",
      cardNumber: "2",
      setName: "Set",
      acquiredAt: now,
    } as never);
    await dataStore.saveInventoryItem({
      id: "dup-b",
      storeId: STORE,
      displayName: "Duplicate B",
      category: "magic",
      quantity: 2,
      quantityOnHand: 2,
      quantityAvailable: 2,
      status: "on_hand",
      cardLinkKey: "700002-nm",
      tcgplayerProductId: "700002",
      tcgplayerCondition: "Near Mint",
      condition: "NM",
      cardNumber: "2",
      setName: "Set",
      acquiredAt: now,
    } as never);
    const conflictFile = csv([
      "700001,Magic,Mystery Card,Mystery Card,1,Set,Near Mint Foil,1,1",
      "700002,Magic,Duplicate,Duplicate,2,Set,Near Mint,1,1",
      "92948,Magic,Italian Card,Italian Card,18,Set,Lightly Played Italian,1,1",
    ]);
    const conflicts = await hit("csv-conflicts", `${base}/api/admin/inventory/tcgplayer-import/apply`, {
      method: "POST",
      headers: { ...adminHeaders, "Idempotency-Key": "phase5-csv-2" },
      body: JSON.stringify({ csv: conflictFile, mode: "add", skipConflicts: true }),
    });
    const conflictOutcomes = (conflicts.body.result as { rowOutcomes?: Array<{ tcgplayerProductId?: string; action?: string }> } | undefined)?.rowOutcomes ?? [];
    const ambiguous = await dataStore.getInventoryItem("ambiguous-f");
    const dupA = await dataStore.getInventoryItem("dup-a");
    const dupB = await dataStore.getInventoryItem("dup-b");
    if (ambiguous?.quantity !== 1 || ambiguous?.cardLinkKey !== "700001-nm-f" || ambiguous?.shopifyListing?.productId !== "gid://shopify/Product/legacy") {
      fail("ambiguous preserved", ambiguous);
    }
    if (dupA?.quantity !== 1 || dupB?.quantity !== 2) fail("duplicate barcode", { a: dupA?.quantity, b: dupB?.quantity, outcomes: conflictOutcomes });
    const italianAgain = await dataStore.getInventory(STORE);
    const italian = italianAgain.find((row) => row.cardLinkKey === "92948-lp-it");
    if ((italian?.quantity ?? 0) < 2 || italian?.cardLinkKey !== "92948-lp-it") fail("compatible increase", italian);

    const serverText = readFileSync(serverLog, "utf8");
    if (serverText.includes(".env.local")) fail("next loaded env file");
    if (failures.length) {
      const log = readFileSync(serverLog, "utf8");
      console.error(log.slice(-4000));
    }
    console.log(JSON.stringify({ ok: failures.length === 0, failures, timings, port }, null, 2));
    if (failures.length) process.exitCode = 1;
  } finally {
    if (child.pid) {
      spawn("taskkill", ["/F", "/T", "/PID", String(child.pid)], { shell: true, stdio: "ignore" });
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        renameSync(envHold, envFile);
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
