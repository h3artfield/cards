// From web: node scripts/test-magic-news-alerts.mjs. No environment file, database or vendor calls.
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
const { NextRequest } = require("next/server");
let saved;
let queue = Promise.resolve();
const db = {
  collection: () => ({
    doc: (name) => {
      assert.equal(name, "spikeDelivery");
      return name;
    },
  }),
  runTransaction: async (fn) => {
    const result = queue.then(async () => {
      let working = structuredClone(saved);
      const returned = await fn({
        get: async () => ({ data: () => structuredClone(working) }),
        create: (_, data) => {
          assert.equal(working, undefined);
          working = data;
        },
        update: (_, data) => {
          working = { ...working, ...data };
        },
      });
      saved = structuredClone(working);
      return returned;
    });
    queue = result.catch(() => {});
    return result;
  },
};
function mock(path, exports) {
  const id = fileURLToPath(new URL("lib/" + path + ".ts", src));
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
let reads = 0;
let signals = [];
let full = 0;
let checks = 0;
mock("magic-news/listing-check", { findSpikeListings: async () => ["Sample fixture listing " + ++checks] });
mock("firebase/admin", { getAdminFirestore: () => db });
mock("magic-news/signals-server", {
  refreshWizardsSignals: async () => {
    reads++;
    return signals;
  },
});
mock("magic-news/load", {
  fetchMagicNewsDigest: async () => {
    full++;
    return { commanders: [], releases: [], secretLairs: [], wizardsSignals: signals };
  },
  storeMagicNewsDigest: async () => {},
});
const requests = [];
let ok = true;
let failedAddress = "";
delete process.env.MAGIC_NEWS_SPIKE_SECOND_RECIPIENT;
globalThis.fetch = async (url, options) => {
  assert.equal(url, "https://api.resend.com/emails");
  requests.push({ body: JSON.parse(options.body), key: options.headers["Idempotency-Key"] });
  if (!ok || requests.at(-1).body.to === failedAddress)
    throw new Error("synthetic recipient and credential data");
  return Response.json({ id: randomUUID() });
};
process.env.CRON_SECRET = randomUUID();
process.env.RESEND_API_KEY = randomUUID();
process.env.EMAIL_FROM = "alerts@example.test";
const inbox = "owner@example.test";
process.env.MAGIC_NEWS_SPIKE_RECIPIENT = inbox;
delete process.env.MAGIC_NEWS_SPIKE_ENABLED;
const { POST } = require("@/app/api/cron/magic-news/route");
const { deliverSpikeAlerts } = require("@/lib/magic-news/spike-alerts");
const { createAdminSessionToken } = require("@/lib/auth/admin-session");
const admin = createAdminSessionToken({
  userId: "fixture",
  role: "store",
  storeId: "s",
  email: "admin@example.test",
});
async function post(cron, spikes = true) {
  const headers = cron ? { "x-cron-secret": process.env.CRON_SECRET } : { cookie: "admin_session=" + admin };
  const result = await POST(
    new NextRequest("https://example.test/api/cron/magic-news" + (spikes ? "?spikes=1" : ""), {
      method: "POST",
      headers,
    }),
  );
  const data = await result.json();
  assert.ok(!JSON.stringify(data).includes(inbox));
  return { code: result.status, ...data };
}
const now = Date.now();
const iso = (d) => new Date(now + d).toISOString();
const event = {
  id: "e",
  type: "unban",
  direction: "up",
  oracleId: "alpha",
  cardName: "Alpha",
  title: "Example announcement",
  fact: "Unbanned in fixture",
  rationale: "More decks can play this card.",
  uncertainty: "Supply can meet the demand.",
  format: "Example",
  sourceUrl: "https://magic.wizards.com/en/news/announcements/sample",
  publishedAt: iso(-5000),
  verifiedAt: iso(-1000),
};
signals = [event];
assert.equal((await post(false)).code, 401);
assert.equal((await post(true)).status, "disabled");
assert.equal(reads, 1);
process.env.MAGIC_NEWS_SPIKE_ENABLED = "1";
assert.equal((await post(false, false)).code, 200);
assert.equal(saved, undefined);
assert.equal((await post(true)).status, "baseline");
assert.equal((await post(true)).status, "quiet");
const beta = { ...event, oracleId: "beta", cardName: "Sage & Scribe" };
signals = [
  event,
  beta,
  { ...beta, sourceUrl: beta.sourceUrl + "?utm_source=feed" },
  ...[
    { direction: "down" },
    { direction: "uncertain" },
    { sourceUrl: "https://example.test/news/sample" },
    { publishedAt: iso(-864000000) },
    { verifiedAt: iso(-30000000) },
    { publishedAt: iso(86400000) },
  ].map((row) => ({ ...event, ...row, oracleId: randomUUID(), cardName: "Ignored" })),
];
const both = await Promise.all([post(true), post(true)]);
assert.equal(both.filter((r) => r.status === "accepted").length, 1);
assert.equal(requests.length, 1);
const first = requests[0].body;
assert.equal(first.subject, "POTENTIAL CARD SPIKE");
assert.equal(first.to, inbox);
assert.match(first.text, /Sample fixture listing 1/);
assert.equal(checks, 1);
assert.ok(
  first.text.includes(beta.cardName) &&
    first.text.includes(beta.rationale) &&
    first.text.includes(beta.sourceUrl),
);
assert.ok(
  first.text.includes(beta.verifiedAt) &&
    first.text.includes("unverified") &&
    first.text.includes("www.tcgplayer.com") &&
    first.text.includes("www.ebay.com"),
);
assert.ok(!first.text.includes("Ignored") && !first.text.includes("Alpha"));
assert.equal((await post(true, false)).alerts.status, "quiet");
assert.equal(full, 2);
assert.equal(requests.length, 1);
signals = [{ ...event, oracleId: "gamma" }];
ok = false;
const failed = await post(true);
assert.equal(failed.code, 503);
assert.ok(!JSON.stringify(failed).includes("synthetic"));
assert.equal((await deliverSpikeAlerts(signals, now + 5000)).status, "busy");
ok = true;
assert.equal((await deliverSpikeAlerts([], now + 180000)).status, "accepted");
assert.deepEqual(requests[1], requests[2]);
assert.equal(checks, 2);
assert.equal((await deliverSpikeAlerts(signals, now + 360000)).status, "quiet");
assert.ok(!JSON.stringify(saved).includes(inbox));
assert.ok(!JSON.stringify(saved).includes(process.env.RESEND_API_KEY));
process.env.MAGIC_NEWS_SPIKE_RECIPIENT = inbox + ", another@example.test";
assert.equal((await post(true)).code, 503);
assert.equal(requests.length, 3);
process.env.MAGIC_NEWS_SPIKE_RECIPIENT = inbox;
signals = Array.from({ length: 6 }, (_, i) => ({
  ...event,
  oracleId: "batch-" + i,
  cardName: "Batch card " + i,
}));
assert.equal((await post(true)).count, 6);
assert.equal(requests.length, 4);
assert.equal(checks, 6); // Four additional lookups, with search links for all six.
assert.equal(requests.at(-1).body.text.match(/www.tcgplayer.com/g)?.length, 6);
assert.equal((await post(true)).status, "quiet");
signals = [{ ...event, oracleId: "expired" }];
ok = false;
assert.equal((await post(true)).code, 503);
assert.equal((await deliverSpikeAlerts(signals, now + 24 * 3600000)).status, "expired");
assert.equal(requests.length, 5);
ok = true;
const second = "second@example.test";
process.env.MAGIC_NEWS_SPIKE_SECOND_RECIPIENT = second;
signals = [{ ...event, oracleId: "both" }];
failedAddress = second;
assert.equal((await post(true)).code, 503);
const [a, b] = requests.slice(-2);
assert.equal(a.body.to, inbox);
assert.equal(b.body.to, second);
assert.equal(a.body.text, b.body.text);
assert.notEqual(a.key, b.key);
assert.ok(!JSON.stringify(a).includes(second) && !JSON.stringify(b).includes(inbox));
failedAddress = "";
assert.equal((await deliverSpikeAlerts(signals, now + 180000)).status, "accepted");
assert.equal(requests.length, 8);
assert.deepEqual(requests.at(-1), b);
assert.equal((await post(true)).status, "quiet");
process.env.MAGIC_NEWS_SPIKE_SECOND_RECIPIENT = "another@example.test,unexpected@example.test";
assert.equal((await post(true)).code, 503);
assert.equal(requests.length, 8);
console.log(
  "PASS Wizards email fixtures: cron-only, baseline, official fresh upward signals, overlap and stable retry. No mail sent.",
);
