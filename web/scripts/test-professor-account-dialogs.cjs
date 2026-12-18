// Run in web with node scripts/test-professor-account-dialogs.cjs
// Live assistant responses are read from disk. No network, store or account writes.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
process.chdir(path.resolve(__dirname, ".."));
const dir = ".cache/coach-eval/",
  ds = dir + "dialogs/";
const read = (name) => JSON.parse(fs.readFileSync(name, "utf8"));
async function worker() {
  // Blocks sockets, fetch and Firebase and supplies the local oracle catalog.
  require("./refresh-professor-preview-pools.cjs");
  const art = require("@/lib/professor-deck-editor/artwork"),
    lookup = require("./lib/load-golden-catalog-index");
  const index = Object.fromEntries(
    ["cat", "dog", "rabbit"].map((tag) => [tag, read(dir + "art-test-" + tag + ".json")]),
  );
  art.artworkIndex = async (tag) => index[tag];
  const shelf = Object.values(read(dir + "checked-shop.json").inventory).flatMap((e) => e.shelfCopies ?? [e]);
  const groups = read(dir + "paired.json");
  const { shopResultMemory } = require("@/components/store-inventory/display-printings");
  const catalog = await require("./lib/load-deck-resolution-catalog").loadDeckResolutionCatalog();
  const canLead = (cc, name) =>
    /^Legendary .*Creature/.test(lookup.lookupGoldenByName(catalog, name)?.typeLine.split("//")[0] || "");
  function mock(file, exports) {
    const id = require.resolve(file);
    require.cache[id] = { id, filename: id, loaded: true, exports };
  }
  mock("@/app/api/store/[slug]/professor/deck-editor/authorize", {
    authorizeDeckEditorV1: async () => ({ customerId: "fixture", storeId: "fixture" }),
  });
  mock("@/lib/deck-synthesis/professor-brew-catalog-runtime-v1", {
    getDeckResolutionCatalogRuntime: async () => catalog,
  });
  mock("@/lib/deck-synthesis/professor-commander-search-catalog-v1", {
    getCommanderSearchCatalogRuntime: async () => ({}),
    isPaperEligibleCommanderNameFast: canLead,
  });
  mock("@/lib/professor-deck-editor/bulletins-server", { professorBulletins: async () => ({ rows: [] }) });
  let saved;
  mock("@/lib/professor-deck-editor/store-v1", {
    createEditableDeckIfAbsentV1: async (deck) => {
      saved = deck;
      return deck;
    },
  });
  const { POST } = require("@/app/api/store/[slug]/professor/deck-editor/around/route");
  process.on("message", async ({ action, id, payload, group }) => {
    try {
      let json,
        status = 200;
      if (action === "artwork")
        json = art.artworkMatches(
          payload.tag,
          index[payload.tag],
          shelf,
          groups[group].cards,
          undefined,
          payload.maxPrice,
        );
      else if (action === "shop") json = shopResultMemory(payload);
      else {
        saved = undefined;
        const res = await POST(
          { json: async () => payload },
          { params: Promise.resolve({ slug: "fixture" }) },
        );
        json = await res.json();
        status = res.status;
        if (saved) {
          if (saved.cards.reduce((n, c) => n + c.copies, 1) !== 100) throw Error("saved list length");
          for (const pick of payload.picks) {
            if (saved.commander.name === pick.name) continue;
            const line = saved.cards.find((c) => c.name === pick.name);
            if (!line || (payload.tag && line.printing?.scryfallId !== pick.id))
              throw Error("missing artwork on saved favorite");
          }
        }
      }
      process.send({ id, status, json });
    } catch (e) {
      process.send({ id, status: 500, json: { error: e.message.slice(0, 170) } });
    }
  });
  process.send({ id: 0 });
}
const normalize = (s) =>
  String(s)
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/[^a-z0-9]/g, "");
async function main() {
  const { chromium } = require("playwright");
  const { bundle, css, memoryEndpoint } = require("./test-professor-account-ui.cjs");
  const chrome = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  const browser = await chromium.launch({
    headless: true,
    ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}),
  });
  const child = require("node:child_process").fork(__filename, ["--worker"], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  let seq = 0,
    waiting = new Map();
  const rpc = (action, payload, group = 0) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      waiting.set(id, resolve);
      child.send({ id, action, payload, group });
    });
  const metrics = {
    conversations: 0,
    turns: 0,
    cartReviews: 0,
    holdReviews: 0,
    drafts: 0,
    saves: 0,
    names: 0,
    searches: 0,
  };
  let errors = [];
  try {
    await new Promise((resolve, reject) => {
      child.on("message", (m) => {
        if (m.id === 0) resolve();
        else {
          waiting.get(m.id)?.(m);
          waiting.delete(m.id);
        }
      });
      child.on("exit", () => reject(Error("worker exited before catalog ready")));
    });
    const grouped = [
      { name: "First", setName: "Set A", cardNumber: "11", inventoryItemId: "r", listPrice: 5 },
      { name: "First", setName: "Set A", cardNumber: "11", inventoryItemId: "s", listPrice: 4 },
      { name: "Second", setName: "Set B", cardNumber: "33", inventoryItemId: "t", listPrice: 3 },
    ];
    const memory = (await rpc("shop", grouped)).json;
    assert.equal(memory.shown, 2);
    assert.deepEqual(
      memory.rows.map((r) => r.inventoryItemId),
      ["s", "t"],
    );
    const questions = read(ds + "questions.json"),
      groups = read(dir + "paired.json");
    // Independent controls for standard, non-art shopping. A cheaper foil
    // alternative must not move the second visible result to position three.
    for (const surface of ["binder", "shop"]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 880 }, serviceWorkers: "block" });
      page.setDefaultTimeout(5000);
      const items = Object.values(read(dir + "checked-shop.json").inventory)
        .filter((r) => r.cartEligible && r.scryfallId && r.shelfCopies.length === 1 && r.quantity > 0)
        .slice(0, 3);
      const cards = items.map((r, i) => ({
        id: "row-" + i,
        createdAt: "2026-01-01",
        scryfallId: r.scryfallId,
        setName: r.setName,
        cardNumber: r.collectorNumber,
        displayName: r.name,
        category: "magic",
        colors: ["U"],
        colorIdentity: ["U"],
        status: "owned",
      }));
      const tiles = items.map((r) => ({ ...r, finishLabel: r.finish, cardNumber: r.collectorNumber }));
      const alternate = { ...tiles[0], inventoryItemId: "alternate", listPrice: tiles[0].listPrice + 1 };
      const shopResults = (await rpc("shop", [alternate, ...tiles])).json;
      let tools = [],
        sent;
      await page.route("**/*", async (route) => {
        const r = route.request(),
          u = new URL(r.url()),
          p = u.pathname;
        if (r.resourceType() === "image") return route.abort();
        if (u.hostname !== "fixture.invalid") return route.abort();
        if (p === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><html><body></body></html>",
          });
        const respond = (json) => route.fulfill({ json });
        if (p.endsWith("/coach")) {
          sent = r.postDataJSON();
          return respond({
            mode: "model",
            reply: "Review",
            tools,
            patch:
              tools[0]?.type === "search"
                ? {
                    q: "",
                    game: "magic",
                    selectedColors: ["U"],
                    colorMode: "including",
                    cardType: "all",
                    colorCount: "all",
                  }
                : undefined,
          });
        }
        if (p.endsWith("/trade-credit")) return respond({ balance: { balance: 12 } });
        if (p.endsWith("/inventory-match"))
          return respond({ inventoryByName: Object.fromEntries(items.map((r) => [r.name, r])) });
        if (p.endsWith("/fixture")) return respond({ store: { counterPickup: false } });
        return route.abort();
      });
      await memoryEndpoint(page);
      await page.goto("https://fixture.invalid/");
      await page.addScriptTag({ content: bundle });
      await page.evaluate((props) => window.mount(props), {
        slug: "fixture",
        ...(surface === "binder" ? { cards } : { shopResults }),
      });
      const ask = async (t, q) => {
        tools = t;
        const input = page.getByRole("textbox").first();
        await input.fill(q);
        await input.press("Enter");
        await page.waitForFunction(() => document.querySelector("input")?.value === "");
      };
      await ask([{ type: "search", name: "blue", cards: [] }], "show blue cards");
      await ask([{ type: "resultCart", cards: ["2"], quantity: 1 }], "add the second one");
      assert.equal(sent.recentResults?.titles[1], items[1].name);
      const quote = page.getByRole("region", { name: "Review selected printings" });
      await quote.waitFor();
      assert((await quote.innerText()).includes(items[1].name));
      await ask([{ type: "credit", cards: [] }], "Do I have credit?");
      assert.equal(sent.recentResults?.last?.positions[0], "2");
      if (surface === "binder") assert.equal(await page.evaluate(() => window.filtered.length), 3);
      await ask([{ type: "resultHold", cards: ["2"], quantity: 1 }], "Can I hold that instead?");
      assert.equal(sent.recentResults?.last?.positions[0], "2");
      await quote.waitFor();
      await quote.getByRole("button", { name: /Add to cart/ }).click();
      await quote.getByText(/Added to cart/).waitFor();
      const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("cs9k-cart:fixture")));
      assert.equal(cart[0].inventoryItemId, items[1].inventoryItemId);
      assert.equal(cart.length, 1);
      await page.close();
      console.log(
        "PASS",
        surface,
        "ordinary result #2, previous selection after credit question, exact cart listing",
      );
    }
    if (process.argv.includes("--ordinary")) return;
    const requested = process.argv.slice(2).map(Number).filter(Boolean);
    const expectations = {
      1: ["dog", "resultCart:2", "resultCart:1", "resultHold:1"],
      2: ["dog", "name:2", "resultBuild:1,2", "resultBuild:2"],
      3: ["cat", "rabbit", "resultCart:2", "name:2"],
      4: ["cat", "name:1", "dog", "resultBuild:1,2"],
      5: ["dog", "credit", "name:2", "resultCart:2"],
      6: ["dog", "cat", "resultBuild:all", "resultBuild:1"],
      7: ["search", "rabbit", "name:3", "resultBuild:3,1"],
    };
    for (const id of requested.length ? requested : [1, 2, 3, 4, 5, 6, 7]) {
      const paths = fs
        .readdirSync(ds)
        .filter((f) => new RegExp("^(?:v\\d+-)?" + id + "\\.json$").test(f))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const f = process.env.PROFESSOR_TEST_VERSION
        ? "v" + Number(process.env.PROFESSOR_TEST_VERSION) + "-" + id + ".json"
        : fs.existsSync(ds + id + ".json")
          ? id + ".json"
          : paths.at(-1);
      if (!f) {
        errors.push("missing replay " + id);
        continue;
      }
      const flow = read(ds + f),
        group = id === 4 || id === 6 ? 1 : 0;
      const cards = groups[group].cards.map((r, i) => ({ ...r, id: "binder-" + i, createdAt: "2025-10-01" }));
      const [surface, ...qs] = questions[id - 1];
      if (flow.length !== qs.length) errors.push(f + " incomplete " + flow.length + "/" + qs.length);
      const page = await browser.newPage({
        viewport: { width: id % 2 ? 390 : 1100, height: 840 },
        serviceWorkers: "block",
      });
      page.setDefaultTimeout(9000);
      let turn,
        step = 0,
        recent,
        lastArt,
        captured,
        saveConfirmed = false;
      const checks = (condition, description) => {
        if (!condition) errors.push(f + " #" + (step + 1) + " " + description);
      };
      page.on("pageerror", (e) => checks(false, "browser error " + e.message.slice(0, 100)));
      await page.route("**/*", async (route) => {
        const r = route.request(),
          u = new URL(r.url()),
          p = u.pathname;
        if (r.resourceType() === "image") return route.abort();
        if (u.hostname !== "fixture.invalid") {
          checks(false, "unknown request");
          return route.abort();
        }
        if (p === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><html><body></body></html>",
          });
        const payload = r.postDataJSON();
        const respond = (json, status = 200) => route.fulfill({ json, status });
        if (p.endsWith("/coach")) {
          checks(payload.surface === surface, "wrong surface");
          checks(payload.messages.at(-1).content === turn.q, "question changed");
          checks(!JSON.stringify(payload).includes("123.45"), "credit leakage");
          if (step > 0) {
            checks(payload.messages.at(-3)?.content === flow[step - 1].q, "previous prompt missing");
            const context = payload.recentResults;
            if (recent && recent.tag) {
              checks(context?.subject === recent.tag, "wrong subject context");
              checks(context?.source === recent.source, "wrong viewed tab");
              checks(context?.titles.length === Math.min(recent.shown, 30), "wrong remembered result count");
              if (recent.last)
                checks(
                  context?.last?.positions?.join() === recent.last.join(),
                  "incorrect last picks context",
                );
              checks(
                context?.titles.every((s, i) => s.includes(recent.rows[i].name)),
                "wrong remembered titles",
              );
            }
          }
          return respond(turn.out);
        }
        if (p.endsWith("/trade-credit")) return respond({ balance: { balance: 123.45 } });
        if (p.endsWith("/collection")) return respond({ cards });
        if (p.endsWith("/artwork")) {
          const { json, status } = await rpc("artwork", payload, group);
          if (status === 200) lastArt = json;
          return respond(json, status);
        }
        if (p.endsWith("/deck-editor/around")) {
          const { json, status } = await rpc("around", payload, group);
          captured = payload;
          if (status !== 200) checks(false, "draft API " + status + " " + json.error);
          if (json.draft) metrics.drafts++;
          if (json.deckId) {
            metrics.saves++;
            saveConfirmed = true;
          }
          return respond(json, status);
        }
        if (p.startsWith("/s/fixture/decks/")) return route.fulfill({ status: 204 });
        if (p.endsWith("/fixture")) return respond({ store: { counterPickup: false } });
        checks(false, "unexpected " + p.split("/").at(-1));
        return route.abort();
      });
      try {
        await memoryEndpoint(page);
        await page.goto("https://fixture.invalid/");
        await page.addScriptTag({ content: bundle });
        await page.addStyleTag({ content: css.join("\n") });
        await page.evaluate(
          (props) => {
            window.searchCalls = 0;
            window.mount(props);
          },
          { slug: "fixture", ...(surface === "binder" ? { cards } : {}) },
        );
        for (step = 0; step < flow.length; step++) {
          turn = flow[step];
          const { out } = turn;
          const [expect, indices] = expectations[id][step].split(":");
          checks(out.mode === "model", "model unavailable");
          checks(turn.q === qs[step], "wrong fixture");
          const input = page.getByRole("textbox").first();
          await input.fill(turn.q);
          await input.press("Enter");
          await page.waitForFunction(() => document.querySelector("input")?.value === "");
          const tools = out.tools ?? [];
          if (["dog", "cat", "rabbit"].includes(expect)) {
            const tool = tools.find((t) => t.type === "artwork");
            checks(tool?.name === expect, "expected artwork " + expect);
            if (tool) {
              await page.getByRole("region", { name: "Artwork matches" }).waitFor();
              const tab = await page.locator(".pa-tabs button[aria-pressed=true]").first().innerText();
              const source = tab.startsWith("My binder")
                ? "binder"
                : tab.startsWith("Shop")
                  ? "shop"
                  : "catalog";
              const rows = lastArt[source],
                shown = Math.min(rows.length, 8);
              checks(source === (id === 4 && step === 2 ? "shop" : surface), "wrong artwork tab " + source);
              const names = await page.locator(".pa-grid strong").allInnerTexts();
              checks(
                names.length === shown && names.every((s, i) => s === (rows[i].printedTitle || rows[i].name)),
                "wrong tile positions",
              );
              if (id === 7) checks(tool.maxSubtotal == null, "budget carried over");
              recent = { tag: expect, source, rows, shown };
              metrics.searches++;
            }
          } else if (expect === "search") {
            checks((await page.evaluate(() => window.searchCalls)) === 1, "shop search count");
            const patch = await page.evaluate(() => window.searched);
            checks(
              patch?.selectedColors?.includes("R") &&
                patch?.finish === "foil" &&
                patch?.typeLine === "Dragon" &&
                patch?.listPriceMax === 4.99,
              "wrong Dragon filter",
            );
          } else if (expect === "credit")
            checks((await page.locator("body").innerText()).includes("123.45"), "balance missing");
          else if (expect === "name") {
            const c = recent?.rows[Number(indices) - 1];
            checks(
              c &&
                [c.name, c.printedTitle]
                  .filter(Boolean)
                  .some((n) => normalize(out.reply).includes(normalize(n))),
              "reply names wrong card",
            );
            checks(!tools.some((t) => /cart|build|hold/i.test(t.type)), "mutating action on name question");
            metrics.names++;
          } else {
            const t = tools.find((t) => t.type === expect);
            checks(!!t, "wanted " + expect + ", got " + tools.map((t) => t.type).join());
            if (!t) continue;
            recent.last = t.cards;
            const numbers = indices === "all" ? recent.rows.map((_, i) => String(i + 1)) : indices.split(",");
            const picks = numbers.map((n) => recent.rows[Number(n) - 1]);
            const all =
              indices === "all" &&
              (t.cards[0] === "all" || (t.cards[0] === "shown" && recent.rows.length === recent.shown));
            checks(
              all || [...t.cards].sort().join() === [...numbers].sort().join(),
              "wrong positions " + t.cards.join(),
            );
            if (expect === "resultBuild") {
              const region = page.getByRole("region", { name: "Build around results" });
              await region.waitFor();
              await region.getByText(/Review 100 cards/).waitFor({ timeout: 60000 });
              checks(
                captured?.picks?.length === new Set(picks.map((c) => c.name)).size &&
                  picks.every((p) => captured?.picks?.some((c) => c.id === p.id && c.name === p.name)),
                "wrong build picks",
              );
              if (step === qs.length - 1) {
                await Promise.all([
                  page.waitForResponse((r) => r.url().endsWith("/around"), { timeout: 60000 }),
                  region.getByRole("button", { name: "Save as a new deck" }).click(),
                ]);
                checks(saveConfirmed, "missing simulated save");
              }
            } else {
              const region = page.getByRole("region", { name: "Review selected printings" });
              await region.waitFor();
              checks(
                picks.every((p) => t.cards.length === 1 && p.price != null),
                "cart shape",
              );
              const body = await region.innerText();
              checks(
                picks.every(
                  (p) => body.includes(p.printedTitle || p.name) && body.includes(p.price.toFixed(2)),
                ),
                "incorrect printing price or title in quote",
              );
              if (expect === "resultHold") {
                metrics.holdReviews++;
                checks(body.includes("Reserve"), "pickup instruction missing");
              } else metrics.cartReviews++;
              if (step === qs.length - 1) {
                await region.getByRole("button", { name: /Add to cart/ }).click();
                await region.getByText(/Added to cart/).waitFor();
                const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("cs9k-cart:fixture")));
                checks(
                  cart?.length === 1 &&
                    cart[0].inventoryItemId === picks[0].inventoryItemId &&
                    cart[0].quantity === 1,
                  "wrong exact listing in cart",
                );
              }
            }
          }
          metrics.turns++;
        }
        metrics.conversations++;
      } catch (e) {
        checks(false, e.message.slice(0, 130));
      } finally {
        await page.close();
      }
    }
    console.log("dialog checks", JSON.stringify(metrics), errors);
    if (errors.length) process.exitCode = 1;
  } finally {
    child.kill();
    await browser.close();
  }
}
(process.argv.includes("--worker") ? worker() : main()).catch((e) => {
  console.error(e.stack.slice(0, 360));
  process.exitCode = 1;
});
