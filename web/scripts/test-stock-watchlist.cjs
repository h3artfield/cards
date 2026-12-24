// From web/ run node scripts/test-stock-watchlist.cjs. No credentials or network.
const ts = require("typescript"),
  fs = require("fs"),
  M = require("module"),
  path = require("path");
const resolve = M._resolveFilename;
M._resolveFilename = function (file, ...args) {
  return resolve.call(this, file.startsWith("@/") ? path.resolve("src", file.slice(2)) : file, ...args);
};
require.extensions[".ts"] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText,
    f
  );

const assert = require("node:assert/strict");
const originalLoad = M._load;
const shop = { id: "store", storeSlug: "fixture", storeName: "Demo & Shop" };
const player = (id) => ({ id, storeId: "store", email: id + "@example.invalid" });
const mail = [];
let database = null,
  stock = [],
  fail = false,
  viewer = "amy";
process.env.NODE_ENV = "test";
global.fetch = async () => {
  throw Error("Unexpected network request");
};
M._load = function (id, parent, ...rest) {
  if (id === "../firebase/admin") return { getAdminFirestore: () => database };
  if (id === "../storage/data-store")
    return {
      dataStore: {
        getCustomer: async (id) => player(id),
        listStores: async () => [shop],
        getInventory: async () => stock,
      },
    };
  if (id === "../processing/notifications")
    return {
      sendEmail: async (message) => {
        if (fail) return false;
        mail.push(message);
        return true;
      },
    };
  if (id === "../app-url") return { getConfiguredAppUrl: () => "https://local.test" };
  if (id === "./status") return { inventoryEffectiveQuantity: (row) => row.quantity };
  if (id === "@/lib/api-utils")
    return {
      jsonError: (error, status) => Response.json({ error }, { status }),
      handleRouteError: (e) => {
        throw e;
      },
    };
  if (id === "@/lib/auth/customer-auth")
    return {
      requireCustomerSession: () =>
        viewer ? { customerId: viewer } : new Response(null, { status: 401 }),
      loadCustomer: async (id) => player(id),
    };
  if (id === "@/lib/auth/customer-store-binding")
    return {
      customerCanActAtStore: (p, id) => p.storeId === id,
      boundStoreName: async () => shop.storeName,
      storeMismatchResponse: () => new Response(null, { status: 403 }),
    };
  if (id === "@/lib/deck-builder/deck-builder-service")
    return { resolveStoreBySlug: async (slug) => (slug === "fixture" ? shop : { id: "other" }) };
  return originalLoad.call(this, id, parent, ...rest);
};
const lib = path.resolve("src/lib/inventory/stock-notify");
const api = path.resolve("src/app/api/store/[slug]/inventory/stock-notify");
require(lib + "-match.selftest.ts");
const store = require(lib + "-store.ts");
const { runStockNotifyNightly: run } = require(lib + "-run.ts");
const route = require(api + "/route.ts");
const stop = require(api + "/stop/route.ts");
const context = (slug) => ({ params: Promise.resolve({ slug }) });
const request = (method, body, slug = "fixture") =>
  route[method](
    {
      method,
      headers: new Headers({ "Content-Type": "application/json" }),
      json: async () => body,
    },
    context(slug)
  );
async function send(method, body) {
  const response = await request(method, body);
  assert.equal(response.status, 200);
  return response.json();
}
const read = () => send("GET");
const add = (...cardNames) => send("POST", { cardNames });
const change = (action, name) => send("PATCH", { action, name });
const follow = (url, method = "GET", slug = "fixture", confirm = "stop") =>
  stop[method](
    {
      method,
      nextUrl: new URL(url),
      formData: async () => new URLSearchParams({ confirm }),
    },
    context(slug)
  );
