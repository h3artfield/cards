// Run from web: node scripts/test-professor-memory.mjs
// Real Next handlers, auth, signature parsing, conversation validation and disk store.
// Replace account lookups and Firestore only. No credentials, network or production files.
import { mkdtemp, readdir, readFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Worker, isMainThread, workerData } from "node:worker_threads";
import { join } from "node:path";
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
  throw Error("Unexpected network request");
};
process.env.CUSTOMER_SESSION_SECRET = randomUUID();
const accounts = new Map(
  ["alice", "bob", "other", "legacy"].map((id) => [
    id,
    {
      id,
      storeId: id === "legacy" ? undefined : id === "other" ? "two" : "one",
      email: id + "@example.test",
      authProviders: ["email"],
    },
  ]),
);
const shop = (id) => (["one", "two"].includes(id) ? { id, storeSlug: id, storeName: "Fixture " + id } : null);
let backend = "memory";
const docs = new Map();
let serial = Promise.resolve();
const db = {
  collection: (name) => ({ doc: (id) => name + "/" + id }),
  runTransaction: (fn) => {
    const transaction = serial.then(async () => {
      const writes = [];
      const result = await fn({
        get: async (key) => ({ data: () => structuredClone(docs.get(key)) }),
        set: (key, value) => writes.push(() => docs.set(key, structuredClone(value))),
        delete: (key) => writes.push(() => docs.delete(key)),
      });
      for (const apply of writes) apply();
      return result;
    });
    serial = transaction.catch(() => {});
    return transaction;
  },
};
inject("firebase/admin", {
  FirestoreUnavailableError: class extends Error {},
  requireFirestore: () => {
    if (backend === "offline") throw Error("Private database configuration failure");
    assert.equal(backend, "firestore");
    return db;
  },
});
inject("storage/data-store", {
  getStorageMode: () => backend,
  dataStore: {
    getCustomer: async (id) => accounts.get(id),
    getSettings: async (id) => shop(id),
    getStore: async (id) => shop(id),
  },
});
inject("professor-deck-editor/store-v1", {
  getEditableDeckV1:async id=>["deck-a","deck-b"].includes(id)?
    {deckId:id,commander:{name:"Same commander"},customerId:"alice",storeId:"one",storeSlug:"one"}:null
});
inject("auth/admin-session", {});
inject("deck-builder/deck-builder-service", { resolveStoreBySlug: async (slug) => shop(slug) });
const { NextRequest } = require("next/server");
const { createCustomerSessionToken } = require("@/lib/auth/customer-session");
const route = "@/app/api/store/[slug]/professor/memory/route";
const store = "@/lib/professor-deck-editor/conversation-store";
const { conversationScope } = require(store);
const now = Date.now;
let offset = 0;
Date.now = () => now() + offset;
const day = 86400000;
const origin = "https://memory.example.test";
const memory = {
  messages: [
    { role: "user", content: "show dogs" },
    { role: "assistant", content: "look at this" },
  ],
  results: {
    source: "shop",
    tag: "dog",
    shown: 1,
    rows: [{ name: "Yoshimaru, Ever Faithful", id: "abc" }],
    remembered: [1],
  },
  notes: ["I prefer tokens."],
};
const token = (id) =>
  createCustomerSessionToken({ role: "customer", customerId: id, email: id + "@example.test" });
