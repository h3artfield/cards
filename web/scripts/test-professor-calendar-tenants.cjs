// Run with node scripts/test-professor-calendar-tenants.cjs from web.
// Each import is either explicitly supplied here or a selected pure source module.
// Real Firebase, network, model and mail clients cannot load in this fixture.
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { runInNewContext } = require("node:vm");
const modules = new Map();
function read(name) {
  if (modules.has(name)) return modules.get(name);
  if (name !== "@/lib/professor-deck-editor/topdeck-export" && !name.startsWith("@/lib/store-calendar/") && !name.startsWith("@/app/api/"))
    throw Error("Unexpected module " + name);
  const file = path.resolve("src", name.slice(2) + ".ts");
  const source = ts.transpile(fs.readFileSync(file, "utf8"), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  });
  const exports = {};
  modules.set(name, exports);
  runInNewContext(
    source,
    {
      exports,
      Response,
      crypto: { randomUUID },
      require(key) {
        return read(key.startsWith(".") ? path.posix.join(path.posix.dirname(name), key) : key);
      },
    },
    { filename: file },
  );
  return exports;
}

async function run() {
  const stores = new Map();
  const events = new Map();
  const db = {
    getStoreBySlug: async (slug) => stores.get(slug),
    getSettings: async (id) => stores.get(id),
    getStoreEvent: async (id) => events.get(id),
    saveStoreEvent: async (event) => {
      events.set(event.id, event);
      return event;
    },
    listStoreEvents: async (id, opts) =>
      [...events.values()].filter(
        (e) =>
          e.storeId === id &&
          (!opts.publishedOnly || e.published) &&
          e.startAt < opts.to &&
          e.endAt > opts.from,
      ),
    countEventSignups: async () => 0,
    logAdminAction: async () => {},
  };
  modules.set("@/lib/storage/data-store", { dataStore: db });
  modules.set("@/lib/api-utils", {
    jsonOk: (data, status = 200) => ({ data, status }),
    jsonError: (error, status) => ({ error, status }),
    handleRouteError: (e) => {
      throw e;
    },
  });
  modules.set("@/lib/admin-auth", {
    requireAdminSession: () => ({}),
    requireStoreScope: (_, req) => ({ storeId: req.shop }),
  });
  modules.set("@/lib/store-calendar/save-flyer", {});
  const { normalizeCalendarSettings } = read("@/lib/store-calendar/normalize");
  const { calendarInviteFor } = read("@/lib/store-calendar/types");
  const { eventOverlapsDay, calendarLocalInput, localWallTimeToIso, monthRangeIso } = read(
    "@/lib/store-calendar/date-utils",
  );
  const local = "America/Los_Angeles";
  for (const id of ["demo-a", "demo-b"]) {
    stores.set(id, {
      id,
      storeName: id,
      storeSlug: id,
      calendarSettings: normalizeCalendarSettings({ timezone: local }),
    });
    assert.equal(stores.get(id).calendarSettings.published, false);
    assert.equal(calendarInviteFor(id, stores.get(id).calendarSettings), "");
  }
  assert.equal(normalizeCalendarSettings({ timezone: "Broken/Zone" }).timezone, "America/Chicago");
  assert.equal(monthRangeIso("2026-03", local).from, "2026-03-01T08:00:00.000Z");
  assert.equal(monthRangeIso("2026-03", local).to, "2026-04-01T07:00:00.000Z");
  const seed = read("@/lib/store-calendar/seed-calendar");
  assert.equal((await seed.seedTglMonthSchedule("demo-b", 2026, 3)).skipped, true);
  const admin = read("@/app/api/admin/store-events/route");
  const publicApi = read("@/app/api/store/[slug]/events/route");
  const listing = async (slug) =>
    publicApi.GET({ nextUrl: new URL("https://example.invalid/?month=2026-03") }, { params: { slug } });
  const create = async (shop, data) => admin.POST({ shop, json: async () => data });
  const event = {
    title: "Demo draft",
    id: "unused",
    startAt: localWallTimeToIso("2026-03-31T20:00", local),
    endAt: localWallTimeToIso("2026-04-01T00:00", local),
    published: true,
  };
  const a = (await create("demo-a", event)).data.event;
  const b = (await create("demo-b", { ...event, id: a.id, title: "Demo B" })).data.event;
  assert.notEqual(a.id, b.id);
  assert(eventOverlapsDay(b, new Date(2026, 2, 31), local));
  assert(!eventOverlapsDay(b, new Date(2026, 3, 1), local));
  assert.equal((await listing("demo-b")).data.published, false);
  stores.get("demo-b").calendarSettings.published = true;
  const series = (
    await create("demo-b", {
      ...event,
      startAt: "2026-03-02T02:00:00Z",
      endAt: "2026-03-02T03:00:00Z",
      repeatWeekly: true,
      repeatWeekday: 0,
      repeatUntil: "2026-03-16T06:59:00Z",
      repeatStartTime: "18:00",
      repeatEndTime: "19:00",
    })
  ).data.events;
  assert.equal(series.length, 3);
  assert.equal(new Set(series.map((e) => e.id)).size, 3);
  assert(series.every((e) => calendarLocalInput(new Date(e.startAt), local).endsWith("T18:00")));
  await create("demo-b", { ...event, published: false });
  const results = (await listing("demo-b")).data.events;
  assert.equal(results.length, 4);
  assert(results.every((e) => e.storeId === "demo-b" && e.published));
  assert.equal((await listing("demo-a")).data.events.length, 0);

  const customer = { customerId: "owner", email: "demo@example.invalid" };
  modules.set("@/lib/auth/customer-auth", {
    getCustomerSession: (req) => req.customer,
    loadCustomer: async (id) => ({ id, storeId: "demo-b" }),
  });
  modules.set("@/lib/auth/customer-store-binding", {
    customerCanActAtStore: (who, id) => who.storeId === id,
    boundStoreName: async () => "",
    storeMismatchResponse: () => ({ status: 403 }),
  });
  const signups = [];
  db.getEventSignupByEmail = async (eventId, email) =>
    signups.find((row) => row.eventId === eventId && row.email === email);
  db.claimEventSeat = async (row) => {
    if(await db.getEventSignupByEmail(row.eventId,row.email))return {ok:false,status:409,error:"duplicate"};
    const count=await db.countEventSignups(row.eventId);
    if(b.capacity && count>=b.capacity)return {ok:false,status:409,error:"full"};
    signups.push(row);
    return {ok:true,signup:row,spotsRemaining:b.capacity?b.capacity-count-1:null};
  };
  db.countEventSignups = async (id) => signups.filter((row) => row.eventId === id).length;
  modules.set("@/lib/store-calendar/event-email", { sendEventSignupConfirmationEmail: async () => {} });
  modules.set("@/lib/store-calendar/signup-deck-v1", {});
  modules.set("@/lib/store-calendar/event-required-bracket-v1", {});
  const signup = read("@/app/api/store/[slug]/events/[eventId]/signup/route");
  assert.equal((await signup.POST({ customer }, { params: { slug: "demo-b", eventId: a.id } })).status, 404);
  assert.equal(
    (await signup.GET({ customer }, { params: { slug: "demo-b", eventId: a.id } })).data.signup,
    null,
  );
  const book = (email) =>
    signup.POST(
      { json: async () => ({ firstName: "Demo", email }) },
      { params: { slug: "demo-b", eventId: b.id } },
    );
  b.capacity = 2;
  assert.equal((await book("demo@example.invalid")).status, 201);
  assert.equal((await book("demo@example.invalid")).status, 409);
  assert.equal((await book("another@example.invalid")).status, 201);
  assert.equal((await book("third@example.invalid")).status, 409);
  assert.equal(signups.length, 2);
  assert(signups.every((row) => row.storeId === "demo-b" && row.eventId === b.id));
  assert.equal(
    (await signup.GET({ customer }, { params: { slug: "demo-b", eventId: b.id } })).data.signup.email,
    customer.email,
  );
  console.log("calendar: signup, lookup, duplicate and capacity gates passed");
  console.log(
    "calendar: private default, distinct IDs, scoped list and signup, DST, month-end and midnight passed",
  );

  modules.set("@/lib/deck-builder/deck-builder-service", { resolveStoreBySlug: db.getStoreBySlug });
  // Build status and resume must never run a new theme search.
  const unexpectedBuild = () => { throw Error("Unexpected theme work for a saved job"); };
  modules.set("@/lib/professor-deck-editor/repair-identities-server", { excludedCard: unexpectedBuild });
  modules.set("@/lib/professor-deck-editor/theme-catalog-server", { themeCatalog: unexpectedBuild });
  modules.set("@/lib/deck-synthesis/commander-paper-eligibility", { auditProfessorBrewCommanderEligibility: unexpectedBuild });
  modules.set("@/lib/professor-deck-editor/retheme", { checkCommanderRequest: unexpectedBuild, readTheme: unexpectedBuild });
  const prefix = "@/lib/deck-synthesis/professor-";
  for (const suffix of [
    "user-semantic-preferences-v1-1-1",
    "commander-catalog-v4-17-v1",
    "brew-catalog-runtime-v1",
    "brew-bracket-v4-v1",
    "sol-directed-commander-build-service-v1-1-1",
    "sol-directed-build-types-v1-1-1",
  ])
    modules.set(prefix + suffix, {});
  modules.set(prefix + "sol-directed-gui-flag-v1-1-1", { isProfessorSolDirectedGuiEnabled: () => true });
  const job = { storeId: "demo-b", storeSlug: "demo-b", userId: "owner", status: "COMPLETE" };
  modules.set(prefix + "sol-directed-build-job-store-v1-1-1", {
    getSolDirectedBuildJobV111: async () => ({ job }),
  });
  modules.set(prefix + "sol-directed-build-worker-v1-1-1", {
    isStaleInProgressJobV111: () => false,
    isInProgressBuildStatusV111: () => false,
    publicSolDirectedJobViewV111: (v) => v,
  });
  const build = read("@/app/api/store/[slug]/professor/sol-directed-build/route");
  for (const fn of [build.GET, build.POST]) {
    const ask = (slug, user) =>
      fn(
        {
          customer: user,
          nextUrl: new URL("https://example.invalid/?buildId=demo"),
          json: async () => ({ resume: { buildId: "demo" } }),
        },
        { params: { slug } },
      );
    assert.equal((await ask("demo-b", null)).status, 401);
    assert.equal((await ask("demo-a", customer)).status, 403);
    assert.equal((await ask("demo-b", { customerId: "other" })).status, 404);
    job.storeId = "demo-a";
    assert.equal((await ask("demo-b", customer)).status, 404);
    job.storeId = "demo-b";
    assert.equal((await ask("demo-b", customer)).status, 200);
  }
  console.log("Professor: 10 scoped job status/resume checks passed");
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
