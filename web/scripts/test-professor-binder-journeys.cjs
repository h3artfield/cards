// In web run node scripts/test-professor-binder-journeys.cjs.
// Six saved live model conversations, through AccountProfessor and the
// collection import/PATCH handlers. All identity, stock, Scryfall and storage
// dependencies are local fixtures. No network requests, purchases or holds.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
process.chdir(path.resolve(__dirname, ".."));
const dir = ".cache/coach-eval/",
  read = (name) => JSON.parse(fs.readFileSync(dir + name + ".json", "utf8"));
const stock = read("checked-shop").inventory;
const cohorts = read("paired");
const owners = cohorts.flatMap((c) => c.decks.filter((d) => d.savedId).map(() => c));
const ownerCards = (id) =>
  owners[id - 1].cards.map((row, i) => ({
    ...row,
    id: "row" + i,
    customerId: "example",
    storeId: "fixture",
    createdAt: "2025-10-01",
    updatedAt: "2025-10-02",
    catalogId: row.scryfallId,
    catalogSource: "scryfall",
    finish: "nonfoil",
  }));
function worker() {
  require("./refresh-professor-preview-pools.cjs");
  function inject(ns, exports) {
    const file = require.resolve("@/lib/" + ns);
    require.cache[file] = { id: file, filename: file, loaded: true, exports };
  }
  let cards = [];
  const existing = (name) => cards.find((r) => r.displayName === name);
  const catalog = (name) => {
    const row = stock[name];
    if (!row) return null;
    return {
      name,
      scryfallId: existing(name)?.scryfallId ?? row.scryfallId,
      imageNormal: "https://fixture.invalid/card",
      setCode: "lab",
      setName: row.setName,
      collectorNumber: row.collectorNumber,
      finishes: ["nonfoil"],
    };
  };
  inject("storage/data-store", {
    getStorageMode: () => "memory",
    dataStore: {
      getCollectionCards: async () => cards,
      getCollectionCard: async (id) => cards.find((c) => c.id === id),
      deleteCollectionCard: async (id) => {
        cards = cards.filter((c) => c.id !== id);
      },
      saveCollectionCard: async (c) => {
        cards = [...cards.filter((r) => r.id !== c.id), c];
        return c;
      },
    },
  });
  inject("deck-builder/scryfall-printing-search", {
    searchScryfallPrintings: async ({ query }) => [catalog(query.replace(/^!"|"$/g, ""))].filter(Boolean),
    lookupScryfallPrintingById: async (id) =>
      Object.keys(stock)
        .map(catalog)
        .find((row) => row.scryfallId === id),
  });
  inject("deck-builder/deck-builder-store", { deckBuilderStore: { getCatalogCard: async () => null } });
  inject("processing/vision", {});
  inject("auth/customer-store-binding", {
    requireCustomerAtStore: async () => ({ customer: { id: "example" }, store: { id: "fixture" } }),
  });
  inject("collection/collection-binder-hints", {
    withBinderDeckHints: async (r) => r,
    withBinderDeckHint: async (c) => c,
  });
  const { POST } = require("@/app/api/store/[slug]/collection/import/route");
  const { PATCH } = require("@/app/api/store/[slug]/collection/[cardId]/route");
  const { NextRequest } = require("next/server");
  process.on("message", async (m) => {
    try {
      cards = m.cards;
      const handler = m.id ? PATCH : POST;
      const request = new NextRequest("https://fixture.invalid/api", {
        method: m.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(m.payload),
      });
      const response = await handler(request, { params: Promise.resolve({ slug: "fixture", cardId: m.id }) });
      process.send({ status: response.status, json: await response.json(), cards });
    } catch (e) {
      process.send({ status: 500, json: { error: e.message.slice(0, 90) } });
    }
  });
  process.send({ ready: true });
}
async function until(fn, name) {
  const end = Date.now() + 4000;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw Error("Timeout " + name);
}
async function main() {
  const { bundle, css, memoryEndpoint } = require("./test-professor-account-ui.cjs");
  const { chromium } = require("playwright");
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  });
  let artWorker;
  const child = require("node:child_process").fork(__filename, ["--worker"], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  try {
    await new Promise((ok, no) => {
      child.once("message", ok);
      child.once("exit", () => no(Error("missing fixture collection")));
    });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    const rpc = (data) =>
      new Promise((ok) => {
        child.once("message", ok);
        child.send(data);
      });
    const errors = [],
      writes = [],
      calls = [];
    let cards = [],
      out,
      turn,
      slug,
      serial = 0,
      hold = 0,
      reading = 0;
    page.setDefaultTimeout(4000);
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 110)));
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        p = url.pathname;
      if (req.resourceType() === "image") return route.abort();
      if (url.hostname !== "fixture.invalid") {
        errors.push("external request");
        return route.abort();
      }
      if (p === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" });
      const payload = req.postDataJSON();
      const reply = (json, status = 200) => route.fulfill({ json, status });
      if (p.endsWith("/coach")) {
        calls.push(payload);
        return reply(out);
      }
      if (p.endsWith("/around") || p.endsWith("/artwork")) {
        const data = await new Promise((ok) => {
          artWorker.once("message", ok);
          artWorker.send({ id: 1, action: p.endsWith("/artwork") ? "artwork" : "around", group: 1, payload });
        });
        return reply(data.json, data.status);
      }
      if (p.endsWith("/collection")) return reply({ cards });
      if (p.includes("/collection/")) {
        const id = p.endsWith("/import") ? undefined : p.split("/").at(-1);
        if ((id ? "PATCH" : "POST") !== req.method()) errors.push("unsafe method");
        const response = await rpc({ cards, payload, id });
        if (response.status === 200) cards = response.cards;
        else errors.push("write rejected " + response.status);
        writes.push({ id, payload });
        return reply(response.json, response.status);
      }
      if (p.endsWith("/trade-credit")) return reply({ balance: { balance: 123.45 } });
      if (p.endsWith("/purchases"))
        return reply({
          purchases: [
            {
              completedAt: "2025-10-12",
              tradeCreditApplied: 0,
              subtotal: 31,
              lines: ["Sol Ring", "Enduring Courage", "Verdant Kraken", "Excess Item"].map((displayName) => ({
                displayName,
                quantity: 1,
              })),
            },
          ],
        });
      if (p.endsWith("/inventory-match")) {
        const norm = (s) =>
          s
            .replace(/\([^)]*\)/g, "")
            .trim()
            .toLowerCase();
        return reply({
          inventoryByName: Object.fromEntries(
            payload.cardNames
              .map((n) => [n, stock[n] ?? stock[Object.keys(stock).find((k) => norm(k) === norm(n))]])
              .filter(([, c]) => c),
          ),
        });
      }
      if (p.endsWith("/" + slug)) return reply({ store: { counterPickup: false } });
      errors.push("unexpected API");
      return route.abort();
    });
    const state = await memoryEndpoint(page);
    await page.goto("https://fixture.invalid/");
    await page.addScriptTag({ content: bundle });
    await page.addStyleTag({ content: css.join("\n") });
    const status = page.getByRole("status").first();
    const adding = page.getByRole("button", { name: /Add to binder/ });
    const removing = page.getByRole("button", { name: /Confirm binder removal/ });
    const cart = page.getByRole("button", { name: /Add \d+ to cart/ });
    async function ask(t, surface = t.surface) {
      out = t.out;
      turn = t;
      const key = ++serial;
      await page.evaluate((props) => window.mount(props), {
        key,
        slug,
        ...(surface === "binder" ? { cards } : {}),
      });
      const input = page.getByRole("textbox").first();
      await input.fill(t.q);
      const prev = state.local(slug).revision;
      await input.press("Enter");
      await until(() => input.isEnabled(), "answer");
      await until(() => state.local(slug).revision > prev, "recording");
      const payload = calls.at(-1);
      assert.equal(payload.memoryScope, state.local(slug).scope);
      assert(!JSON.stringify(payload).includes("123.45"));
      assert(!JSON.stringify(payload).includes("Excess Item"));
      const reply = await status.innerText();
      for (const tool of out.tools) {
        if (tool.type === "credit") assert(reply.includes("123.45"));
        if (tool.type === "inspect") {
          reading++;
          for (const name of tool.cards) {
            const owned = cards
              .filter((r) => r.displayName === name && !r.needsReview && r.status === "owned")
              .reduce((n, r) => n + (r.quantity ?? 1), 0);
            assert(reply.includes(name + " · " + owned + " owned"));
            if (stock[name]?.cartEligible) assert(reply.includes(stock[name].listPrice.toFixed(2)));
          }
        }
        if (tool.type === "purchases") {
          assert(!reply.includes("Excess Item"));
          for (const name of tool.cards) assert(reply.includes(name));
        }
      }
      return reply;
    }
    const quantity = (name) =>
      cards.filter((c) => c.displayName === name).reduce((n, c) => n + (c.quantity ?? 1), 0);
    const getCart = () =>
      page.evaluate((s) => JSON.parse(localStorage.getItem("cs9k-cart:" + s) || "[]"), slug);
    if (process.argv.includes("--matching")) {
      slug="matching-prizes";
      cards=ownerCards(21);
      const [good]=read("open-binder/fixcurveball2a-20");
      const [bad]=read("open-binder/fixcurveball3a-20");
      assert(good.out.tools[0].samePrinting && bad.out.tools[0].samePrinting);
      await ask(good);
      assert((await cart.innerText()).includes("2 to cart · $5.56"));
      const blocked=await ask(bad);
      assert(blocked.includes("couldn’t verify enough identical copies of Lightning Greaves"),blocked);
      assert(!blocked.includes("$7.41"));
      assert.equal(await cart.count(),0);
      assert.equal((await getCart()).length,0);
      assert.equal(writes.length,0);
      assert.deepEqual(errors,[]);
      console.log("PASS eligible matching pair $5.56, different singles rejected, former preview cleared, no writes");
      return;
    }
    if (process.argv.includes("--single-gap")) {
      const [check] = read("open-checkout/fixbeta12b-2");
      slug = "owned-single";
      cards = ownerCards(3);
      const prior = JSON.stringify(cards);
      const report = await ask(check);
      assert(report.includes("Sol Ring · 1 owned") && report.includes("Missing copies cost $0.00."), report);
      assert.equal(await cart.count(),0);
      assert.equal((await getCart()).length,0);
      assert.equal(JSON.stringify(cards),prior);
      assert.equal(writes.length,0);
      assert.deepEqual(errors,[]);
      console.log("PASS single-card shortfall $0.00 with one owned, no cart or binder changes");
      return;
    }
    if (process.argv.includes("--odric")) {
      const turns = read("open-binder/holdout-16");
      assert.equal(turns.length,5);
      assert(turns.every(t => t.out.mode === "model"));
      assert.equal(turns[0].out.tools.length+turns[1].out.tools.length,0);
      assert(turns[1].out.reply.startsWith("No"));
      slug = "odric-gift";
      cards = ownerCards(17);
      const card = "Mother of Runes";
      const prior = JSON.stringify(cards);
      const report = await ask(turns[2]);
      assert(report.includes(card+" · 1 owned") && report.includes("Giver of Runes · 0 owned"));
      assert(report.includes("$13.43"));
      for(const [i,max] of [[3,14],[4,13.5]]) {
        const reply = await ask(turns[i]);
        const hold = turns[i].out.tools.find(t=>t.type==="hold");
        assert.deepEqual(hold.cards,[card]);
        assert.equal(hold.maxSubtotal,max);
        assert.equal(hold.missing,false);
        assert.equal(hold.quantity,1);
        assert.equal(await removing.count(),0);
        assert.equal(await adding.count(),0);
        assert.equal((await getCart()).length,0);
        assert((await cart.innerText()).includes("1 to cart · $13.43"));
        assert(!reply.includes("Already owned and excluded"));
        if(i===4)assert(reply.includes("123.45"));
      }
      await cart.click();
      await page.getByText(/No order or reservation/).waitFor();
      const lines = await getCart();
      assert.equal(lines.length,1);
      assert.equal(lines[0].inventoryItemId,stock[card].inventoryItemId);
      assert.equal(lines[0].unitPrice,13.43);
      assert.equal(lines[0].quantity,1);
      await page.getByRole("button",{name:/Reserve/}).first().waitFor();
      assert.equal(JSON.stringify(cards),prior);
      assert(!JSON.stringify(state.local(slug).memory).includes("123.45"));
      assert.equal(writes.length,0);
      assert.deepEqual(errors,[]);
      console.log("PASS Odric gift, additional copy despite own one, $14 → $13.50 cap, $13.43 matching listing, separate credit, pickup preview, zero collection/reservation/payment writes");
      return;
    }
    if (process.argv.includes("--rhys")) {
      const turns = read("open-binder/final-5");
      slug = "rhys-repair";
      cards = ownerCards(6);
      const inspect = await ask(turns[2]);
      assert(inspect.includes("2 of 2 requested copies available · $12.63"));
      assert(inspect.includes("Missing from your binder · 1 · 1 available for $4.69"));
      const preview = await ask(turns[3]);
      assert(preview.includes("Already owned and excluded · Flawless Maneuver × 1"));
      assert((await cart.innerText()).includes("1 to cart · $4.69"));
      await ask(turns[4]);
      assert((await cart.innerText()).includes("1 to cart · $4.69"));
      for (const t of turns.slice(5))
        if (t.surface !== "deck") {
          const status = await ask(t);
          if (t.out.tools.some((t) => t.type === "hold" || t.type === "cart")) {
            assert((await cart.innerText()).includes("1 to cart · $4.69"));
            if (t.out.tools.some((t) => t.missing && t.cards?.includes("Flawless Maneuver")))
              assert(status.includes("Already owned and excluded · Flawless Maneuver × 1"));
          }
        }
      assert.equal((await getCart()).length, 0);
      await cart.click();
      await page.getByText(/No order or reservation/).waitFor();
      const lines = await getCart();
      const cheapest = stock["Clever Concealment"].shelfCopies.find((x) => x.listPrice === 4.69);
      assert.equal(lines.length, 1);
      assert.equal(lines[0].inventoryItemId, cheapest.inventoryItemId);
      assert.equal(lines[0].unitPrice, 4.69);
      assert.equal(lines[0].quantity, 1);
      await page
        .getByRole("button", { name: /Reserve/ })
        .first()
        .waitFor();
      assert.equal(writes.length, 0);
      assert.deepEqual(errors, []);
      console.log(
        "PASS Rhys playthrough, pair $12.63, binder gap $4.69, actual cheapest SKU, excluded owned card, no purchase or hold submitted",
      );
      return;
    }
    if (process.argv.includes("--open")) {
      artWorker = require("node:child_process").fork(
        path.resolve(__dirname, "test-professor-account-dialogs.cjs"),
        ["--worker"],
        { stdio: ["ignore", "inherit", "inherit", "ipc"] },
      );
      await new Promise((ok, no) => {
        artWorker.once("message", ok);
        artWorker.once("exit", () => no(Error("missing isolated art worker")));
      });
      const alpha = read("open-binder/alpha-0"),
        beta = read("open-binder/beta-1");
      slug = "open-trade";
      cards = ownerCards(1);
      const details = await ask(alpha[0]);
      assert(details.includes("Lightning Greaves · 1 owned"));
      const projection = await ask(alpha[8]);
      assert(projection.includes("→ 0 after trade (−1)") && projection.includes("→ 1 after trade (+1)"));
      assert.equal(await adding.count(), 0);
      assert.equal(await removing.count(), 0);
      await ask(alpha[5]);
      assert.equal(await adding.count(), 1);
      assert.equal(await removing.count(), 1);
      await page.getByRole("button", { name: "Cancel both sides" }).click();
      assert.equal(writes.length, 0);
      assert.equal(await adding.count(), 0);
      assert.equal(await removing.count(), 0);
      await ask(alpha[5]);
      await adding.click();
      await page.getByText(/Review Kokusho/).waitFor();
      assert.equal(writes.length, 1);
      assert.equal(quantity("Lightning Greaves"), 1);
      await removing.click();
      await page.getByText("Removed 1 copy", { exact: false }).waitFor();
      assert.equal(writes.length, 2);
      assert.equal(quantity("Lightning Greaves"), 0);
      assert(cards.some((c) => c.displayName.startsWith("Kokusho") && c.needsReview));
      await ask(alpha[6]);
      assert((await cart.innerText()).includes("3.60"));
      console.log(
        "PASS hypothetical before/after, trade cancellation and separate confirmation, unresolved gift review, $3.60 hold preview",
      );
      slug = "open-duplicates";
      cards = ownerCards(1);
      const stats = await ask({
        surface: "binder",
        q: "what have i got dupes of?",
        out: {
          mode: "model",
          reply: "Checking.",
          tools: [{ type: "binderStats", name: "Show duplicates", cards: [] }],
        },
      });
      const seen = state.local(slug).memory.results;
      assert(seen?.rows?.length > 1);
      assert(stats.includes("#2 " + seen.rows[1].name));
      await ask({
        surface: "shop",
        q: "which one was second?",
        out: { mode: "model", reply: "Test follow-up", tools: [] },
      });
      assert.equal(calls.at(-1).recentResults.titles[1], seen.rows[1].name);
      console.log("PASS duplicate inspection numbering persisted across pages");
      slug = "open-bunnies";
      cards = ownerCards(2);
      await ask(beta[1]);
      await page.locator(".pa-grid article").first().waitFor();
      await until(() => state.local(slug).memory?.results?.shown === 5, "first art set");
      const inspect = await ask(beta[2]);
      assert(inspect.includes("$1.11") && inspect.includes("$0.50"));
      await ask(beta[4]);
      const region = page.getByRole("region", { name: "Build around results" });
      await region.getByText(/Review 100 cards/).waitFor({ timeout: 55000 });
      const body = await region.textContent();
      assert(
        body.includes("Pawpatch Recruit") &&
          body.includes("Diligent Zookeeper") &&
          body.includes("Ms. Bumbleflower"),
      );
      await ask(beta[5]);
      const estimate = page.getByRole("region", { name: "Price estimate" });
      await estimate.waitFor();
      assert((await estimate.innerText()).includes("$1.61"));
      assert.equal((await getCart()).length, 0);
      await ask(beta[6]);
      assert.equal(state.local(slug).memory.saved?.rows[0].name, "Pawpatch Recruit");
      await ask(beta[7]);
      await until(() => state.local(slug).memory?.results?.shown === 8, "uncapped art set");
      assert.equal(state.local(slug).memory.results.rows[3].name, "Diligent Zookeeper");
      // Re-run the corrected mixed saved/current proposal against live UI checks.
      await ask(beta[10]);
      const warning = page.getByRole("alert").first();
      await warning.waitFor();
      const blocked = await warning.innerText();
      assert(blocked.includes("$5.32") && blocked.includes("$0.32 over"));
      assert.equal(await page.getByRole("button", { name: /Add to cart/ }).count(), 0);
      assert.equal((await getCart()).length, 0);
      await ask(beta[11]);
      const holdQuote = page.getByRole("region", { name: "Review selected printings" });
      await holdQuote.waitFor();
      const text = await holdQuote.innerText();
      assert(text.includes("$5.00"));
      assert(
        text.includes("Pawpatch Recruit") &&
          text.includes("Diligent Zookeeper") &&
          !text.includes("Jacked Rabbit"),
      );
      await holdQuote.getByRole("button", { name: /Add to cart/ }).click();
      await holdQuote.getByText(/Added to cart/).waitFor();
      const cartLines = await getCart();
      assert.equal(cartLines.length, 2);
      assert.equal(
        cartLines.reduce((n, r) => n + Math.round(r.unitPrice * 100), 0),
        161,
      );
      assert.deepEqual(cartLines.map((c) => c.collectorNumber).sort(), ["327", "363"]);
      console.log(
        "PASS exact artwork titles and favorite, draft, credit + estimate, reordered inventory, pickup pair at $1.61",
      );
      assert.deepEqual(errors, []);
      return;
    }
    const replays = [];
    for (const [index, version] of ["v2", "v2", "v3", "v3", "v2", "v3"].entries()) {
      const id = index + 1,
        record = read("complex-binder/" + version + "-" + id);
      replays.push(record);
      slug = "case-" + id;
      cards = ownerCards(id);
      const owner = state.local(slug);
      const prior = writes.length;
      for (const [i, t] of record.entries()) {
        const step = i + 1;
        assert.equal(t.out.mode, "model");
        if (t.surface === "deck" && !(id === 4 && step === 5)) {
          const messages = owner.memory?.messages ?? [];
          owner.memory = {
            ...owner.memory,
            messages: [
              ...messages,
              { role: "user", content: t.q },
              { role: "assistant", content: t.out.reply },
            ],
          };
          owner.revision++;
          continue;
        }
        const answer = await ask(t, t.surface === "deck" ? "binder" : t.surface);
        if (id === 1 && step === 4) {
          const b = await adding.innerText();
          assert(b.includes("Thought Vessel × 2") && b.includes("Sol Ring × 1"));
        }
        if (id === 1 && step === 5) {
          const old = quantity("Thought Vessel"),
            ring = quantity("Sol Ring");
          assert(!(await adding.innerText()).includes("Sol Ring"));
          await adding.click();
          await page.getByText(/1 verified copy added/).waitFor();
          assert.equal(quantity("Thought Vessel"), old + 1);
          assert.equal(quantity("Sol Ring"), ring);
        }
        if (id === 1 && step === 6) {
          assert(calls.at(-1).memoryNotes.some((n) => n.includes("cube")));
          assert(answer.includes("cube"));
        }
        if (id === 2 && step === 3) {
          assert(answer.includes("verify 0"));
          assert.equal(await removing.count(), 0);
        }
        if (id === 2 && step === 4) {
          assert.equal(await removing.count(), 0);
          assert.equal(prior, writes.length);
        }
        if (id === 2 && step === 5) {
          const orig = quantity("Sol Ring");
          assert(orig >= 2);
          assert.equal(await page.getByRole("spinbutton").count(), 0);
          assert(await removing.isEnabled());
          await removing.click();
          await page.getByText(/Removed 1 copy/).waitFor();
          assert.equal(quantity("Sol Ring"), orig - 1);
          assert(cards.some((c) => c.displayName === "Sol Ring" && c.status === "sent_to_buyback"));
        }
        if ((id === 3 && step === 3) || (id === 5 && step === 4)) {
          assert(answer.includes("subtotal limit"));
          assert.equal(await cart.count(), 0);
        }
        if ((id === 3 && step === 5) || (id === 5 && step === 5)) {
          const label = await cart.innerText();
          assert(label.includes(id === 3 ? "6.46" : "1.58"));
          assert(answer.includes("7 days"));
          if (id === 3) {
            await cart.click();
            await page.getByText(/No order or reservation/).waitFor();
            const lines = await getCart();
            assert.equal(lines.length, 2);
            assert.equal(
              lines.reduce((n, l) => n + Math.round(l.quantity * l.unitPrice * 100), 0),
              646,
            );
            await page
              .getByRole("button", { name: /Reserve/ })
              .first()
              .waitFor();
            hold++;
          }
        }
        if (id === 4 && step === 3) {
          assert(answer.includes("$3.99 or less"));
          assert(answer.includes("1 matched"));
        }
        if (id === 4 && step === 4) assert((await adding.innerText()).includes("Hare Apparent × 3"));
        if (id === 4 && step === 5) {
          await adding.click();
          await page.getByText(/1 verified copy added/).waitFor();
          assert.equal(quantity("Hare Apparent"), 1);
        }
        if (id === 4 && step === 6) assert.equal(await removing.count(), 0);
        if (id === 5 && step === 6) {
          assert.equal(await cart.count(), 0);
          assert.equal((await getCart()).length, 0);
        }
        if (id === 6 && step === 3) assert.equal(await adding.count(), 1);
        if (id === 6 && step === 4) {
          assert.equal(await adding.count(), 0);
          assert((await cart.innerText()).includes("6.56"));
          assert.equal(writes.length, prior);
        }
      }
      console.log("PASS binder conversation", id, record.length, "turns");
    }
    assert.equal(writes.length, 3);
    slug = "stale";
    cards = ownerCards(2).map((c) => ({ ...c, status: "owned" }));
    const removal = replays[1][4];
    await ask(removal);
    assert(await removing.isDisabled());
    await page.getByRole("spinbutton").first().fill("1");
    cards = cards.map((c) => ({ ...c, updatedAt: "changed" }));
    await removing.click();
    await page.getByText(/collection changed/).waitFor();
    assert.equal(writes.length, 3);
    slug = "partial";
    cards = [
      { ...ownerCards(2).find((c) => c.displayName === "Sol Ring" && c.status === "owned"), quantity: 4 },
    ];
    await ask(removal);
    await removing.click();
    await page.getByText(/Removed 1 copy/).waitFor();
    assert.equal(cards[0].quantity, 3);
    assert.equal(writes.at(-1).payload.expectedQuantity, 4);
    slug = "missing";
    cards = [
      { ...cards[0], displayName: "Enduring Courage", scryfallId: stock["Enduring Courage"].scryfallId },
    ];
    await ask(replays[5][2]);
    assert(!(await adding.innerText()).includes("Enduring Courage"));
    await ask(replays[5][3]);
    assert((await cart.innerText()).includes("3.07"));
    assert.equal(writes.length, 4);
    console.log(
      "PASS repeated printing choice, stale quantity rejection, partial PATCH, mixed missing-only actions",
      { reading, hold, writes: writes.length },
    );
    assert.deepEqual(errors, []);
  } finally {
    artWorker?.kill();
    child.kill();
    await browser.close();
  }
}
if (process.argv.includes("--worker")) worker();
else
  main().catch((e) => {
    console.error(e.stack.slice(0, 490));
    process.exitCode = 1;
  });
