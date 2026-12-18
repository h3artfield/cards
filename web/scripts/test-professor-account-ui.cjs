// Local browser integration test. No requests leave Playwright. Uses the
// actual account, cart, printing, and pickup components with fake identity.
// Run in web: node scripts/test-professor-account-ui.cjs [--snapshots]
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { chromium } = require("playwright"),
  ts = require("typescript");
process.chdir(path.join(__dirname, ".."));
const modules = new Map(),
  css = [];
const injected = {
  "@/context/CustomerContext":
    'exports.useCustomer=()=>({loading:false,customer:window.testActor==="guest"?null:{id:window.testActor??"fixture",firstName:"Demo",email:"test@example.invalid",phone:"2025550173"}})',
  "next/navigation": "exports.useRouter=()=>({push(){}})",
};
function dependency(spec, dir = process.cwd()) {
  const file = Object.hasOwn(injected, spec)
    ? spec
    : spec.startsWith("react") || spec === "scheduler"
      ? require.resolve(spec)
      : ["", ".ts", ".tsx", "/index.ts"]
          .map(
            (ext) =>
              path.resolve(
                dir,
                spec.startsWith("@/") ? path.join(process.cwd(), "src", spec.slice(2)) : spec,
              ) + ext,
          )
          .find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
  if (!file) throw Error("Missing dependency " + spec);
  if (modules.has(file)) return modules.get(file).id;
  const entry = { id: modules.size };
  modules.set(file, entry);
  let source = injected[spec] ?? fs.readFileSync(file, "utf8");
  if (file.endsWith(".css")) {
    css.push(source);
    source = "";
  }
  if (/\.tsx?$/.test(file))
    source = ts.transpileModule(source, {
      fileName: file,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
  entry.source = source.replace(
    /require\(["']([^"']+)["']\)/g,
    (_, name) => "load(" + dependency(name, path.dirname(file)) + ")",
  );
  return entry.id;
}
const app = dependency("@/components/collection/AccountProfessor");
const react = dependency("react"),
  dom = dependency("react-dom/client");
const bundle =
  '(()=>{const process={env:{NODE_ENV:"production"}},factories=[' +
  [...modules.values()].map((e) => "function(module,exports){" + e.source + "\n}").join(",") +
  "],cache={};function load(id){if(!cache[id]){cache[id]={exports:{}};factories[id](cache[id],cache[id].exports)}return cache[id].exports} const root=load(" +
  dom +
  ").createRoot(document.body);window.unmount=()=>root.render(null);window.mount=(props)=>root.render(load(" +
  react +
  ").createElement(load(" +
  app +
  ").AccountProfessor,{...props,onFilter:ids=>{window.searchCalls++;window.filtered=ids},onCards:cards=>window.added=cards,onSearch:patch=>{window.searchCalls++;window.searched=patch}}))})();";
const snapshot = process.argv.includes("--snapshots");
const stub = (name, i, price, qty) => ({
  name,
  inventoryItemId: "row-" + i,
  quantity: qty,
  onlineQty: qty,
  listPrice: price,
  cartEligible: true,
  setName: "Fixture",
  finish: "nonfoil",
  condition: "NM",
});
const stock = snapshot
  ? Object.values(JSON.parse(fs.readFileSync(".cache/coach-eval/checked-shop.json", "utf8")).inventory)
      .flatMap((i) => i.shelfCopies)
      .filter((i) => i.cartEligible)
  : [stub("Sol Ring", 1, 1.5, 3), stub("Arcane Signet", 2, 1, 2)];
const a = stock.find((i) => i.quantity >= 2 && i.onlineQty >= 2),
  b = stock.find((i) => i.name !== a.name && i.onlineQty >= 1);
assert(a && b);
const items = [a, b];
const verified = snapshot
  ? JSON.parse(fs.readFileSync(".cache/coach-eval/checked-shop.json", "utf8")).inventory
  : {};
const requests = (type, card, q = 1) => ({ type, cards: [card.name], scope: "named", quantity: q });
const qtyPlan = [requests("hold", a, 2), requests("hold", b)];
const first = {
    displayName: a.name,
    id: "A",
    createdAt: "2025-11-01",
    quantity: 1,
    category: "magic",
    typeLine: "Creature",
    status: "owned",
    colorIdentity: ["W", "U", "B"],
  },
  second = { ...first, displayName: b.name, id: "B", colorIdentity: ["W"] };
// Local-only memory service. Isolate by both authenticated account and shop.
// The revision check catches old sessions attempting to overwrite newer turns.
async function memoryEndpoint(page, initial) {
  const snapshots = initial?.snapshots ?? new Map(),
    calls = initial?.calls ?? [];
  const state = initial ?? { actor: "fixture", beforeGet: null, calls, snapshots };
  const local = (slug, actor) => get(slug, actor ?? state.actor);
  function get(slug, actor) {
    const key = actor + "/" + slug;
    if (!snapshots.has(key))
      snapshots.set(key, {
        scope: require("node:crypto").createHash("sha256").update(key).digest("base64url"),
        revision: 0,
        memory: null,
      });
    return snapshots.get(key);
  }
  state.local = local;
  await page.route("https://fixture.invalid/api/store/*/professor/memory*", async (route) => {
    const r = route.request(),
      method = r.method(),
      slug = new URL(r.url()).pathname.split("/")[3];
    const row = local(slug);
    const payload = r.postDataJSON();
    calls.push({ actor: state.actor, method, slug, payload });
    const reply = (json, status = 200) => route.fulfill({ status, json });
    if (state.actor === "guest") return reply({ error: "Sign in" }, 401);
    if (method === "GET") {
      if (state.beforeGet) await state.beforeGet();
      return reply(row);
    }
    if (payload?.scope !== row.scope) return reply({ error: "Account changed." }, 409);
    if (payload?.revision !== row.revision) return reply({ error: "Revision conflict." }, 409);
    if (method === "PUT")
      row.memory = payload.memory ?? { messages: payload.messages, results: payload.results };
    else if (method === "DELETE") row.memory = null;
    else return reply({ error: "unsupported" }, 405);
    row.revision++;
    return reply(row);
  });
  return state;
}

async function main() {
  const chrome = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  const browser = await chromium.launch({
    headless: true,
    ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}),
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 840 }, serviceWorkers: "block" });
    page.setDefaultTimeout(4500);
    let replay,
      replayCards = [],
      tools = [],
      patch,
      repriced = false,
      imports = 0,
      holds = 0,
      checked = 0,
      conflict = true;
    let step = 0;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        p = url.pathname;
      if (url.hostname !== "fixture.invalid") {
        errors.push("unexpected origin");
        return route.abort();
      }
      if (p === "/")
        return route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" });
      if (request.resourceType() === "image") return route.abort();
      const payload = request.postDataJSON?.();
      const respond = (data, status = 200) => route.fulfill({ json: data, status });
      if (p.endsWith("/coach")) {
        if (JSON.stringify(payload.messages).includes("123.45")) errors.push("balance leaked to model");
        return respond(replay ?? { mode: "model", reply: "Review", tools, patch });
      }
      if (p.endsWith("/trade-credit")) return respond({ balance: { balance: 123.45 } });
      if (p.endsWith("/collection")) return respond({ cards: replay ? replayCards : [first] });
      if (p.endsWith("/collection/import")) {
        imports++;
        if (replay) {
          const t = replay.tools.find((t) => t.type === "binder");
          if (payload.text !== t.cards.map((n) => (t.quantity ?? 1) + " " + n).join("\n"))
            errors.push("incorrect binder import");
          return respond({
            cards: t.cards.map((n) => ({ ...first, displayName: n, quantity: t.quantity ?? 1 })),
          });
        }
        if (payload.text !== "2 " + a.name + "\n1 " + b.name) errors.push("wrong import");
        return respond({ cards: [{ ...first, quantity: 2 }, second] });
      }
      if (p.endsWith("/inventory/card"))
        return respond({ card: { displayName: a.name, oracleText: "Flying" } });
      if (p.endsWith("/inventory-match"))
        return respond({
          inventoryByName: replay
            ? Object.fromEntries(payload.cardNames.map((n) => [n, verified[n]]))
            : Object.fromEntries(
                items.map((i) => [i.name, { ...i, listPrice: i.listPrice + (repriced ? 1 : 0) }]),
              ),
        });
      if (replay && (p.endsWith("/cart/checkout") || p.endsWith("/cart/reserve"))) {
        const order = p.endsWith("/cart/checkout"),
          action = order ? "cart" : "hold";
        const t = replay.tools.find((t) => t.type === action);
        const lines = order ? JSON.parse(payload.items) : payload.items;
        if (
          lines.length !== t.cards.length ||
          t.cards.some((n) => {
            const shelf = verified[n].shelfCopies
              .filter((i) => i.cartEligible)
              .sort((l, r) => l.listPrice - r.listPrice);
            return !lines.some(
              (l) =>
                l.quantity === (t.quantity ?? 1) &&
                l.expectedPriceCents === Math.round(shelf[0].listPrice * 100) &&
                shelf.some((i) => i.inventoryItemId === l.inventoryItemId),
            );
          })
        )
          errors.push("wrong printing, quantity or total sent to register");
        if (order) {
          checked++;
          if (!payload.attempt) errors.push("missing checkout id");
          return route.fulfill({ status: 204 });
        }
        holds++;
        return respond({
          reservation: {
            draftOrderName: "LOCAL-ONLY",
            lines,
            reserveUntil: "2031-10-01",
            subtotal: lines.reduce((n, l) => n + (l.quantity * l.expectedPriceCents) / 100, 0),
          },
        });
      }
      if (p.endsWith("/cart/reserve")) {
        holds++;
        if (
          payload.items?.length !== 2 ||
          items.some(
            (i, n) =>
              !payload.items.some(
                (l) =>
                  l.inventoryItemId === i.inventoryItemId &&
                  l.quantity === 2 - n &&
                  l.expectedPriceCents === Math.round(i.listPrice * 100),
              ),
          )
        )
          errors.push("invalid reservation");
        if (conflict) return respond({ error: "The last copy is already held." }, 409);
        return respond({
          reservation: {
            draftOrderName: "SIMULATED",
            lines: payload.items,
            reserveUntil: "2031-10-01",
            subtotal: 2 * a.listPrice + b.listPrice,
          },
        });
      }
      if (p.endsWith("/fixture") || (p.includes("/fixture-") && p.split("/").length === 4))
        return respond({ store: { counterPickup: false } });
      if (p.endsWith("/cart/checkout")) {
        checked++;
        return respond({ mock: true });
      }
      errors.push("unexpected request");
      return route.abort();
    });
    await memoryEndpoint(page);
    await page.goto("https://fixture.invalid/");
    await page.addScriptTag({ content: bundle });
    await page.addStyleTag({ content: css.join("\n") });
    const mount = (binder) =>
      page.evaluate((p) => window.mount(p), {
        slug: "fixture",
        key: binder ? "binder" : "store",
        ...(binder ? { cards: [first, second], selected: undefined } : {}),
      });
    await mount(true);
    const input = page.locator("input").first(),
      status = page.getByRole("status").first();
    const ask = async (list, q = "Test account action") => {
      step++;
      tools = list;
      await input.fill(q);
      await input.press("Enter");
      await page
        .waitForFunction(() => document.querySelector("input")?.value === "")
        .catch(async (e) => {
          throw Error(
            e.message +
              " at step " +
              step +
              " " +
              (await status.innerText()).slice(-160) +
              " errors " +
              errors.join(),
          );
        });
    };
    const addBasket = page.getByRole("button", { name: /Add \d+ to cart/ });
    patch = {
      q: "",
      cardType: "all",
      selectedColors: [],
      cardTypes: [],
      rarityAny: [],
      colorCount: "three",
      colorMode: "exact",
      finish: "all",
      commanderColors: [],
    };
    await ask([{ type: "search", cards: [], name: "shards" }]);
    assert.deepEqual(await page.evaluate(() => window.filtered), ["A"]);
    await ask([{ type: "credit", cards: [] }, requests("inspect", a)]);
    const answer = await status.innerText();
    assert.match(answer, /123\.45/);
    assert.match(answer, /1 owned/);
    await ask([requests("binder", a, 2), requests("binder", b)]);
    assert.equal(imports, 0);
    await page.getByRole("button", { name: /Add to binder/ }).click();
    await page.getByText(/3 verified copies/).waitFor();
    assert.equal(imports, 1);
    await mount(false);
    await ask([{ ...requests("cart", a), maxSubtotal: 0 }]);
    assert.match(await status.innerText(), /subtotal limit/);
    assert.equal(await addBasket.count(), 0);
    await ask([{ type: "credit", cards: [] }, ...qtyPlan]);
    assert.equal(holds, 0);
    const firstPrint = page.getByRole("button", { name: /Inspect / }).first();
    await firstPrint.hover();
    await page.locator(".sp-zoom").waitFor();
    await firstPrint.click();
    await page.getByRole("dialog").waitFor();
    await page.getByRole("button", { name: "Close printing details" }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    repriced = true;
    await addBasket.click();
    await page.getByText(/fresh quote/).waitFor();
    assert.equal(holds, 0);
    assert.equal(await addBasket.count(), 0);
    repriced = false;
    await ask(qtyPlan);
    await addBasket.click();
    await page.getByText(/No order or reservation/).waitFor();
    assert.equal(holds, 0);
    assert.equal(checked, 0);
    const pay = page.getByRole("button", { name: "Pay now" });
    await pay.waitFor();
    const fields = await page
      .locator('form[action$="/cart/checkout"] input[type="hidden"]')
      .evaluateAll((els) => els.map((e) => e.value));
    assert(
      fields.some(
        (s) =>
          s.includes(a.inventoryItemId) && s.includes(b.inventoryItemId) && s.includes("expectedPriceCents"),
      ),
    );
    const reserve = page.getByRole("button", { name: "Reserve — pay in store" });
    await reserve.click();
    await page.getByText(/already held/).waitFor();
    assert.equal(holds, 1);
    conflict = false;
    await reserve.click();
    await page.getByText(/Reserved for pickup/).waitFor();
    assert.equal(holds, 2);
    if (process.argv.includes("--replay")) {
      assert(snapshot, "--replay requires --snapshots");
      const directory = ".cache/coach-eval/journey/";
      const vocabulary = [
        {
          ...first,
          id: "d",
          displayName: "Dragon A",
          typeLine: "Creature — Dragon",
          colorIdentity: ["R"],
          colors: ["R"],
          finish: "foil",
          conditionEstimate: "NM",
        },
        {
          ...first,
          id: "n",
          displayName: "Dragon B",
          typeLine: "Creature — Dragon",
          colorIdentity: ["R"],
          colors: ["R"],
          finish: "nonfoil",
          conditionEstimate: "NM",
        },
        {
          ...first,
          id: "p",
          displayName: "Dragon C",
          typeLine: "Creature — Dragon",
          colorIdentity: ["R"],
          colors: ["R"],
          finish: "foil",
          conditionEstimate: "NM",
        },
        {
          ...first,
          id: "w",
          displayName: "White wipe",
          colorIdentity: ["W"],
          colors: ["W"],
          oracleText: "Destroy all creatures.",
        },
        {
          ...first,
          id: "b",
          displayName: "Black wipe",
          colorIdentity: ["B"],
          colors: ["B"],
          oracleText: "Destroy all creatures.",
        },
        {
          ...first,
          id: "s",
          displayName: "Esper spell",
          colorIdentity: ["W", "U", "B"],
          colors: ["W", "U", "B"],
        },
        {
          ...first,
          id: "j",
          displayName: "Jeskai spell",
          colorIdentity: ["W", "U", "R"],
          colors: ["W", "U", "R"],
        },
      ];
      for (const [i, expected] of ["d", "w", "s"].entries()) {
        const { q, out } = JSON.parse(fs.readFileSync(directory + i + "-search.json", "utf8"));
        assert.equal(out.mode, "model");
        replay = out;
        for (const binder of [true, false]) {
          await page.evaluate(
            (p) => {
              window.searchCalls = 0;
              window.mount(p);
            },
            {
              slug: "fixture",
              key: "filter-" + i + "-" + binder,
              ...(binder ? { cards: vocabulary, prices: { d: 4.99, n: 1, p: 5 } } : {}),
            },
          );
          await ask(out.tools, q);
          assert.equal(await page.evaluate(() => window.searchCalls), 1);
          if (binder) assert.deepEqual(await page.evaluate(() => window.filtered), [expected]);
          else assert.deepEqual(await page.evaluate(() => window.searched), out.patch);
        }
      }
      console.log(
        "PASS saved OpenAI searches, correct red foil Dragon below $5, white wipe and shards, one update per store and binder query",
      );
      const runs = fs
        .readdirSync(directory)
        .filter((i) => /-r1-(hold|cart|inspect|collection)\.json$/.test(i))
        .map((f) => JSON.parse(fs.readFileSync(directory + f, "utf8")));
      const groups = JSON.parse(fs.readFileSync(".cache/coach-eval/paired.json", "utf8"));
      const summary = { queries: 0, hold: 0, cart: 0, inspect: 0, binder: 0, submitted: 0 };
      assert(runs.length && groups.length);
      for (const [index, group] of groups.entries()) {
        const cards = group.cards.map((c, i) => ({ ...c, id: "item" + i, createdAt: "2025-12-01" }));
        replayCards = cards;
        for (const { q, out } of runs) {
          assert.equal(out.mode, "model");
          replay = out;
          await page.evaluate((p) => window.mount(p), {
            slug: "fixture-" + summary.queries,
            key: "replay" + summary.queries,
            cards,
          });
          await ask(out.tools, q);
          summary.queries++;
          const content = await status.innerText();
          for (const t of out.tools) {
            if (t.type === "credit") assert(content.includes("123.45"));
            if (t.type === "hold") {
              summary.hold++;
              assert(content.includes("Pickup holds"));
              assert.equal(await addBasket.count(), 1);
              await addBasket.click();
              await reserve.click();
              await page.getByText(/Reserved for pickup/).waitFor();
            }
            if (t.type === "cart") {
              summary.cart++;
              assert(content.includes(" to add · $"));
              assert(
                (await addBasket.count()) ||
                  content.includes("binder covers") ||
                  content.includes("subtotal limit"),
              );
              if (await addBasket.count()) {
                await addBasket.click();
                await pay.waitFor();
                await Promise.all([
                  page.waitForResponse((r) => r.url().endsWith("/cart/checkout")),
                  pay.click(),
                ]);
                summary.submitted++;
              }
            }
            if (t.type === "inspect") {
              summary.inspect++;
              assert(content.includes(" owned"));
              assert(t.cards.every((name) => content.includes(name)));
            }
            if (t.type === "binder") {
              summary.binder++;
              const button = page.getByRole("button", { name: /Add to binder/ });
              assert.equal(await button.count(), 1);
              await button.click();
              await page.getByText(/verified cop(?:y|ies) added/).waitFor();
            }
          }
        }
      }
      assert.equal(imports, 1 + summary.binder);
      assert.equal(holds, 2 + summary.hold);
      assert.equal(checked, summary.submitted);
      console.log(
        "PASS saved OpenAI responses through browser, all three anonymized binders and verified store",
        JSON.stringify(summary),
      );
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS real account, binder and cart UI with mocked assistant, credit, register and holds; stale price blocked, reservation conflict and retry, checkout form verified,",
      snapshot ? "verified inventory" : "sample listings",
    );
  } finally {
    await browser.close();
  }
}
module.exports = { bundle, css, memoryEndpoint };
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
