/**
 * Calls the real Next.js route handlers against the Firestore emulator.
 * Live credentials are removed before any application module loads.
 */
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8086";
process.env.ADMIN_SESSION_SECRET = "isolated-phase5-secret";
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "demo-tgl-emulator";
process.env.FIREBASE_PROJECT_ID = "demo-tgl-emulator";
process.env.COLLECTIBLE_VARIANT_STALE_OFFERS = "true";
process.env.COLLECTIBLE_VARIANT_STAFF_SELECTION = "true";
process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES = "false";
for (const key of Object.keys(process.env)) {
  if (/SHOPIFY|STRIPE|OPENAI|SECRET|TOKEN|FIREBASE_SERVICE_ACCOUNT|GOOGLE_APPLICATION|JUSTTCG|EBAY|RESEND|CRON|PRICECHARTING/i.test(key) && key !== "ADMIN_SESSION_SECRET") {
    delete process.env[key];
  }
}

const aerith = {
  object: "card",
  id: "d041a51c-9a28-4b32-9da3-0f06807959f1",
  name: "Aerith, Last Ancient",
  set: "fic",
  set_name: "Final Fantasy Commander",
  collector_number: "76",
  lang: "en",
  finishes: ["nonfoil", "foil"],
  promo_types: ["surgefoil"],
  games: ["paper"],
  digital: false,
  rarity: "rare",
  tcgplayer_id: 631118,
  prices: { usd: "0.30", usd_foil: null },
  image_uris: { normal: "https://example.test/aerith.jpg" },
};

globalThis.fetch = (async (url: string | URL | Request) => {
  const href = String(url);
  if (!href.includes("api.scryfall.com")) throw new Error(`Refusing a live call to ${href}`);
  if (href.includes("/cards/search") || href.includes("/cards/autocomplete")) {
    return Response.json({ data: [aerith], total_cards: 1 });
  }
  return Response.json(aerith);
}) as typeof fetch;

