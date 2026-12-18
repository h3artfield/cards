// Run from web with Node 22.15+ using node scripts/test-signup-activation.mjs.
// Calls real application routes. Only storage I/O, bootstrapping and remote Stripe
// operations are replaced. Never start Next.js or read developer credentials.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import net from "node:net";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const src = new URL("../src/", import.meta.url);
const forbid = () => {
  throw new Error("Network access disabled in signup fixtures");
};
net.Socket.prototype.connect = forbid;
globalThis.fetch = forbid;
process.env.ADMIN_SESSION_SECRET = randomUUID();
const { NextRequest } = require("next/server");
const Stripe = require("stripe");
const webhooks = new Stripe("offline-fixture-only").webhooks;
const signingSecret = randomUUID();
const origin = "https://counter.example.test";
const fixture = { stores: {}, adminUsers: [], adminLogs: [] };
const handles = new Map();
const customers = new Map();
const sessions = new Map();
const subscriptions = new Map();
let interrupt = false;
const gateway = {
  webhooks,
  customers: {
    create(payload, { idempotencyKey }) {
      if (!customers.has(idempotencyKey)) customers.set(idempotencyKey, { ...payload, id: randomUUID() });
      return customers.get(idempotencyKey);
    },
  },
  subscriptions: {
    list: ({ customer }) => ({
      data: [...subscriptions.values()].filter((row) => row.customer === customer),
    }),
    retrieve(id) {
      assert.ok(subscriptions.has(id));
      return structuredClone(subscriptions.get(id));
    },
  },
  checkout: {
    sessions: {
      list: ({ customer }) => ({
        data: [...sessions.values()].filter((row) => row.customer === customer).reverse(),
      }),
      create(payload, { idempotencyKey }) {
        if (!sessions.has(idempotencyKey)) {
          const id = randomUUID();
          sessions.set(idempotencyKey, { ...payload, id, url: origin + "/checkout/" + id, status: "open" });
        }
        if (interrupt) throw new Error("Simulated lost response after creation");
        return sessions.get(idempotencyKey);
      },
    },
  },
  billingPortal: {
    sessions: { create: ({ customer }) => ({ url: origin + "/portal/" + customer }) },
  },
};

// Load app TypeScript directly. Resolve aliases and inject only local fixtures at module boundaries.
registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith("@/") ||
      (context.parentURL?.startsWith(src.href) && specifier.startsWith("."))
    ) {
      const path = specifier.startsWith("@/")
        ? new URL(specifier.slice(2), src)
        : new URL(specifier, context.parentURL);
      return {
        url: path.href + (existsSync(new URL(path.href + ".tsx")) ? ".tsx" : ".ts"),
        format: "commonjs",
        shortCircuit: true,
      };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith(src.href) && /\.tsx?$/.test(url)) {
      const source = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
        fileName: fileURLToPath(url),
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText;
      return { source, format: "commonjs", shortCircuit: true };
    }
    return next(url, context);
  },
});
function inject(path, exports) {
  const id = fileURLToPath(new URL("lib/" + path + ".ts", src));
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
inject("storage/ensure-seed", { ensureSeedData: async () => {} });
inject("storage/dev-file-store", {
  readDevMemoryState: async () => structuredClone(fixture),
  mutateDevMemory: async (update) => {
    const working = structuredClone(fixture);
    await update(working);
    Object.assign(fixture, working);
  },
});
inject("firebase/admin", {
  isAdminConfigured: () => false,
  getAdminFirestore: () => null,
  requireFirestore: forbid,
});
inject("cloud-env", { isCloudDeployment: () => false });
inject("stripe/config", {
  stripeConfigured: () => true,
  getStripeWebhookSecret: () => signingSecret,
  getStripeStorePriceId: () => "fixture-price",
  getAppBaseUrl: () => origin,
  STRIPE_BILLING_CONTACT_EMAIL: "test@example.test",
});
inject("stripe/client", { getStripe: () => gateway });
let renderedSession;
const context = fileURLToPath(new URL("context/AdminContext.tsx", src));
require.cache[context] = {
  id: context,
  filename: context,
  loaded: true,
  exports: { useAdmin: () => renderedSession, AdminProvider: ({ children }) => children },
};
const { dataStore } = require("@/lib/storage/data-store");
const { DEFAULT_STORE_SETTINGS } = require("@/lib/constants");
const original = {
  ...DEFAULT_STORE_SETTINGS,
  id: "legacy",
  storeSlug: "first-shop",
  storeName: "First shop",
};
fixture.stores.legacy = structuredClone(original);

async function call(path, { method = "POST", payload, cookie, signed } = {}) {
  const headers = new Headers({ "Content-Type": "application/json" });
  const body = JSON.stringify(payload);
  if (cookie) headers.set("cookie", cookie);
  if (signed)
    headers.set(
      "stripe-signature",
      webhooks.generateTestHeaderString({ payload: body, secret: signingSecret }),
    );
  const req = new NextRequest(origin + "/api/" + path, { method, headers, body });
  const res = await require("@/app/api/" + path + "/route")[method](req);
  return { status: res.status, data: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] };
}
const signup = (payload) => call("store/signup", { payload });
const checkout = (cookie) => call("billing/checkout", { cookie });
const me = async (cookie) => (await call("admin/me", { method: "GET", cookie })).data;
const visible = async () => (await call("stores", { method: "GET" })).data.stores.map((row) => row.slug);
async function deliver(type, object) {
  const result = await call("stripe/webhook", {
    signed: true,
    payload: { id: randomUUID(), type, data: { object } },
  });
  assert.equal(result.status, 200);
}
const merchant = {
  campaign:"reel-pickup-v1-b",
  storeName: "Northwood Cards",
  ownerName: "Sample Merchant",
  email: "owner@northwood.example.test",
  phone: "555-0100",
  address: "1 Fictional Place",
  password: randomUUID(),
};

