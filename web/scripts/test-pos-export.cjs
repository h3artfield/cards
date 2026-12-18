// Run from web with node --permission --allow-fs-read=. scripts/test-pos-export.cjs.
// Only allow specific local modules. No store, cookie, Shopify or email adapters run.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const ts = require("typescript");
const { runInNewContext } = require("node:vm");
const fixtures = new Map([
  ["@/lib/pickup/counter", {}],
  ["@/lib/pickup/counter-local", {}],
  ["node:crypto", require("node:crypto")],
  ["next/server", { NextResponse: Response }],
  ["@/lib/firebase/collections", {}],
  ["@/lib/auth/admin-session", { readAdminSessionFromRequest: (req) => req.session }],
  ["@/lib/auth/staff-session", { readStaffSessionFromRequest: (req) => req.staff }],
  [
    "@/lib/staff/staff-members",
    {
      listStaffMembers: async () => [],
      activeOwnerCount: () => 0,
      getStaffMember: async (store, id) => ({ role: id, active: true }),
    },
  ],
  ["@/lib/api-utils", { jsonError: (error, status) => Response.json({ error }, { status }) }],
]);
function load(key) {
  if (fixtures.has(key)) return fixtures.get(key);
  if (key.startsWith("@/lib/shopify/") || key === "@/lib/pickup/confirmation-email") return {};
  if (
    !/^@\/(?:app\/api\/admin\/pos-export\/route|lib\/(?:staff\/(?:owner-access|settings-access)|admin-auth|pickup\/reservations|inventory\/(?:pos-export|inventory-finish-v1|shelf-row-edit|shelf-location|status|sell-price)|shipping\/csv-utils))$/.test(
      key,
    )
  )
    throw Error("Unexpected module " + key);
  const filename = path.resolve("src", key.slice(2) + ".ts");
  const exports = {};
  const source = ts.transpile(fs.readFileSync(filename, "utf8"), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  });
  runInNewContext(
    source,
    {
      exports,
      Response,
      require: (target) =>
        load(target.startsWith(".") ? path.posix.join(path.posix.dirname(key), target) : target),
    },
    { filename },
  );
  fixtures.set(key, exports);
  return exports;
}

async function test() {
  const { parseCsv } = load("@/lib/shipping/csv-utils");
  const { posSnapshot } = load("@/lib/inventory/pos-export");
  const item = {
    storeId: "a",
    id: "private-row",
    source: "manual",
    status: "listed",
    productName: 'Dragon, "été"',
    setName: "Rare\nSet",
    cardNumber: "0006",
    tcgplayerCondition: "Near Mint Foil",
    quantityOnHand: 10,
    quantityReserved: 2,
    quantityCommitted: 1,
    quantityDamaged: 1,
    quantityInStore: 10,
    quantityOnline: 10,
    listPrice: 3.5,
    shopifyListing: { sku: "0090", variantId: "private-variant" },
    staffNote: "private-note",
    purchasePrice: 1337,
    addedBy: "private-person",
    orderNumber: "private-order",
  };
  const items = [
    item,
    { ...item, storeId: "b", productName: "Other store" },
    { ...item, status: "withdrawn" },
    { ...item, status: "sold" },
    { storeId: "a", id: "one", displayName: "Single", condition: "NM" },
  ];
  const holds = ["active", "completed", "expired", "cancelled"].map((status) => ({
    status,
    storeId: "a",
    customerEmail: "private-contact",
    lines: [{ inventoryItemId: item.id, quantity: 4 }],
  }));
  holds.push({ ...holds[0], storeId: "b" });
  const reads = [];
  fixtures.set("@/lib/storage/data-store", {
    dataStore: {
      getInventory: async (id) => {
        reads.push(id);
        return items;
      },
      getPickupReservations: async (id) => {
        reads.push(id);
        return holds;
      },
    },
  });
  const { GET } = load("@/app/api/admin/pos-export/route");
  const req = {
    session: { role: "store", storeId: "a" },
    staff: { staffId: "owner", storeId: "a" },
    nextUrl: new URL("https://fixture.invalid/?expectedStoreId=a"),
  };
  for (const [extra, status] of [
    [{ session: null }, 401],
    [{ staff: null }, 403],
    [{ staff: { storeId: "a", staffId: "clerk" } }, 403],
    [{ staff: { storeId: "b", staffId: "owner" } }, 403],
    [{ nextUrl: new URL("https://fixture.invalid/?expectedStoreId=b") }, 409],
    [{ nextUrl: new URL("https://fixture.invalid/?storeId=b&expectedStoreId=a") }, 409],
  ])
    assert.equal((await GET({ ...req, ...extra })).status, status);
  assert.deepEqual(reads, []);
  const response = await GET(req);
  assert.equal(response.status, 200);
  assert.deepEqual(reads, ["a", "a"]);
  assert.equal(response.headers.get("X-Inventory-Rows"), "2");
  assert.equal(response.headers.get("X-Inventory-Available"), "3");
  assert.match(response.headers.get("content-disposition"), /^attachment; filename="inventory-.*\.csv"$/);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const csv = await response.text();
  assert.doesNotMatch(csv, /Other store|private-|1337/);
  const [header, first, single] = parseCsv(csv);
  const pick = (name) => first[header.indexOf(name)];
  assert.equal(first.length, header.length);
  assert.equal(single.length, header.length);
  assert.equal(pick("SKU"), "0090");
  assert.equal(pick("Product name"), item.productName);
  assert.equal(pick("Set"), "Rare Set");
  assert.equal(pick("Collector number"), "0006");
  assert.equal(pick("Finish (inferred)"), "foil");
  assert.equal(pick("Price USD"), "3.50");
  assert.equal(pick("Pickup holds"), "4");
  assert.equal(pick("Available"), "2");
  assert.equal(single[header.indexOf("Available")], "1");
  for (const marker of ["=", "+", "-", "@", "\t=", "\r\n@", "\u200b+", "＝", "＋", "－", "＠"]) {
    const snapshot = posSnapshot("a", [{ ...item, productName: " " + marker + '1,2"' }], new Map());
    const table = parseCsv(snapshot.csv.slice(1));
    assert.equal(table.length, 2);
    assert.equal(table[1].length, header.length);
    assert.match(table[1][2], /^'/);
  }
  assert.equal(posSnapshot("a", [], new Map()).count, 0);
  assert.equal(posSnapshot("a", [item], new Map([[item.id, 15]])).available, 0);
  assert.throws(() => posSnapshot("a", [{ ...item, quantityOnHand: NaN }], new Map()));
  assert.equal(posSnapshot("b", items, new Map()).available, 6);
  assert(!posSnapshot("b", items, new Map()).csv.includes(first[0]));
  console.log(
    "POS CSV: session, owner, switch, isolation, holds, formula handling, escaping, privacy and empty stock passed",
  );
}
test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