const cursor = (s) => ({ scope: s.scope, revision: s.revision });
const save = (s, m = memory) => ({ ...cursor(s), memory: m });
async function request(method, body, expected = 200, options = {}) {
  const { id = "alice", slug = "one", authorization, raw, head = {}, url = origin } = options;
  const headers = new Headers({ "content-type": "application/json", ...head });
  const userToken = options.token ?? (id ? token(id) : null);
  if (userToken) headers.set("cookie", "customer_session=" + userToken);
  if (authorization) headers.set("authorization", "Bearer " + authorization);
  if (method !== "GET" && !options.omitOrigin && !headers.has("origin")) headers.set("origin", origin);
  const req = new NextRequest(url + "/api/store/" + slug + "/professor/memory"+(options.deck?"?deck="+encodeURIComponent(options.deck):""), {
    headers,
    method,
    body: raw ?? JSON.stringify(body),
  });
  const response = await require(route)[method](req, { params: Promise.resolve({ slug }) });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const data = await response.json();
  assert(
    [expected].flat().includes(response.status),
    backend +
      " " +
      method +
      " expected " +
      expected +
      " got " +
      response.status +
      " " +
      JSON.stringify(data).slice(0, 170),
  );
  if (response.ok) assert.deepEqual(Object.keys(data).sort(), ["memory", "revision", "scope"]);
  else {
    assert.equal(data.memory, undefined);
    assert.equal(data.scope, undefined);
    assert(!JSON.stringify(data).includes("Private database"));
  }
  return Array.isArray(expected) ? response.status : data;
}
async function verify() {
  offset = 0;
  const get = (options = {}) => request("GET", undefined, 200, options);
  const one = await get();
  assert.deepEqual(one, { scope: conversationScope("one", "alice"), revision: 0, memory: null });
  assert(!one.scope.includes("alice"));
  const deckA={deck:"deck-a"},deckB={deck:"deck-b"};
  const listOne=await get(deckA),listTwo=await get(deckB);
  assert.notEqual(listOne.scope,listTwo.scope);
  assert.notEqual(listOne.scope,one.scope);
  const savedDeck=await request("PUT",save(listOne),200,deckA);
  assert.deepEqual(await get(deckB),listTwo);
  assert.deepEqual(await get(),one);
  await request("PUT",save(listOne),409,deckB);
  await request("GET",undefined,404,{id:"bob",deck:"deck-a"});
  await request("GET",undefined,404,{deck:"missing"});
  await request("GET",undefined,400,{deck:"../bad"});
  const local = "http://127.0.0.1:18309";
  assert.deepEqual(
    await get({
      url: local,
      head: { origin: local, host: "127.0.0.1:18309", "sec-fetch-site": "same-origin" },
    }),
    one,
  );
  const bob = await get({ id: "bob" });
  assert.notEqual(bob.scope, one.scope);
  for (const method of ["GET", "PUT", "DELETE"]) {
    const payload = method === "GET" ? undefined : method === "PUT" ? save(one) : cursor(one);
    await request(method, payload, 401, { id: null });
    await request(method, payload, 401, { token: "invalid" });
    await request(method, payload, 401, { id: "deleted" });
    await request(method, payload, 403, { id: "other" });
    await request(method, payload, 404, { slug: "unknown" });
    await request(method, payload, 403, {
      head: { origin: "https://other.example.test", "x-forwarded-host": "other.example.test" },
    });
    await request(method, payload, 403, { head: { origin: "null" } });
    await request(method, payload, 403, { head: { "sec-fetch-site": "cross-site" } });
    if (method !== "GET") {
      await request(method, payload, 403, { omitOrigin: true });
      await request(method, payload, 415, { head: { "content-type": "text/plain" } });
      await request(method, payload, 409, { id: "bob" });
      await request(method, { ...payload, customerId: "bob", storeId: "two" }, 400);
      await request(method, payload, 400, { raw: "{bad" });
    }
  }
  await request("DELETE", save(one), 400);
  for (const bad of [
    null,
    {},
    [],
    { ...save(one), revision: 1.2 },
    { ...save(one), revision: -1 },
    { ...save(one), scope: 1 },
    cursor(one),
    save(one, null),
    save(one, { messages: [{ role: "system", content: "bad" }] }),
    save(one, { ...memory, notes: ["x".repeat(500)] }),
    save(one, { ...memory, results: { ...memory.results, shown: 2 } }),
  ]) {
    await request("PUT", bad, 400);
  }
  await request("PUT", save(one), 413, { head: { "content-length": "250000" } });
  await request("PUT", save(one), 413, { raw: JSON.stringify({ extra: "x".repeat(150000) }) });
  assert.deepEqual(await get(), one);
  const firstToken = token("alice");
  const first = await request(
    "PUT",
    save(one, { ...memory, credit: 123, tools: [{ type: "cart" }], accountId: "other" }),
    200,
    { token: firstToken },
  );
  assert.deepEqual(first.memory, memory);
  assert.equal(first.revision, 1);
  assert.deepEqual(await get({ id: "bob" }), bob);
  await request("DELETE", cursor(one), 409);
  if (backend === "memory") {
    // Start a fresh JS VM and a separate auth session. No module cache,
    // in-process owner map or signing key is shared with the first request.
    await new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { directory } });
      worker.once("error", reject);
      worker.once("exit", (code) => (code ? reject(Error("Restart fixture failed")) : resolve()));
    });
  }
  // Recreate the route and repository to discard any process-local state.
  for (const path of [route, store]) delete require.cache[fileURLToPath(new URL(path.slice(2) + ".ts", src))];
  offset = day;
  const secondToken = token("alice");
  assert.notEqual(firstToken, secondToken);
  assert.deepEqual(await get({ token: secondToken }), first);
  assert.deepEqual(await get({...deckA,token:secondToken}),savedDeck);
  await request("DELETE",cursor(savedDeck),200,deckA);
  assert.equal((await get(deckA)).memory,null);
  await request("PUT",save(savedDeck),409,deckA);
  assert.deepEqual(await get(),first);
  assert.deepEqual(await get({ id: null, authorization: secondToken }), first);
  const a = await get({ id: "legacy", slug: "one" });
  const b = await get({ id: "legacy", slug: "two" });
  assert.notEqual(a.scope, b.scope);
  await request("PUT", save(a), 200, {
    id: "legacy",
    slug: "one",
    head: { "x-forwarded-proto": "https" },
    url: "http://memory.example.test",
  });
  await request("PUT", save(a), 409, { id: "legacy", slug: "two" });
  assert.deepEqual(await get({ id: "legacy", slug: "two" }), b);
  offset = 0;
  const pair = await Promise.all(
    [memory, { ...memory, notes: ["I prefer birds"] }].map((m) => request("PUT", save(first, m), [200, 409])),
  );
  assert.deepEqual(pair.sort(), [200, 409]);
  const winner = await get();
  assert.equal(winner.revision, 2);
  const cleared = await request("DELETE", cursor(winner));
  assert.deepEqual(cleared, { ...one, revision: 3 });
  await request("PUT", save(winner), 409);
  assert.deepEqual(await get(), cleared);
  const clearedAgain = await request("DELETE", cursor(cleared));
  assert.equal(clearedAgain.revision, 4);
  const deletedBeforeWrite = await request("DELETE", cursor(bob), 200, { id: "bob" });
  await request("PUT", save(bob), 409, { id: "bob" });
  assert.equal(deletedBeforeWrite.revision, 1);
  const restored = await request("PUT", save(clearedAgain));
  offset = 29 * day;
  assert.deepEqual(await get(), restored);
  const renewed = await request("PUT", save(restored), 200, {
    id: null,
    authorization: token("alice"),
    omitOrigin: true,
  });
  offset = 31 * day;
  await request("GET", undefined, 401, { token: firstToken });
  assert.deepEqual(await get(), renewed);
  offset = 58 * day;
  assert.deepEqual(await get(), renewed);
  offset = 60 * day;
  await request("PUT", save(renewed), 409);
  const expired = await get();
  assert.deepEqual(expired, { ...one, revision: renewed.revision + 1 });
  assert.deepEqual(await get(), expired);
  assert.equal((await get({ id: "legacy" })).memory, null);
  await request("PUT", save(renewed), 409);
  if (backend === "firestore") {
    assert(![...docs.keys()].some((key) => key.startsWith("professorConversationContents/")));
    assert(!JSON.stringify([...docs]).includes("show dogs"));
  } else {
    const files = await readdir(directory);
    assert(files.length > 0);
    for (const file of files) {
      assert.match(file, /^[a-f0-9]{64}\.json$/);
      assert.equal(JSON.parse(await readFile(join(directory, file), "utf8")).memory, null);
    }
  }
  console.log(
    "PASS",
    backend,
    "authenticated memory, isolation, origin, stale account, concurrent revisions, server reload, forget, expiry and renewal.",
  );
}
const directory = isMainThread ? await mkdtemp(join(tmpdir(), "professor-memory-")) : workerData.directory;
process.env.PROFESSOR_MEMORY_DIR = directory;
if (!isMainThread) {
  const afterReload = await request("GET", undefined);
  assert.equal(afterReload.revision, 1);
  assert.deepEqual(afterReload.memory, memory);
  assert.equal(networkAttempts, 0);
} else
  try {
    await verify();
    backend = "firestore";
    await verify();
    backend = "offline";
    await request("GET", undefined, 503);
    assert.equal(networkAttempts, 0);
    console.log("PASS unavailable database fails closed, zero network attempts.");
  } finally {
    Date.now = now;
    for (const name of await readdir(directory)) await unlink(join(directory, name));
    await rmdir(directory);
  }