for (const lost of [true, false]) {
  interrupt = lost;
  const payload = lost ? merchant : { ...merchant,campaign:"untrusted", storeName: "Third Shop", email: "third@example.test" };
  const count = customers.size;
  const response = await signup(payload);
  assert.equal(response.status, lost ? 503 : 200);
  assert.equal(customers.size, count + 1);
  assert.equal(sessions.size, count + 1);
  const session = [...sessions.values()].at(-1);
  const id = session.metadata.storeId;
  assert.equal(fixture.stores[id].signupCampaign,lost?"reel-pickup-v1-b":undefined);
  const slug = fixture.stores[id].storeSlug;
  assert.equal(fixture.adminUsers.filter((u) => u.storeId === id).length, 1);
  assert.ok(!fixture.adminUsers.some((user) => user.passwordHash === payload.password));
  assert.equal(await dataStore.getStoreBySlug(slug), null);
  assert.ok(!(await visible()).includes(slug));
  let cookie = response.cookie;
  if (lost) {
    assert.ok(!cookie);
    assert.equal((await signup({ ...payload, storeName: "Different name" })).status, 409);
    assert.equal((await signup({ ...payload, email: "other@example.test" })).status, 409);
    interrupt = false;
    const login = await call("admin/login", {
      payload: { email: payload.email, password: payload.password, expectedRole: "store" },
    });
    assert.equal(login.status, 200);
    cookie = login.cookie;
  } else {
    assert.equal(response.data.checkoutUrl, session.url);
    assert.equal(response.data.storeId, id);
  }
  assert.ok(cookie);
  const account = await me(cookie);
  assert.equal(account.activeStore.id, id);
  assert.equal(account.subscriptionActive, false);
  assert.equal((await checkout(cookie)).data.checkoutUrl, session.url);
  assert.equal(sessions.size, count + 1);
  assert.equal(customers.size, count + 1);
  const sub = {
    id: randomUUID(),
    metadata: { storeId: id },
    customer: session.customer,
    status: "incomplete",
  };
  subscriptions.set(sub.id, sub);
  session.status = "complete";
  session.subscription = sub.id;
  await deliver("checkout.session.completed", session);
  assert.equal((await me(cookie)).subscriptionActive, false);
  assert.ok(!(await visible()).includes(slug));
  assert.equal((await checkout(cookie)).status, 409);
  sub.status = "active";
  await deliver("customer.subscription.updated", sub);
  await deliver("checkout.session.completed", session);
  assert.equal((await me(cookie)).subscriptionActive, true);
  assert.equal((await dataStore.getStoreBySlug(slug)).id, id);
  assert.ok((await visible()).includes(slug));
  assert.equal((await checkout(cookie)).status, 409);
  assert.equal(
    (await call("billing/portal", { cookie })).data.portalUrl,
    origin + "/portal/" + session.customer,
  );
  assert.deepEqual(fixture.stores.legacy, original);

  if(lost)assert.equal(require("@/lib/sales-campaign").conversions([await dataStore.getStoreBySlug(slug)])[0].stage,"Active");
  const activated = await me(cookie);
  assert.equal(activated.staffSetupNeeded, true);
  const { canOpenStoreSettings } = require("@/lib/staff/settings-access");
  assert.equal(canOpenStoreSettings(activated.session, id, activated.staff?.role), false);
  const { createElement } = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { StaffGate } = require("@/components/admin/StaffGate");
  renderedSession = activated;
  const form = renderToStaticMarkup(createElement(StaffGate));
  assert.match(form, /Create owner profile/);
  for (const key of ["pin", "pin2", "storePassword"]) assert.ok(form.includes('name="' + key + '"'));
  const setup = await call("admin/staff", {
    cookie,
    payload: { setup: true, storePassword: payload.password, name: payload.ownerName, pin: "486215" },
  });
  assert.equal(setup.status, 200);
  assert.ok(setup.cookie);
  const withOwner = await me(cookie + "; " + setup.cookie);
  assert.equal(withOwner.staffSetupNeeded, false);
  assert.equal(withOwner.staff.role, "owner");
  assert.equal(canOpenStoreSettings(withOwner.session, id, withOwner.staff.role), true);
  assert.equal(canOpenStoreSettings(withOwner.session, id, "clerk"), false);
  assert.equal(canOpenStoreSettings(withOwner.session, "legacy", withOwner.staff.role), false);
  assert.equal((await checkout(cookie)).status, 403);
  renderedSession = await me(cookie);
  const BillingPage = require("@/app/(marketing)/billing/page").default;
  const billingGate = renderToStaticMarkup(createElement(BillingPage));
  assert.match(billingGate, /Owner sign-in required/);
  assert.match(billingGate, /name="pin"/);
  assert.match(billingGate, /Your name/);
  const signin = await call("admin/staff/sign-in", {
    cookie,
    payload: { staffId: withOwner.staff.staffId, pin: "486215" },
  });
  assert.equal(signin.status, 200);
  const ownerCookie = cookie + "; " + signin.cookie;
  assert.equal((await call("billing/portal", { cookie: ownerCookie })).status, 200);
  handles.set(id, { cookie: ownerCookie, sub, session });
  console.log(
    "PASS",
    lost ? "lost checkout response, owner login and recovery" : "normal signup and checkout",
    "through verified activation, portal, first owner PIN and settings access",
  );
}
assert.equal(customers.size, 2);
assert.equal(sessions.size, 2);
console.log("PASS existing shop unchanged, two unique new customers, two checkout sessions");

