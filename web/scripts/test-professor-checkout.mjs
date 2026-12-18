// From web: node scripts/test-professor-checkout.mjs. No environment file, database or vendor calls.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const src = new URL("../src/", import.meta.url);
process.env.ADMIN_SESSION_SECRET = randomUUID();
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith("@/") || (ctx.parentURL?.startsWith(src.href) && spec.startsWith("."))) {
      const url = spec.startsWith("@/") ? new URL(spec.slice(2), src) : new URL(spec, ctx.parentURL);
      return { url: url.href + ".ts", format: "commonjs", shortCircuit: true };
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.startsWith(src.href) && url.endsWith(".ts")) {
      const source = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText;
      return { source, format: "commonjs", shortCircuit: true };
    }
    return next(url, ctx);
  },
});

function inject(path, exports) {
  const id = fileURLToPath(new URL("lib/" + path + ".ts", src));
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
let networkAttempts = 0;
globalThis.fetch = async () => {
  networkAttempts++;
  throw Error("No external calls in checkout fixtures");
};
process.env.CUSTOMER_SESSION_SECRET = randomUUID();
const holds = new Map(),
  docs = new Map();
let queue = Promise.resolve();
function serialize(fn) {
  const job = queue.then(fn);
  queue = job.catch(() => {});
  return job;
}
inject("firebase/admin", {
  FirestoreUnavailableError: class extends Error {},
  getAdminFirestore: () => ({
    collection: (name) => ({ doc: (id) => name + "/" + id }),
    runTransaction: (fn) =>
      serialize(() =>
        fn({ get: async (ref) => ({ data: () => docs.get(ref) }), set: (ref, v) => docs.set(ref, v) }),
      ),
  }),
});
inject("auth/admin-session", {});
inject("deck-builder/store-inventory-cache", { invalidateStoreInventoryCache: () => {} });
const recordedSales = [];
inject("shopify/sold-detection", {
  normalizeShopifyResourceId: (id) => String(id).split("/").at(-1),
  processShopifyOrderPaid: async (sale) => recordedSales.push(sale),
});
inject("shopify/sync-inventory-levels", { pushShopifyLevelsAfterImport: async () => {} });
inject("shopify/customer-directory", {});
inject("shopify/store-credit", { hasShopifyStoreCreditScopes: () => false });

inject("shopify/resolve-access-token", {
  resolveShopifyAccessTokenForStore: async (id, settings) => ({ accessToken: "test-only", settings }),
});
let draftCount = 0,
  mailCount = 0,
  failCancel = false,
  pendingCount = 0,
  failComplete = false;
const orders = [];
const deleted = [];
let settlement = null;
inject("shopify/client", {
  ...require("@/lib/shopify/client"),
  shopifyGraphql: async (domain, token, query, variables) => {
    assert.equal(domain, "sandbox.myshopify.com");
    assert.equal(token, "test-only");
    if (query.includes("query FindCustomer"))
      return { customers: { nodes: [{ id: "gid://shopify/Customer/1" }] } };
    if (query.includes("shop { currencyCode")) return { shop: { currencyCode: "USD" } };
    if (query.includes("mutation CreatePickupDraft")) {
      const n = ++draftCount;
      orders.push(variables.input);
      return {
        draftOrderCreate: {
          draftOrder: {
            id: "gid://shopify/DraftOrder/" + n,
            name: "TEST-" + n,
            invoiceUrl: "https://sandbox.myshopify.com/invoice/" + n,
          },
        },
      };
    }
    if (query.includes("mutation CompletePickupDraftPending")) {
      assert(query.includes("paymentPending: true"));
      if (failComplete === "timeout") throw Error("timeout");
      if (failComplete) return { draftOrderComplete: { userErrors: [{ message: "Not in stock" }] } };
      pendingCount++;
      return {
        draftOrderComplete: {
          draftOrder: {
            order: { id: "gid://shopify/Order/" + pendingCount, name: "TEST-PENDING-" + pendingCount },
          },
        },
      };
    }
    if (query.includes("mutation DeletePickupDraft")) {
      deleted.push(variables.input.id);
      return { draftOrderDelete: { deletedId: variables.input.id } };
    }
    if (query.includes("query PickupDraftState"))
      return { draftOrder: settlement ? { status: "COMPLETED", order: settlement } : { status: "OPEN" } };
    if (query.includes("query PickupOrderState"))
      return { order: settlement ?? { id: variables.id, lineItems: { nodes: [] } } };
    if (query.includes("mutation CancelPickupOrder")) {
      if (failCancel) throw Error("vendor timeout");
      return { orderCancel: { orderCancelUserErrors: [] } };
    }
    throw Error("Unexpected GraphQL request");
  },
});
inject("processing/notifications", {
  sendEmail: async () => {
    throw Error("No external emails");
  },
});
inject("pickup/confirmation-email", {
  singleMailbox: require("@/lib/pickup/confirmation-email").singleMailbox,
  confirmPickup: async (_, row) => {
    mailCount++;
    return row;
  },
});
inject("token-creator/orders-v1", {
  TOKEN_CART_PREFIX: "token:",
  splitTokenCartLinesV1: (lines) => ({ inventory: lines, tokens: [] }),
});
const shop = {
  id: "shop",
  storeSlug: "shop",
  shopifyIntegration: { enabled: true, shopDomain: "sandbox.myshopify.com" },
};
const local = { id: "counter", storeSlug: "counter", posProvider: "standalone" };
const user = (id, storeId) => ({
  id,
  storeId,
  firstName: "Test",
  lastName: "Buyer",
  email: id + "@example.test",
  phone: "2025550123",
  authProviders: ["email"],
});
const users = [user("a", "shop"), user("b", "shop"), user("c", "counter")];
const item = (id, qty = 4, online = qty, price = 1.5, storeId = "shop") => ({
  id,
  storeId,
  source: "manual",
  displayName: "Sample " + id,
  quantityOnHand: qty,
  quantityAvailable: qty,
  quantityOnline: online,
  listPrice: price,
  status: "listed",
  shopifyListing: { variantId: "fixture-" + id, exportPrice: price },
});
const inventory = [
  item("A"),
  item("B", 1, 0, 4.25),
  item("C", 3, 0, 2, "counter"),
  { ...item("D"), status: "withdrawn" },
];
const store = (id) => [shop, local].find((s) => s.id === id);
const dataStore = {
  getSettings: async (id) => store(id),
  getStore: async (id) => store(id),
  getStoreBySlug: async (id) => store(id),
  getCustomer: async (id) => users.find((u) => u.id === id),
  getInventory: async (id) => inventory.filter((i) => i.storeId === id),
  getPickupReservations: async (id) => [...holds.values()].filter((h) => h.storeId === id),
  savePickupReservation: async (h) => {
    holds.set(h.id, h);
    return h;
  },
  transactCounterPickup: (sid, id, ids, decide) =>
    serialize(async () => {
      const { reservation, changes } = decide(
        store(sid),
        holds.get(id),
        inventory.filter((i) => i.storeId === sid && ids.includes(i.id)),
        [...holds.values()].filter((h) => h.storeId === sid && h.status === "active"),
      );
      assert.equal(changes, undefined);
      holds.set(id, reservation);
      return reservation;
    }),
  getTradeCreditEntries: async (sid, id) =>
    sid === "shop" && id === "a" ? [{ amount: 27.1 }, { amount: -4.5 }] : [],
};
inject("storage/data-store", { dataStore });
const { NextRequest } = require("next/server");
const { createCustomerSessionToken } = require("@/lib/auth/customer-session");
const { POST: reserve } = require("@/app/api/store/[slug]/cart/reserve/route");
const { POST: checkout } = require("@/app/api/store/[slug]/cart/checkout/route");
const { GET: credit } = require("@/app/api/store/[slug]/trade-credit/route");
const { syncPickupReservations, reservedQuantities } = require("@/lib/pickup/reservations");
const { planMissingCart } = require("@/lib/professor-deck-editor/deck-bridge");
const line = (inventoryItemId, quantity = 1, expectedPriceCents) => ({
  inventoryItemId,
  quantity,
  expectedPriceCents,
});
const post = (
  route,
  items,
  { id = "a", slug = "shop", form = false, attempt = randomUUID(), guest } = {},
) => {
  const headers = {};
  if (id)
    headers.authorization =
      "Bearer " +
      createCustomerSessionToken({ customerId: id, role: "customer", email: id + "@example.test" });
  let init = { headers };
  if (route !== credit) {
    headers["content-type"] = form ? "application/x-www-form-urlencoded" : "application/json";
    init = {
      headers,
      method: "POST",
      body: form
        ? new URLSearchParams({ items: JSON.stringify(items), attempt })
        : JSON.stringify({ items, attempt, guest }),
    };
  }
  return route(new NextRequest("https://example.test/api/store/" + slug, init), {
    params: Promise.resolve({ slug }),
  });
};
for (const route of [credit, reserve, checkout])
  assert.equal((await post(route, [line("A")], { id: "c" })).status, 403);
assert.equal((await post(credit, [], { id: null })).status, 401);
assert.equal((await (await post(credit, [])).json()).balance.balance, 22.6);
assert.equal((await (await post(credit, [], { id: "b" })).json()).balance.balance, 0);
for (const route of [checkout, reserve]) {
  for (const bad of [
    [line("A", 0)],
    [line("A", 1.2)],
    [line("A", -1)],
    [line("A"), null],
    [line("A"), line("A")],
    Array.from({ length: 101 }, (_, i) => line(String(i))),
  ]) {
    assert.equal((await post(route, bad)).status, 400);
  }
  for (const stale of [[line("A"), line("missing")], [line("A", 5)], [line("A", 1, 130)], [line("D")]]) {
    assert.equal((await post(route, stale)).status, 409);
  }
}
assert.equal(draftCount, 0);
assert.equal(holds.size, 0);
const statuses = async (jobs) => (await Promise.all(jobs)).map((r) => r.status).sort();
const attempt = randomUUID();
assert.deepEqual(
  await statuses([0, 1].map(() => post(checkout, [line("A")], { id: null, attempt, form: true }))),
  [303, 409],
);
assert.equal(draftCount, 1);
const held = await Promise.all([0, 1].map(() => post(reserve, [line("A", 2, 150)])));
assert.deepEqual(held.map((r) => r.status).sort(), [200, 409]);
const placed = (await held.find((r) => r.ok).json()).reservation;
assert.equal(placed.subtotal, 3);
assert.equal(placed.lines[0].quantity, 2);
assert.equal(Date.parse(placed.reserveUntil) - Date.parse(holds.get(placed.id).createdAt), 7 * 86400000);
assert.equal(mailCount, 1);
assert.equal((await post(checkout, [line("A", 3)], { id: "b" })).status, 409);
assert.equal((await post(checkout, [line("B")], { id: null })).status, 401);
const pay = await (await post(checkout, [line("B")])).json();
assert.equal(pay.pickupOnly, true);
assert.equal(pay.subtotal, 4.25);
assert.match(pay.checkoutUrl, /sandbox.myshopify.com/);
assert.equal(mailCount, 1);
const row = holds.get(placed.id);
row.reserveUntil = new Date(0).toISOString();
failCancel = true;
assert.equal((await syncPickupReservations(shop.id)).expired, 0);
assert.equal(reservedQuantities([...holds.values()]).get("A"), 2);
failCancel = false;
assert.equal((await syncPickupReservations(shop.id)).expired, 1);
assert.equal(reservedQuantities([...holds.values()]).has("A"), false);
docs.clear();
failComplete = true;
assert.equal((await post(reserve, [line("A", 1)], { id: "b" })).status, 502);
assert.deepEqual(deleted, ["gid://shopify/DraftOrder/" + draftCount]);
failComplete = "timeout";
assert.equal((await post(reserve, [line("A", 2)], { id: "b" })).status, 502);
assert.equal(deleted.length, 1, "A timeout is not proof of rejection");
failComplete = false;
assert.equal(
  (
    await post(reserve, [line("A")], {
      id: null,
      guest: { name: "Test Buyer", phone: "2025550123", email: "not an email" },
    })
  ).status,
  400,
);
// Two signed-in customers can reach the last copy before the first vendor reply.
inventory.push(item("last", 1, 0));
assert.deepEqual(
  await statuses([post(reserve, [line("last")], { id: "b" }), post(checkout, [line("last")], { id: "a" })]),
  [200, 409],
);
inventory.push(item("pair", 2, 0));
assert.deepEqual(
  await statuses([post(reserve, [line("pair")], { id: "b" }), post(checkout, [line("pair")], { id: "a" })]),
  [200, 200],
);
const counter = { slug: "counter", id: "c" };
assert.equal((await post(reserve, [line("C", 1, 10)], counter)).status, 409);
assert.deepEqual(await statuses([0, 1].map(() => post(reserve, [line("C", 1, 200)], counter))), [200, 409]);
const localHold = [...holds.values()].find((h) => h.storeId === "counter");
localHold.reserveUntil = new Date(0).toISOString();
assert.equal((await syncPickupReservations(local.id)).expired, 1);
assert.equal((await post(reserve, [line("C", 3)], counter)).status, 200);
assert.equal((await (await post(credit, [])).json()).balance.balance, 22.6);
assert.equal(networkAttempts, 0);
console.log(
  "PASS authenticated customer credit, cart validation, guest invoices, duplicate races, pickup-only payment, seven-day reservations, failed cancellation, counter holds and expiration.",
);

// Optional read-only test input from a saved store quote. Only commercial fields
// are used. Every account, Shopify variant, invoice and hold stays in memory.
const dialogue = process.argv.find((s) => s === "--dialogs" || s.startsWith("--dialogs="));
const complex = process.argv.find((s) => s.startsWith("--complex="));
const shopping = process.argv.includes("--open-shopping");
if (
  dialogue ||
  complex ||
  shopping ||
  process.argv.includes("--snapshot") ||
  process.argv.includes("--journey")
) {
  const loadSnapshot = (name) =>
    JSON.parse(readFileSync(new URL("../.cache/coach-eval/" + name + ".json", import.meta.url), "utf8"));
  const snapshot = loadSnapshot("checked-shop").inventory;
  const shelf = new Map();
  for (const [name, offer] of Object.entries(snapshot)) {
    for (const copy of [offer, ...(offer.shelfCopies ?? [])]) {
      if (
        copy.cartEligible &&
        copy.inventoryItemId &&
        copy.quantity > 0 &&
        copy.onlineQty != null &&
        copy.listPrice > 0
      ) {
        shelf.set(copy.inventoryItemId, { ...copy, name });
      }
    }
  }
  const { resultOffers, exactCart } = require("@/lib/professor-deck-editor/result-memory");
  let listings = 0,
    withoutId = 0;
  for (const [name, row] of Object.entries(snapshot)) {
    const offers = resultOffers({ [name]: row });
    for (const pick of offers) {
      const tool = { type: "resultCart", cards: ["1"] };
      const [choice] = exactCart([pick], [...offers].reverse(), [], tool).items;
      assert.equal(choice.inventoryItemId, pick.inventoryItemId);
      assert.equal(choice.unitPrice, pick.price);
      assert.equal(choice.collectorNumber, pick.number);
      assert.equal(choice.finish, pick.finish);
      assert.throws(() =>
        exactCart(
          [pick],
          offers.filter((r) => r.inventoryItemId !== pick.inventoryItemId),
          [],
          tool,
        ),
      );
      if (!pick.id) {
        withoutId++;
        assert.throws(() => exactCart([pick], [{ ...pick, name: "Wrong card" }], [], tool));
        if (!pick.number)
          assert.throws(() => exactCart([{ ...pick, inventoryItemId: undefined }], offers, [], tool));
      }
      listings++;
    }
  }
  assert.equal(listings, shelf.size);
  console.log("PASS exact listing and alternative rejection", { listings, withoutId });
  const verify = async (items) => {
    assert(items.length > 0);
    inventory.length = 0;
    const lines = items.map((c, i) => {
      const quote = shelf.get(c.inventoryItemId);
      assert(quote, "Unknown card in checked shop snapshot");
      assert.equal(c.unitPrice, quote.listPrice);
      assert(c.quantity > 0 && c.quantity <= quote.quantity);
      inventory.push({
        ...item(c.inventoryItemId, quote.quantity, quote.onlineQty, quote.listPrice),
        displayName: quote.name,
        shopifyListing: {
          variantId: "gid://shopify/ProductVariant/" + (810000 + i),
          exportPrice: quote.listPrice,
        },
      });
      return line(c.inventoryItemId, c.quantity, Math.round(c.unitPrice * 100));
    });
    const subtotal = lines.reduce((n, l) => n + l.quantity * l.expectedPriceCents, 0) / 100;
    const copies = lines.reduce((n, l) => n + l.quantity, 0);
    const fulfillment = inventory.some((i, j) => i.quantityOnline < lines[j].quantity);
    for (const route of [checkout, reserve]) {
      holds.clear();
      docs.clear();
      const first = inventory[0],
        oldPrice = first.listPrice;
      const before = draftCount,
        previousPending = pendingCount;
      first.shopifyListing.exportPrice += 1;
      assert.equal((await post(route, lines)).status, 409);
      first.shopifyListing.exportPrice = oldPrice;
      inventory.shift();
      assert.equal((await post(route, lines)).status, 409);
      inventory.unshift(first);
      assert.equal(before, draftCount);
      const res = await post(route, lines);
      assert.equal(res.status, 200);
      const json = await res.json();
      const result = route === reserve ? json.reservation : json;
      assert.equal(result.subtotal, subtotal);
      assert.deepEqual(
        result.lines.map((l) => [l.inventoryItemId, l.quantity]),
        lines.map((l) => [l.inventoryItemId, l.quantity]),
      );
      const order = orders.at(-1);
      assert.deepEqual(
        order.lineItems,
        inventory.map((i, j) => ({
          variantId: i.shopifyListing.variantId,
          quantity: lines[j].quantity,
          priceOverride: { amount: i.listPrice.toFixed(2), currencyCode: "USD" },
        })),
      );
      assert.equal(Boolean(order.shippingLine), route === reserve || fulfillment);
      if (order.shippingLine) assert.equal(order.shippingLine.priceWithCurrency.amount, "0.00");
      assert.equal(pendingCount, previousPending + Number(route === reserve));
      if (route === reserve) {
        assert.equal(holds.size, 1);
        assert.ok(holds.get(result.id).shopifyOrderId);
        assert.equal(result.reserveUntil, order.reserveInventoryUntil);
        assert.equal(
          Date.parse(result.reserveUntil) - Date.parse(holds.get(result.id).createdAt),
          7 * 86400000,
        );
      } else {
        assert.match(result.checkoutUrl, /sandbox.myshopify.com/);
        assert.equal(Boolean(result.pickupOnly), fulfillment);
      }
      assert.equal((await post(route, [...lines].reverse())).status, 409);
      assert.equal(before + 1, draftCount);
      if (route === reserve || fulfillment) {
        const active = [...holds.values()][0];
        const beforeSales = recordedSales.length;
        const beforeMail = mailCount;
        assert.equal(
          Date.parse(active.reserveUntil) - Date.parse(active.createdAt),
          route === reserve ? 7 * 86400000 : 86400000,
        );
        settlement = {
          id: active.shopifyOrderId ?? "gid://shopify/Order/999",
          name: "NET-TEST",
          fullyPaid: true,
          lineItems: {
            nodes: order.lineItems.map((l, i) => ({
              id: "gid://shopify/LineItem/" + i,
              quantity: l.quantity,
              variant: { id: l.variantId },
              originalUnitPriceSet: { shopMoney: l.priceOverride },
            })),
          },
        };
        assert.equal((await syncPickupReservations("shop")).completed, 1);
        assert.equal((await syncPickupReservations("shop")).completed, 0);
        assert.equal(holds.get(active.id).status, "completed");
        assert.equal(reservedQuantities([...holds.values()]).size, 0);
        assert.equal(mailCount, beforeMail + Number(route === checkout));
        assert.equal(recordedSales.length, beforeSales + 1);
        assert.deepEqual(
          recordedSales.at(-1).order.line_items.map((i) => [i.variant_id, i.quantity, i.price]),
          order.lineItems.map((i) => [i.variantId.split("/").at(-1), i.quantity, i.priceOverride.amount]),
        );
        settlement = null;
      }
    }
    return { lines: lines.length, copies, subtotal, pickupOnly: fulfillment };
  };
  const names = [...new Set([...shelf.values()].map((x) => x.name))].slice(0, 100);
  const plan = planMissingCart(
    names.map((name) => ({ name, copies: 1 })),
    snapshot,
    [],
  );
  assert.equal(plan.items.length, 100);
  console.log("PASS 100 distinct offers via deck bridge", await verify(plan.items));
  if (process.argv.includes("--journey")) {
    const results = [];
    const initialSales = recordedSales.length;
    const before = draftCount,
      previousPending = pendingCount;
    for (const basket of loadSnapshot("journey-carts")) results.push(await verify(basket.items));
    assert(results.length > 0);
    assert.equal(draftCount - before, 2 * results.length);
    assert.equal(pendingCount - previousPending, results.length);
    console.log("PASS Professor carts using simulated Shopify responses", {
      carts: results.length,
      lines: results.reduce((n, b) => n + b.lines, 0),
      copies: results.reduce((n, b) => n + b.copies, 0),
      subtotal: results.reduce((n, b) => n + Math.round(b.subtotal * 100), 0) / 100,
      pickupInvoices: results.filter((b) => b.pickupOnly).length,
      standardInvoices: results.filter((b) => !b.pickupOnly).length,
      pendingOrders: pendingCount - previousPending,
      simulatedSettlements: recordedSales.length - initialSales,
      networkAttempts,
    });
  }
  if (shopping) {
    const { replayShopping } = await import("./lib/replay-open-shopping.mjs");
    const currentBalance = async () => (await (await post(credit, [])).json()).balance.balance;
    const before = await currentBalance();
    const drafts = draftCount,
      pending = pendingCount;
    const baskets = await replayShopping({ snapshot, verify, loadSnapshot });
    assert.equal(draftCount - drafts, baskets * 2);
    assert.equal(pendingCount - pending, baskets);
    assert.equal(await currentBalance(), before, "A review may not spend credit");
    console.log("PASS isolated shopping handoffs", {
      baskets,
      drafts: draftCount - drafts,
      pending: pendingCount - pending,
      networkAttempts,
    });
  }
  if (complex) {
    const { replayComplex } = await import("./lib/replay-complex-checkout.mjs");
    await replayComplex({
      snapshot,
      verify,
      loadSnapshot,
      versions: complex.slice("--complex=".length).split(","),
    });
  }
  if (dialogue) {
    const { replayCartDialogs } = await import("./lib/replay-professor-cart.mjs");
    await replayCartDialogs({ snapshot, verify, loadSnapshot, prefix: dialogue.slice("--dialogs=".length) });
  }
  assert.equal(networkAttempts, 0);
}