const fill = (...names) => {
  stock = names.map((displayName) => ({ displayName, quantity: 2 }));
};
const soul = "Soul's Attendant";
async function test() {
  viewer = null;
  assert.equal((await request("GET")).status, 401);
  viewer = "amy";
  assert.equal((await request("GET", null, "wrong")).status, 403);
  assert.equal((await request("POST", { cardNames: [null] })).status, 400);
  assert.equal((await request("PATCH", { action: "stop" })).status, 400);
  assert.equal((await add(soul)).cardCount, 1);
  assert.equal((await add("SOUL’S ATTENDANT (Borderless)", "Opt", "opt", "Ponder")).cardCount, 2);
  assert.equal((await add(soul)).cardCount, 0);
  assert.equal((await read()).cards.length, 3);
  await change("pause");
  fill(soul, "Opt");
  assert.equal((await run()).emailed, 0);
  viewer = "ben";
  assert.deepEqual(await read(), { paused: false, cards: [] });
  await add(soul);
  assert.equal((await run()).emailed, 1);
  assert.equal(mail[0].to, player("ben").email);
  viewer = "amy";
  await change("resume");
  await Promise.all([run(), run()]);
  assert.equal(mail.length, 2);
  assert.equal(mail[1].to, player(viewer).email);
  assert.match(mail[1].html, /Demo &amp; Shop/);
  assert.match(mail[1].html, /collection\?watchlist=1/);
  const links = [...mail[1].html.matchAll(/<strong>([^<]+)<\/strong> · <a href="([^"]+)"/g)];
  assert.equal(links.length, 2);
  const link = links.find((m) => m[1] === soul)[2].replaceAll("&amp;", "&");
  assert.equal((await run()).emailed, 0);
  const before = await read();
  assert.match(await (await follow(link)).text(), /Turn off alerts for this card/);
  assert.equal((await follow(link, "POST", "wrong")).status, 404);
  assert.equal((await follow(link + "x", "POST")).status, 404);
  assert.equal((await follow(link, "POST", "fixture", "")).status, 404);
  assert.deepEqual(await read(), before);
  for (let i = 0; i < 2; i++) assert.equal((await follow(link, "POST")).status, 200);
  const status = async (n) =>
    (await read()).cards.find((c) => c.name.toLowerCase() === n.toLowerCase())?.status;
  assert.equal(await status(soul), "off");
  assert.equal(await status("Opt"), "sent");
  assert.equal(await status("Ponder"), "waiting");
  viewer = "ben";
  assert.equal(await status(soul), "sent");
  viewer = "amy";
  assert.equal((await add("Soul’s Attendant (Foil)")).skipped, 1);
  await change("stop", "Ponder");
  fill(soul, "Ponder");
  assert.equal((await run()).emailed, 0);
  assert.equal(await status("Ponder"), "off");
  await change("watch", soul);
  assert.equal((await follow(link, "POST")).status, 404);
  fail = true;
  assert.equal((await run()).failed, 1);
  assert.equal(await status(soul), "waiting");
  fail = false;
  assert.equal((await run()).emailed, 1);
  assert.equal((await run()).emailed, 0);
  await add("Daze");
  const owner = { customerId: viewer, storeId: shop.id };
  const rows = await store.prepareStockQueue(owner);
  const row = rows.find((r) => r.cards.some((c) => c.name === "Daze"));
  const stale = () =>
    store.claimStockMessages(
      owner,
      rows,
      [{ requestId: row.id, cardNames: ["Daze"] }],
      new Date().toISOString()
    );
  await change("pause");
  assert.deepEqual(await stale(), []);
  await change("resume");
  await change("stop", "Daze");
  assert.deepEqual(await stale(), []);
  // Simulate old Firestore documents from before card states and preferences existed.
  const tables = new Map();
  const table = (name) => {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name);
  };
  const requests = table("stockNotifyRequests");
  const previous = {
    customerId: "amy",
    customerEmail: "old@example.invalid",
    storeId: shop.id,
    storeSlug: "fixture",
  };
  requests.set("early", { ...previous, createdAt: "2026-01-01", cardNames: [soul, "Opt"] });
  requests.set("later", {
    ...previous,
    createdAt: "2026-02-01",
    cardNames: ["Soul’s Attendant (Borderless)", "Daze"],
  });
  requests.set("sent", {
    ...previous,
    createdAt: "2026-03-01",
    cards: [{ name: "Opt", holding: true, notifiedAt: "yesterday" }],
  });
  requests.set("sold", {
    ...previous,
    createdAt: "2026-01-01",
    closed: true,
    cards: [{ name: "Ponder", holding: false, notifiedAt: "2026-02-01" }],
  });
  requests.set("pending", { ...previous, createdAt: "2026-01-02", cardNames: ["Ponder"] });
  requests.set("wrongshop", { ...previous, storeId: "other", cardNames: ["Mana Leak"] });
  function collection(name) {
    const rows = table(name);
    const doc = (id) => ({
      id,
      data: () => structuredClone(rows.get(id)),
      get: async () => doc(id),
      exists: rows.has(id),
      save: (value) => rows.set(id, structuredClone(value)),
    });
    const get = async () => ({ docs: Array.from(rows.keys(), doc) });
    return {
      doc,
      get,
      where: (key, op, value) => ({
        get: async () => ({ docs: (await get()).docs.filter((d) => d.data()[key] === value) }),
      }),
    };
  }
  database = {
    collection,
    runTransaction: async (action) =>
      action({ get: (q) => q.get(), set: (ref, data) => ref.save(data) }),
  };
  fill(soul, "Opt", "Daze", "Ponder");
  assert.equal((await read()).cards.length, 4);
  assert.equal((await run()).cards, 2);
  assert.equal(mail.at(-1).to, player("amy").email);
  assert.doesNotMatch(mail.at(-1).html, /Opt|Ponder/);
  assert.equal(await status("Ponder"), "sent");
  await change("stop", "Ponder");
  assert.equal((await add("Ponder")).skipped, 1);
  assert.equal((await run()).emailed, 0);
  assert.deepEqual(requests.get("early").cardNames, [soul]);
  assert.deepEqual(requests.get("later").cardNames, ["Daze"]);
  assert.equal(requests.get("wrongshop").cards, undefined);
  await change("stop", soul);
  assert.equal((await add(soul)).skipped, 1);
  await change("pause");
  assert.equal((await read()).paused, true);
  assert.equal((await run()).emailed, 0);
  assert.equal((await read()).paused, true);
  console.log("Legacy duplicates, previous deliveries, changed address and saved preferences passed.");
  console.log(
    "Watchlist, consolidated mail, scoped opt-outs, stale links, retries and overlapping jobs passed."
  );
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
