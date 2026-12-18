/**
 * Standalone route rehearsal. Run from web with tsx scripts/test-second-store-operations.ts.
 * Every app import happens after moving into a new, empty dev-store directory.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InventoryItem, PickupReservation } from "../src/lib/types";

async function run() {
  const original = process.cwd();
  const root = await mkdtemp(join(tmpdir(), "second-shop-"));
  const directory = join(root, ".data");
  const storeFile = join(directory, "dev-store.json");
  try {
    process.chdir(root);
    for (const key of Object.keys(process.env)) {
      if (!/^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|PATHEXT)$/i.test(key)) delete process.env[key];
    }
    process.env.CARD_LINK_BASE_URL = "https://kiosk.thegamelodge.store";
    process.env.CUSTOMER_EMAIL_VERIFICATION_ENABLED = "false";
    process.env.ADMIN_SESSION_SECRET = randomUUID();
    process.env.CUSTOMER_SESSION_SECRET = randomUUID();
    let fetchAttempts = 0;
    globalThis.fetch = async () => {
      fetchAttempts++;
      throw new Error("External request disabled in offline rehearsal");
    };

    const { NextRequest } = await import("next/server");
    const { DEFAULT_STORE_SETTINGS } = await import("../src/lib/constants");
    const { dataStore, getStorageMode } = await import("../src/lib/storage/data-store");
    assert.equal(getStorageMode(), "memory");
    const makeStore = (id: string) => ({
      ...DEFAULT_STORE_SETTINGS, id, storeName: id + " Cards", storeSlug: id + "-cards",
      ownerEmail: id + "@example.test", customerEmailVerificationMode: "optional" as const,
    });
    const a = makeStore("alder");
    const b = makeStore("birch");
    await mkdir(directory);
    await writeFile(storeFile, JSON.stringify({ settings: a, stores: { alder: a, birch: b } }), { flag: "wx" });
    assert.deepEqual((await dataStore.listStores()).map(shop => shop.id).sort(), ["alder", "birch"]);
    const { createAdminSessionToken } = await import("../src/lib/auth/admin-session");
    const registration = await import("../src/app/api/customers/route");
    const login = await import("../src/app/api/customers/login/route");
    const orders = await import("../src/app/api/orders/route");
    const detail = await import("../src/app/api/orders/[id]/route");
    const scan = await import("../src/app/api/cards/route");
    const lookup = await import("../src/app/api/store/[slug]/inventory/card/route");
    const pull = await import("../src/app/api/store/[slug]/pull/route");
    const pullLinks = await import("../src/app/api/admin/pickups/pull-link/route");
    const reserve = await import("../src/app/api/store/[slug]/cart/reserve/route");
    const checkout = await import("../src/app/api/store/[slug]/cart/checkout/route");
    const { pickupPullToken } = await import("../src/lib/pickup/pull-link");

    const staff = (storeId: string) => createAdminSessionToken({
      userId: "staff-" + storeId, role: "store", storeId, email: storeId + "@example.test",
    });
    const request = (path: string, token?: string, body?: object, method = body ? "POST" : "GET") =>
      new NextRequest("http://example.test" + path, {
        method,
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: "Bearer " + token } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const shop = (slug: string) => ({ params: Promise.resolve({ slug }) });
    const alice = { email: "alice@example.test", storeSlug: a.storeSlug, password: randomUUID(),
      firstName: "Alice", lastName: "Fixture", phone: "2025550100" };
    const bob = { ...alice, firstName: "Bob", email: "bob@example.test", storeSlug: b.storeSlug };
    const accountA = await registration.POST(request("/api/customers", undefined, alice));
    const accountB = await registration.POST(request("/api/customers", undefined, bob));
    assert.equal(accountA.status, 200);
    assert.equal(accountB.status, 200);
    const customerA = await accountA.json();
    const customerB = await accountB.json();
    assert.equal(customerB.customer.storeId, b.id);
    assert.equal("passwordHash" in customerB.customer, false);
    assert.equal((await login.POST(request("/api/customers/login", undefined, bob))).status, 200);
    assert.equal((await login.POST(request("/api/customers/login", undefined, { ...bob, storeSlug: a.storeSlug }))).status, 403);
    console.log("PASS account creation, login and home-store binding");

    const start = (token: string, storeSlug: string) => orders.POST(request("/api/orders", token, { storeSlug }));
    assert.equal((await start(customerB.token, a.storeSlug)).status, 403);
    const response = await start(customerB.token, b.storeSlug);
    assert.equal(response.status, 200);
    const { order } = await response.json();
    assert.equal(order.storeId, b.id);
    const context = { params: Promise.resolve({ id: order.id }) };
    const scanBody = { orderId: order.id, itemType: "raw", frontImageUrl: "data:image/png;base64,AA==", detectedName: "Fixture Bolt" };
    const scanned = await scan.POST(request("/api/cards", customerB.token, scanBody));
    assert.equal(scanned.status, 200);
    const { card } = await scanned.json();
    assert.equal((await dataStore.getOrder(order.id))?.status, "scanning");
    assert.equal((await scan.POST(request("/api/cards", customerA.token, scanBody))).status, 403);
    assert.equal((await scan.POST(request("/api/cards", customerB.token, scanBody)).then(r => r.json())).duplicate, true);
    assert.equal((await dataStore.getCardsByOrder(order.id)).length, 1);
    const cardEdit = await scan.PATCH(request("/api/cards", staff(b.id), { id: card.id, orderId: "different" }, "PATCH"));
    assert.equal(cardEdit.status, 200);
    assert.equal((await dataStore.getCard(card.id))?.orderId, order.id);
    console.log("PASS buyback draft, synthetic scan, duplicate guard and card ownership");

    const url = "/api/orders/" + order.id;
    assert.equal((await detail.GET(request(url, staff(a.id)), context)).status, 404);
    assert.equal((await detail.GET(request(url, customerA.token), context)).status, 403);
    const list = "/api/orders?customerId=" + customerB.customer.id;
    const other = await orders.GET(request(list, staff(a.id)));
    assert.deepEqual((await other.json()).orders, []);
    const own = await orders.GET(request(list, staff(b.id)));
    assert.equal((await own.json()).orders.length, 1);
    assert.equal((await orders.GET(request(list + "&store=" + a.storeSlug, customerB.token))).status, 403);
    const change = { storeId: a.id, customerId: customerA.customer.id };
    assert.equal((await detail.PATCH(request(url, staff(a.id), change, "PATCH"), context)).status, 404);
    assert.equal((await detail.PATCH(request(url, staff(b.id), change, "PATCH"), context)).status, 200);
    assert.equal((await dataStore.getOrder(order.id))?.storeId, b.id);
    assert.equal((await dataStore.getOrder(order.id))?.customerId, customerB.customer.id);
    console.log("PASS store-scoped history, order detail, and immutable order links");

    const labelKey = "593337-nm-f";
    for (const source of [a,b]) {
      await dataStore.saveInventoryItem({
        id: source.id + "-bolt", storeId: source.id, source: "manual", status: "on_hand",
        displayName: source.id + " Bolt", cardLinkKey: labelKey, shelfLocation: "A-1",
        category: "magic", catalogOracleText: "Synthetic text", quantity: 1, quantityInStore: 1, quantityOnline: 0,
      } as InventoryItem);
    }
    const shelf = await lookup.GET(request("/inventory/card?key=" + labelKey), shop(b.storeSlug));
    assert.equal(shelf.status, 200);
    const item = await shelf.json();
    assert.equal(item.name, b.id + " Bolt");
    assert.equal(item.quantityInStore, 1);
    assert.equal(item.quantityOnline, 0);
    assert.equal((await lookup.GET(request("/inventory/card?itemId=alder-bolt"), shop(b.storeSlug))).status, 404);
    console.log("PASS shared label key resolves only local shelf stock");

    const cart = { items: [{ inventoryItemId: "birch-bolt", quantity: 1 }] };
    for (const route of [reserve, checkout]) {
      assert.equal((await route.POST(request("/cart", customerA.token, cart), shop(b.storeSlug))).status, 403);
      assert.equal((await route.POST(request("/cart", customerB.token, cart), shop(b.storeSlug))).status, 400);
    }
    const form = new NextRequest("http://example.test/cart", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ items: JSON.stringify(cart.items) }),
    });
    const failed = await checkout.POST(form, shop(b.storeSlug));
    assert.equal(failed.status, 400);
    assert.match(await failed.text(), /href="\/s\/birch-cards\/inventory"/);
    console.log("PASS checkout and reserve reject wrong shop, disconnected checkout returns home");

    for (const id of ["one","two"]) {
      await dataStore.savePickupReservation({
        id, storeId: b.id, customerName: "Fixture", status: "active", draftOrderName: id,
        lines: [{ inventoryItemId: "birch-bolt", displayName: "Bolt " + id, quantity: 1 }],
      } as PickupReservation);
    }
    const links = await pullLinks.GET(request("/api/admin/pickups/pull-link", staff(b.id)));
    assert.equal(links.status, 200);
    const { urls } = await links.json();
    assert.deepEqual(Object.keys(urls).sort(), ["one", "two"]);
    const firstUrl = new URL(urls.one);
    assert.equal(firstUrl.pathname, "/s/birch-cards/pull");
    assert.equal(firstUrl.origin, process.env.CARD_LINK_BASE_URL);
    const otherLinks = await pullLinks.GET(request("/api/admin/pickups/pull-link", staff(a.id)));
    assert.deepEqual((await otherLinks.json()).urls, {});
    const pullPath = "/pull" + firstUrl.search;
    const first = await pull.GET(request(pullPath), shop(b.storeSlug));
    assert.equal(first.status, 200);
    const body = await first.json();
    assert.deepEqual(body.cards.map((c: { orderName: string }) => c.orderName), ["one"]);
    assert.equal(body.cards[0].shelf, "A-1");
    const second = await pull.GET(request("/pull" + new URL(urls.two).search), shop(b.storeSlug));
    assert.equal((await second.json()).cards[0].orderName, "two");
    assert.equal((await pull.GET(request(pullPath), shop(a.storeSlug))).status, 403);
    assert.equal((await pull.GET(request("/pull?t=" + pickupPullToken("one", 0)), shop(b.storeSlug))).status, 403);
    assert.equal(fetchAttempts, 0);
    console.log("PASS single-order pull, wrong shop and expired code.");
    for (const prior of await dataStore.getPickupReservations(b.id)) {
      await dataStore.savePickupReservation({ ...prior, status: "cancelled" });
    }

    const handoff = await import("../src/app/api/admin/pickups/[id]/picked-up/route");
    const release = await import("../src/app/api/admin/pickups/[id]/cancel/route");
    const storeInfo = await import("../src/app/api/store/[slug]/route");
    const { supportsCounterPickup } = await import("../src/lib/pickup/counter");
    const local = { ...b, posProvider: "square" as const };
    for (const posProvider of ["square", "clover", "other", "standalone"] as const) {
      assert.ok(supportsCounterPickup({ id: b.id, posProvider }));
    }
    assert.equal(supportsCounterPickup({ ...local, id: "the-game-lodge" }), false);
    assert.equal(supportsCounterPickup({ ...local, posProvider: "shopify" }), false);
    await dataStore.saveStore(local);
    const info = await storeInfo.GET(request("/shop"), shop(local.storeSlug));
    assert.equal((await info.json()).store.counterPickup, true);
    const counterItem = {
      id: "local-stock", storeId: local.id, category: "magic", source: "manual",
      displayName: "Local test card", catalogOracleText: "Synthetic stock", status: "on_hand", quantity: 1, quantityOnHand: 1, listPrice: 3.25,
    } as InventoryItem;
    await dataStore.saveInventoryItem(counterItem);
    const localCart = { items: [{ inventoryItemId: counterItem.id, quantity: 1 }] };
    const place = () => reserve.POST(request("/reserve", customerB.token, localCart), shop(local.storeSlug));
    const available = async () => {
      const details = await lookup.GET(request("/inventory/card?itemId=local-stock"), shop(local.storeSlug));
      const result = await details.json();
      assert.equal(result.quantityOnline, 0);
      return result.qty;
    };
    assert.equal(await available(), 1);
    const collision = await Promise.all([place(), place()]);
    assert.equal(await available(), 0);
    assert.deepEqual(collision.map(r => r.status).sort(), [200,409]);
    const firstHold = (await collision.find(response => response.ok)!.json()).reservation;
    assert.equal(firstHold.fulfillment, "counter");
    assert.equal(firstHold.subtotal, 3.25);
    const savedHold = await dataStore.getPickupReservation(firstHold.id);
    assert.equal(savedHold?.shopifyOrderId, undefined);
    assert.equal(savedHold?.draftOrderId, undefined);
    assert.equal(savedHold?.lines[0].variantId, undefined);
    const pickupContext = (id: string) => ({ params: Promise.resolve({ id }) });
    const finish = (id: string, storeId = b.id, paid = true) =>
      handoff.POST(request("/picked-up", staff(storeId), { paymentCollected: paid }), pickupContext(id));
    assert.equal((await finish(firstHold.id, a.id)).status, 404);
    assert.equal((await finish(firstHold.id, b.id, false)).status, 400);
    const cancelResult = await release.POST(request("/cancel", staff(b.id), {}), pickupContext(firstHold.id));
    assert.equal((await cancelResult.json()).reservation.status, "cancelled");
    assert.equal((await finish(firstHold.id)).status, 409);
    assert.equal(await available(), 1);
    assert.equal((await dataStore.getInventoryItem(counterItem.id))?.quantity, 1);
    const old = (await (await place()).json()).reservation;
    const savedOld = await dataStore.getPickupReservation(old.id);
    assert.ok(savedOld);
    await dataStore.savePickupReservation({ ...savedOld, reserveUntil: new Date(0).toISOString() });
    assert.equal((await finish(old.id)).status, 409);
    assert.equal((await dataStore.getPickupReservation(old.id))?.status, "expired");
    const final = (await (await place()).json()).reservation;
    assert.equal((await finish(final.id)).status, 200);
    assert.equal((await finish(final.id)).status, 200);
    assert.equal((await dataStore.getInventoryItem(counterItem.id))?.quantityOnHand, 0);
    assert.equal((await place()).status, 409);
    await dataStore.saveStore({ ...b, posProvider: "clover" });
    await dataStore.saveInventoryItem({ ...counterItem, quantity: 3, quantityOnHand: 3 });
    const guest = { name: "Fictional Visitor", email: "guest@example.test", phone: "2025550101" };
    const guestOrder = (items: typeof localCart.items) =>
      reserve.POST(request("/reserve", undefined, { items, guest }), shop(local.storeSlug));
    assert.equal((await guestOrder([...localCart.items, { inventoryItemId: "alder-bolt", quantity: 1 }])).status, 409);
    assert.equal((await dataStore.getActivePickupLines(b.id)).length, 0);
    const guestHold = (await (await guestOrder(localCart.items)).json()).reservation;
    assert.equal((await finish(guestHold.id)).status, 200);
    assert.equal((await finish(guestHold.id)).status, 200);
    assert.equal((await dataStore.getInventoryItem(counterItem.id))?.quantityOnHand, 2);
    assert.equal((await dataStore.getInventoryItem("alder-bolt"))?.quantity, 1);
    assert.equal(fetchAttempts, 0);
    console.log("PASS local counter hold, competing carts, cancel, expiry, payment confirmation and handoff.");

    // All remote Shopify responses come from this local fake. The account and
    // service credentials exist only in this process and its temporary files.
    const { encryptSecret } = await import("../src/lib/crypto/secret-encryption");
    const fakeShop = "birch.example.test";
    const invoice = "https://birch-fixture.myshopify.com/fixture-invoice";
    const token = randomUUID();
    const operations: string[] = [];
    const drafts: Array<{
      lineItems: Array<{ variantId: string; quantity: number; priceOverride: { amount: string } }>;
      shippingLine?: { title: string };
    }> = [];
    globalThis.fetch = async (url, init) => {
      assert.equal(new URL(String(url)).hostname, fakeShop);
      assert.equal(new Headers(init?.headers).get("X-Shopify-Access-Token"), token);
      const { query, variables } = JSON.parse(String(init?.body));
      const reply = (data: unknown) => Response.json({ data });
      if (query.includes("FindCustomer")) {
        operations.push("customer");
        return reply({ customers: { nodes: [{ id: "gid://shopify/Customer/1" }] } });
      }
      if (query.includes("currencyCode")) {
        operations.push("currency");
        return reply({ shop: { currencyCode: "USD" } });
      }
      if (query.includes("CreatePickupDraft")) {
        operations.push("draft");
        drafts.push(variables.input);
        return reply({ draftOrderCreate: { draftOrder: {
          id: "gid://shopify/DraftOrder/" + drafts.length, name: "#D" + drafts.length, invoiceUrl: invoice,
        }, userErrors: [] } });
      }
      if (query.includes("CompletePickupDraftPending")) {
        operations.push("pending");
        return reply({ draftOrderComplete: { draftOrder: {
          order: { id: "gid://shopify/Order/1", name: "#B1" },
        }, userErrors: [] } });
      }
      throw new Error("Unexpected Shopify operation");
    };
    await dataStore.saveStore({ ...b, shopifyIntegration: {
      enabled: true, shopDomain: fakeShop, authMethod: "legacy_admin_token",
      accessTokenEncrypted: encryptSecret(token), defaultProductStatus: "DRAFT",
      publishOnlineStore: false, publishShopChannel: false, priceStrategy: "manual",
    } });
    const stock = await dataStore.getInventoryItem("birch-bolt");
    assert.ok(stock);
    const listing = {
      ...stock, listPrice: 1.25, quantity: 2, quantityOnHand: 2, quantityInStore: 1, quantityOnline: 1,
      shopifyListing: { variantId: "453", productId: "123", exportPrice: 1.25 },
    } as InventoryItem;
    await dataStore.saveInventoryItem(listing);
    const held = await reserve.POST(request("/reserve", customerB.token, cart), shop(b.storeSlug));
    assert.equal(held.status, 200);
    const placed = await held.json();
    assert.equal(placed.reservation.draftOrderName, "#B1");
    assert.equal(placed.reservation.subtotal, 1.25);
    assert.equal(drafts[0].shippingLine?.title, "In-store pickup");
    assert.deepEqual(operations, ["customer", "currency", "draft", "pending"]);
    const holdLines = await dataStore.getActivePickupLines(b.id);
    assert.equal(holdLines.length, 1);
    assert.equal(holdLines[0].lines[0].quantity, 1);
    assert.deepEqual(await dataStore.getActivePickupLines(a.id), []);
    const tooMany = await checkout.POST(request("/checkout", customerB.token, {
      items: [{ inventoryItemId: listing.id, quantity: 2 }],
    }), shop(b.storeSlug));
    assert.equal(tooMany.status, 409);
    assert.equal((await checkout.POST(request("/checkout", customerB.token, cart), shop(b.storeSlug))).status, 409);
    assert.equal(drafts.length, 1, "Neither a reduced quantity nor a double submission creates a new draft");
    const remaining = await checkout.POST(request("/checkout", undefined, cart), shop(b.storeSlug));
    assert.equal(remaining.status, 200);
    assert.equal((await remaining.json()).checkoutUrl, invoice);
    assert.equal(drafts[1].shippingLine, undefined);
    assert.equal(drafts[1].lineItems[0].quantity, 1);
    assert.equal(drafts[1].lineItems[0].variantId, "gid://shopify/ProductVariant/453");
    assert.equal(drafts[1].lineItems[0].priceOverride.amount, "1.25");
    // The remaining copy is already on the guest invoice. Use another
    // listing for the in-store-only checkout.
    const inside = { ...listing, id: "inside-bolt", quantity: 1, quantityOnHand: 1, quantityInStore: 1, quantityOnline: 0,
      shopifyListing: { ...listing.shopifyListing!, variantId: "454" } };
    await dataStore.saveInventoryItem(inside);
    const insideCart = { items: [{ inventoryItemId: inside.id, quantity: 1, expectedPriceCents: 125 }] };
    const pickupUser = await registration.POST(request("/api/customers", undefined, {
      ...bob, firstName: "Liz", email: "liz@example.test", phone: "2025550102",
    }));
    assert.equal(pickupUser.status, 200);
    const pickup = await checkout.POST(request("/checkout", (await pickupUser.json()).token, insideCart), shop(b.storeSlug));
    assert.equal(pickup.status, 200);
    assert.equal((await pickup.json()).pickupOnly, true);
    assert.equal(drafts[2].shippingLine?.title, "In-store pickup");
    const exhausted = await reserve.POST(request("/reserve", customerB.token, insideCart), shop(b.storeSlug));
    assert.equal(exhausted.status, 409);
    assert.equal((await exhausted.json()).rejected[0].reason, "out_of_stock");
    assert.equal(drafts.length, 3);
    assert.equal((await dataStore.getActivePickupLines(b.id)).length, 2);
    console.log("PASS simulated Shopify reserve, hold-aware checkout, pickup invoice and exhausted stock.");
  } finally {
    process.chdir(original);
    await unlink(storeFile).catch(() => undefined);
    await rmdir(directory).catch(() => undefined);
    await rmdir(root).catch(() => undefined);
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