// A failed renewal recovers on settlement. A later cancellation must not undo a replacement plan.
const [{ cookie, sub, session }, other] = handles.values();
sub.status = "past_due";
await deliver("invoice.payment_failed", { subscription: sub.id });
assert.equal((await me(cookie)).subscriptionActive, false);
assert.equal((await checkout(cookie)).status, 409);
assert.equal((await me(other.cookie)).subscriptionActive, true);
sub.status = "active";
await deliver("invoice.paid", { subscription: sub.id });
assert.equal((await me(cookie)).subscriptionActive, true, "paid renewal must recover access");
sub.status = "canceled";
await deliver("customer.subscription.deleted", sub);
assert.equal((await me(cookie)).subscriptionActive, false);
const replacement = await checkout(cookie);
assert.equal(replacement.status, 200);
assert.notEqual(replacement.data.checkoutUrl, session.url);
assert.equal(customers.size, 2);
const current = { ...sub, id: randomUUID(), status: "active" };
subscriptions.set(current.id, current);
await deliver("customer.subscription.created", current);
assert.equal((await me(cookie)).subscriptionActive, true);
await deliver("customer.subscription.deleted", sub);
assert.equal(
  (await me(cookie)).subscriptionActive,
  true,
  "late cancellation must not revert an active replacement",
);
assert.equal((await me(cookie)).subscription.stripeSubscriptionId, current.id);
assert.equal((await me(other.cookie)).subscriptionActive, true);
assert.deepEqual(fixture.stores.legacy, original);
console.log("PASS failed renewal, payment recovery, cancellation and delayed cancellation replay");
