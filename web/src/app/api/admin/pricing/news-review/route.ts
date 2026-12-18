import { type NextRequest, NextResponse } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { requireFirestore } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { loadWizardsSignals } from "@/lib/magic-news/signals-server";
import { invalidateStoreInventoryCache } from "@/lib/deck-builder/store-inventory-cache";
import { applyShelfRowEdit } from "@/lib/inventory/shelf-row-edit";
import { pushShopifyLevelsAfterImport } from "@/lib/shopify/sync-inventory-levels";
import { matchPriceNews, validPrintingId, type Printing } from "@/lib/pricing/news-review";
import { getStaffContext } from "@/lib/staff/owner-access";
import { dataStore, getStorageMode } from "@/lib/storage/data-store";
import type { InventoryItem } from "@/lib/types";

async function priceRows(storeId: string) {
  if (getStorageMode() === "memory") return dataStore.getInventory(storeId);
  // Never fall back to a collection-wide scan when this shop has no inventory.
  const snapshot = await requireFirestore().collection(COLLECTIONS.inventory)
    .where("storeId", "==", storeId)
    .select("storeId", "id", "category", "catalogOracleId", "source", "productLine", "productName",
      "displayName", "setName", "catalogSetCode", "cardNumber", "status", "rarity", "condition", "title",
      "tcgplayerCondition", "tcgplayerListingKey", "shopifyVariantKey", "shelfLocation", "listPrice",
      "priceLocked", "tcgMarketPrice", "marketPrice", "marketPriceAt", "quantity", "quantityOnHand",
      "quantityReserved", "quantityCommitted", "quantityDamaged", "quantityAvailable")
    .get();
  return snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id } as InventoryItem));
}

async function reviewScope(req: NextRequest, editing = false) {
  const session = requireAdminSession(req);
  if (session instanceof Response) return session;
  const scope = requireStoreScope(session, req);
  if (scope instanceof Response) return scope;
  const { storeId } = scope;
  const active = session.role === "platform" ? session.activeStoreId : session.storeId;
  const requested = req.nextUrl.searchParams.get("storeId");
  if (!storeId.trim() || storeId !== active || (requested !== null && requested !== active)) {
    return NextResponse.json({ error: "Select this store first." }, { status: 403 });
  }
  if (session.role === "platform") return { storeId, by: session.email };
  if (session.role !== "store") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { staff } = await getStaffContext(req, storeId);
  if (!staff || (editing && staff.role !== "owner")) {
    return NextResponse.json({ error: editing ? "An owner must sign in to save a price." : "Sign in with your staff PIN to review pricing." }, { status: 403 });
  }
  return { storeId, by: staff.name };
}

export async function GET(req: NextRequest) {
  try {
    const scope = await reviewScope(req);
    if (scope instanceof Response) return scope;
    const { storeId } = scope;
    const signals = await loadWizardsSignals();
    const items = signals.some((s) => s.oracleId || s.cardName) ? await priceRows(storeId) : [];
    return NextResponse.json(matchPriceNews(storeId, signals, items), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Could not load Wizards news and inventory right now." }, { status: 503 });
  }
}

/** An owner supplies both the displayed printing and a deliberate new price or lock.
 * No suggested price, name, stock, credentials or store routing comes from an article. */
export async function PATCH(req: NextRequest) {
  const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
  try {
    const scope = await reviewScope(req, true);
    if (scope instanceof Response) return scope;
    const { storeId, by } = scope;
    const body = await req.json().catch(() => null);
    const expected = body?.expected as Printing | undefined;
    if (!body || body.storeId !== storeId || body.confirm !== true ||
        typeof expected?.itemId !== "string" || !validPrintingId(expected.itemId) ||
        typeof body.priceLocked !== "boolean" || !Number.isSafeInteger(Math.round(body.listPrice * 100)) ||
        typeof body.listPrice !== "number" ||
        body.listPrice <= 0 || Math.round(body.listPrice * 100) / 100 !== body.listPrice) {
      return fail("Confirm the store and enter a positive price in dollars and cents.");
    }
    const signal = (await loadWizardsSignals()).find((s) => s.id === body.signalId);
    if (!signal) return fail("The announcement changed. Reload the review.", 409);
    const db = requireFirestore();
    const ref = db.collection(COLLECTIONS.inventory).doc(expected.itemId);
    const result = await db.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref);
      const item = snapshot.data() as InventoryItem | undefined;
      if (!item || item.storeId !== storeId || item.id !== expected.itemId) return null;
      const current = matchPriceNews(storeId, [signal], [item]).entries[0]?.rows[0];
      if (!current || current.listPrice !== expected.listPrice || current.locked !== expected.locked ||
          current.displayName !== expected.displayName || current.set !== expected.set ||
          current.number !== expected.number || current.condition !== expected.condition || current.finish !== expected.finish) return null;
      if (current.listPrice === body.listPrice && current.locked === body.priceLocked) return null;
      const edit = { listPrice: body.listPrice as number, priceLocked: body.priceLocked as boolean };
      const change = applyShelfRowEdit(item, edit, new Date().toISOString(), by);
      if (!change.ok) return null;
      tx.update(ref, { ...edit, changeLog: change.item.changeLog ?? [] });
      return change.item;
    });
    if (!result) return fail("This printing changed or is no longer available. Reload before saving.", 409);
    invalidateStoreInventoryCache(storeId);
    let syncWarning = false;
    if (result.shopifyListing && result.listPrice !== expected.listPrice) {
      const sync = await pushShopifyLevelsAfterImport(storeId, [result]);
      syncWarning = sync.failed > 0 || sync.pricePushed === 0;
    }
    return NextResponse.json({ saved: true, syncWarning });
  } catch {
    return fail("Could not confirm the change. Reload the review to check the price.", 503);
  }
}