async function main() {
  const { NextRequest } = await import("next/server");
  const { createAdminSessionToken } = await import("../src/lib/auth/admin-session");
  const { DEFAULT_STORE_SETTINGS } = await import("../src/lib/constants");
  const { dataStore } = await import("../src/lib/storage/data-store");
  const search = await import("../src/app/api/admin/inventory/scryfall-search/route");
  const manual = await import("../src/app/api/admin/inventory/manual-add/route");
  const cardLookup = await import("../src/app/api/store/[slug]/inventory/card/route");
  const orders = await import("../src/app/api/admin/orders/[id]/route");
  const csvPreview = await import("../src/app/api/admin/inventory/tcgplayer-import/preview/route");
  const identify = await import("../src/app/api/scan-index/identify/route");
  const { commitNewStockQuantity } = await import("../src/lib/inventory/new-stock-commit");
  const { cardLinkKeyV1 } = await import("../src/lib/inventory/card-link-key");

  const storeId = "phase5-isolated";
  const { requireFirestore } = await import("../src/lib/firebase/admin");
  const { COLLECTIONS } = await import("../src/lib/firebase/collections");
  const db = requireFirestore();
  const oldRows = await db.collection(COLLECTIONS.inventory).where("storeId", "==", storeId).get();
  for (const doc of oldRows.docs) await doc.ref.delete();
  const oldClaims = await db.collection(COLLECTIONS.inventoryStockClaims).where("storeId", "==", storeId).get();
  for (const doc of oldClaims.docs) await doc.ref.delete();
  await dataStore.saveSettings({
    ...DEFAULT_STORE_SETTINGS,
    id: storeId,
    storeSlug: storeId,
    storeName: "Phase 5 Isolated",
  });
  const token = createAdminSessionToken({
    userId: "phase5-staff",
    email: "phase5@example.test",
    role: "platform",
    activeStoreId: storeId,
  });
  const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

  async function call(handler: (req: InstanceType<typeof NextRequest>, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>, url: string, init?: { method?: string; body?: string; params?: Record<string, string> }) {
    const started = Date.now();
    const response = await handler(new NextRequest(url, { method: init?.method ?? "GET", headers: auth, body: init?.body }), init?.params ? { params: Promise.resolve(init.params) } : undefined);
    const elapsedMs = Date.now() - started;
    const body = await response.json().catch(() => ({}));
    return { status: response.status, elapsedMs, body };
  }

  const results: Record<string, unknown> = {};
  results.search = await call(search.GET, `http://isolated.test/api/admin/inventory/scryfall-search?q=${encodeURIComponent("Aerith")}&storeId=${storeId}`);

  const created = await call(manual.POST, `http://isolated.test/api/admin/inventory/manual-add?storeId=${storeId}`, {
    method: "POST",
    body: JSON.stringify({
      displayName: "Aerith, Last Ancient",
      setName: "Final Fantasy Commander",
      cardNumber: "76",
      category: "magic",
      condition: "NM",
      finish: "nonfoil",
      quantity: 1,
      price: 1.25,
      scryfallId: aerith.id,
    }),
  });
  results.manualCreate = { status: created.status, elapsedMs: created.elapsedMs, key: created.body.item?.cardLinkKey, id: created.body.item?.id };

  const increased = await call(manual.POST, `http://isolated.test/api/admin/inventory/manual-add?storeId=${storeId}`, {
    method: "POST",
    body: JSON.stringify({
      displayName: "Aerith, Last Ancient",
      setName: "Final Fantasy Commander",
      cardNumber: "76",
      category: "magic",
      condition: "NM",
      finish: "nonfoil",
      quantity: 2,
      price: 1.25,
      scryfallId: aerith.id,
    }),
  });
  results.manualIncrease = { status: increased.status, elapsedMs: increased.elapsedMs, merged: increased.body.merged, quantity: increased.body.item?.quantityOnHand };

  const surge = await call(manual.POST, `http://isolated.test/api/admin/inventory/manual-add?storeId=${storeId}`, {
    method: "POST",
    body: JSON.stringify({
      displayName: "Aerith, Last Ancient",
      setName: "Final Fantasy Commander",
      cardNumber: "76",
      category: "magic",
      condition: "NM",
      finish: "foil",
      treatment: "Surge Foil",
      quantity: 1,
      price: 4.5,
      scryfallId: aerith.id,
    }),
  });
  results.surgeCreate = { status: surge.status, elapsedMs: surge.elapsedMs, key: surge.body.item?.cardLinkKey, id: surge.body.item?.id };

  await dataStore.saveInventoryItem({
    id: "duplicate-nm",
    storeId,
    displayName: "Aerith, Last Ancient",
    productName: "Aerith, Last Ancient",
    category: "magic",
    source: "manual",
    setName: "Final Fantasy Commander",
    cardNumber: "76",
    tcgplayerProductId: "631118",
    cardLinkKey: "631118-nm",
    condition: "NM",
    tcgplayerCondition: "Near Mint",
    quantity: 1,
    quantityOnHand: 1,
    listPrice: 1.25,
    status: "on_hand",
    acquiredAt: "2026-12-07T00:00:00.000Z",
  } as never);
  const ambiguous = await call(manual.POST, `http://isolated.test/api/admin/inventory/manual-add?storeId=${storeId}`, {
    method: "POST",
    body: JSON.stringify({
      displayName: "Aerith, Last Ancient",
      setName: "Final Fantasy Commander",
      cardNumber: "76",
      category: "magic",
      condition: "NM",
      finish: "nonfoil",
      quantity: 1,
      price: 1.25,
      scryfallId: aerith.id,
    }),
  });
  results.ambiguousFoil = { status: ambiguous.status, elapsedMs: ambiguous.elapsedMs, error: ambiguous.body.error };

  if (created.body.item?.cardLinkKey) {
    results.qrLookup = await call(
      cardLookup.GET,
      `http://isolated.test/api/store/${storeId}/inventory/card?key=${created.body.item.cardLinkKey}`,
      { params: { slug: storeId } },
    );
  }

  const csv = [
    "TCGplayer Id,Product Line,Set Name,Product Name,Number,Condition,Total Quantity,TCG Market Price",
    "631118,Magic,Final Fantasy Commander,Aerith Last Ancient,76,Near Mint,1,0.30",
  ].join("\n");
  results.csvPreview = await call(csvPreview.POST, `http://isolated.test/api/admin/inventory/tcgplayer-import/preview?storeId=${storeId}`, {
    method: "POST",
    body: JSON.stringify({ csv, mode: "add" }),
  });

  results.cameraMissingImage = await call(identify.POST, "http://isolated.test/api/scan-index/identify", {
    method: "POST",
    body: JSON.stringify({}),
  });

  const orderId = "phase5-order";
  const cardId = "phase5-card";
  await dataStore.saveOrder({
    id: orderId,
    storeId,
    orderNumber: "P5-1",
    status: "submitted",
    offerType: "cash",
    createdAt: "2026-12-07T00:00:00.000Z",
    customerId: "phase5-customer",
    customerName: "Isolated",
  } as never);
  await dataStore.saveCard({
    id: cardId,
    orderId,
    storeId,
    category: "magic",
    status: "approved",
    staffDecision: "yes",
    finish: "nonfoil",
    marketPrice: 0.3,
    cashOffer: 0.15,
    tradeOffer: 0.2,
    catalogId: aerith.id,
    catalogSource: "scryfall",
    frontImageUrl: "https://example.test/aerith.jpg",
    cardName: "Aerith, Last Ancient",
    setName: "fic",
    cardNumber: "76",
  } as never);
  results.finishCorrection = await call(orders.PATCH, `http://isolated.test/api/admin/orders/${orderId}?storeId=${storeId}`, {
    method: "PATCH",
    body: JSON.stringify({ cardUpdates: [{ id: cardId, finish: "foil" }] }),
    params: { id: orderId },
  });
  const corrected = await dataStore.getCard(cardId);
  results.correctedCard = {
    offerValuation: corrected?.offerValuation,
    cashOffer: corrected?.cashOffer,
    variantTreatment: corrected?.variantTreatment,
  };
  results.acceptUnavailable = await call(orders.PATCH, `http://isolated.test/api/admin/orders/${orderId}?storeId=${storeId}`, {
    method: "PATCH",
    body: JSON.stringify({ action: "complete_purchase", offerType: "cash" }),
    params: { id: orderId },
  });

  const surgeKey = cardLinkKeyV1(String(800000 + (Date.now() % 100000)), "Near Mint");
  const first = commitNewStockQuantity({
    storeId,
    cardLinkKey: surgeKey ?? "631118-nm-surge",
    mode: "create",
    inventoryId: "race-a",
    addedQuantity: 1,
    item: {
      id: "race-a",
      storeId,
      displayName: "Race A",
      category: "magic",
      source: "manual",
      cardLinkKey: surgeKey ?? "631118-nm-surge",
      quantity: 1,
      quantityOnHand: 1,
      listPrice: 1,
      status: "on_hand",
      acquiredAt: "2026-12-07T00:00:00.000Z",
    } as never,
  });
  const second = commitNewStockQuantity({
    storeId,
    cardLinkKey: surgeKey ?? "631118-nm-surge",
    mode: "create",
    inventoryId: "race-b",
    addedQuantity: 1,
    item: {
      id: "race-b",
      storeId,
      displayName: "Race B",
      category: "magic",
      source: "manual",
      cardLinkKey: surgeKey ?? "631118-nm-surge",
      quantity: 1,
      quantityOnHand: 1,
      listPrice: 1,
      status: "on_hand",
      acquiredAt: "2026-12-07T00:00:00.000Z",
    } as never,
  });
  const raced = await Promise.allSettled([first, second]);
  results.concurrentCreate = raced.map((row) => row.status);

  console.log(JSON.stringify(results, null, 2));
  const failures: string[] = [];
  if (results.search && (results.search as { status: number }).status !== 200) failures.push("search");
  if ((results.manualCreate as { status: number }).status !== 200) failures.push("manualCreate");
  if ((results.manualCreate as { key: string }).key !== "631118-nm") failures.push("nonfoil key");
  if ((results.manualIncrease as { status: number }).status !== 200) failures.push("increase");
  if ((results.surgeCreate as { key: string }).key !== "631118-nm-surge") failures.push("surge key");
  if ((results.ambiguousFoil as { status: number }).status !== 409) failures.push("ambiguous");
  if ((results.acceptUnavailable as { status: number }).status !== 400) failures.push("accept");
  if ((results.correctedCard as { offerValuation?: string }).offerValuation !== "unavailable") failures.push("valuation");
  const race = results.concurrentCreate as string[];
  if (!race || race.filter((row) => row === "fulfilled").length !== 1 || race.filter((row) => row === "rejected").length !== 1) failures.push("race");
  if (failures.length) {
    console.error("FAILED", failures.join(", "));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
