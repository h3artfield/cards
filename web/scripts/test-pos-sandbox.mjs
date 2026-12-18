// From web: node scripts/test-pos-sandbox.mjs. No environment file, database or vendor calls.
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
const firebase = fileURLToPath(new URL("lib/firebase/admin.ts", src));
require.cache[firebase] = {
  id: firebase,
  filename: firebase,
  loaded: true,
  exports: { getAdminFirestore: () => null },
};
const { NextRequest } = require("next/server");
const { POST } = require("@/app/api/admin/pos/test/route");
const { createAdminSessionToken } = require("@/lib/auth/admin-session");
const { createStaffSessionToken } = require("@/lib/auth/staff-session");
const { saveStaffMember } = require("@/lib/staff/staff-members");
const { testCatalog } = require("@/lib/pos/sandbox");
const storeId = "red";
const admin = createAdminSessionToken({
  userId: "merchant",
  email: "merchant@example.test",
  role: "store",
  storeId,
  activeStoreId: storeId,
});
const base = "admin_session=" + admin;
async function actor(role, shop) {
  const profile = { id: randomUUID(), storeId: shop, role, name: "Fixture", active: true };
  await saveStaffMember(profile);
  return (
    base +
    "; staff_session=" +
    createStaffSessionToken({ storeId: shop, staffId: profile.id, role, name: profile.name })
  );
}
const owner = await actor("owner", storeId);
const clerk = await actor("clerk", storeId);
const alternate = await actor("owner", "blue");
const token = randomUUID();
const square = { storeId, provider: "square", token };
const clover = { storeId, provider: "clover", merchantId: "ABCD123456789", token };
const log = [];
let result;
globalThis.fetch = async (url, options) => {
  log.push({ url, options });
  if (result instanceof Error) throw result;
  return result;
};
async function post(cookie, input) {
  const response = await POST(
    new NextRequest("https://fixture.example.test/api/admin/pos/test", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify(input),
    }),
  );
  const body = await response.json();
  assert.ok(!JSON.stringify(body).includes(token));
  if (response.ok) assert.match(response.headers.get("cache-control"), /no-store/);
  return { status: response.status, body };
}
assert.equal((await post("", square)).status, 401);
for (const user of [base, clerk, alternate]) assert.equal((await post(user, square)).status, 403);
assert.equal((await post(owner, { ...square, storeId: "blue" })).status, 403);
for (const input of [
  { ...square, provider: "unknown" },
  { ...square, token: "" },
  { ...clover, merchantId: "bad value" },
]) {
  assert.equal((await post(owner, input)).status, 400);
}
assert.equal(log.length, 0);
result = Response.json({
  objects: [
    { type: "ITEM", item_data: { name: "Booster", variations: [{ item_variation_data: { sku: "S-1" } }] } },
  ],
});
assert.deepEqual((await post(owner, square)).body, {
  provider: "square",
  items: [{ name: "Booster", sku: "S-1" }],
});
assert.equal(log[0].url, "https://connect.squareupsandbox.com/v2/catalog/list?types=ITEM");
assert.ok(log[0].options.headers["Square-Version"]);
result = Response.json({
  elements: Array.from({ length: 9 }, () => ({ id: "test", name: "Sleeves", sku: "C-1", internal: token })),
});
const preview = await post(owner, clover);
assert.equal(preview.body.items.length, 5);
assert.deepEqual(preview.body.items[0], { name: "Sleeves", sku: "C-1" });
assert.equal(log[1].url, "https://apisandbox.dev.clover.com/v3/merchants/ABCD123456789/items?limit=5");
for (const { options } of log) {
  assert.equal(options.method, "GET");
  assert.equal(options.redirect, "error");
  assert.equal(options.cache, "no-store");
  assert.ok(options.headers["User-Agent"]);
  assert.equal(options.headers.Authorization, "Bearer " + token);
}
for (const [upstream, expected] of [
  [401, 422],
  [403, 422],
  [429, 429],
  [500, 502],
]) {
  result = Response.json({ message: token }, { status: upstream });
  assert.equal((await post(owner, clover)).status, expected);
}
result = new Error(token);
assert.equal((await post(owner, square)).status, 502);
for (const [input, payload] of [
  [square, { objects: [] }],
  [clover, { elements: [] }],
]) {
  result = Response.json(payload);
  assert.deepEqual((await testCatalog(input)).items, []);
  result = Response.json({ message: token });
  await assert.rejects(testCatalog(input), (e) => e.status === 502 && !e.message.includes(token));
}
result = Response.json({ elements: [{ name: token, sku: token }] });
assert.deepEqual((await testCatalog(clover)).items, [{ name: "Unnamed item", sku: null }]);
assert.equal((await post(owner, square)).status, 429);
console.log(
  "POS sandbox route passed: owner scope, both catalog previews, errors, redaction, access limits. Fixtures only.",
);
