// Local Playwright regression. Run in web with node scripts/test-professor-account-memory.cjs [--replay].
// Memory and checkout are intercepted. Saved responses never initiate paid calls.
const path = require("node:path");
const { chromium } = require("playwright"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const { bundle, css, memoryEndpoint } = require("./test-professor-account-ui.cjs");
const dir = ".cache/coach-eval/",
  read = (n) => JSON.parse(fs.readFileSync(dir + n + ".json", "utf8"));
async function until(check, label, ms = 4500) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw Error("Timed out waiting for " + label);
}
const inventory = Object.values(read("checked-shop").inventory)
  .filter((c) => c.cartEligible && c.quantity >= 1 && c.scryfallId && c.shelfCopies?.length === 1)
  .slice(0, 3);
const cards = inventory.map((c, i) => ({
  displayName: c.name,
  id: "row-" + i,
  scryfallId: c.scryfallId,
  quantity: 1,
  status: "owned",
  createdAt: "2026-01-01",
  category: "magic",
  colors: ["U"],
  colorIdentity: ["U"],
  setName: c.setName,
  cardNumber: c.collectorNumber,
}));
const shopResults = {
  source: "shop",
  shown: 3,
  rows: inventory.map((c) => ({
    name: c.name,
    id: c.scryfallId,
    inventoryItemId: c.inventoryItemId,
    price: c.listPrice,
    finish: c.finish,
    condition: c.condition,
    setName: c.setName,
    number: c.collectorNumber,
  })),
};
const full = (reply, ...tools) => ({ mode: "model", reply, tools });
const credit = full("Checking credit.", { type: "credit", cards: [] });
const search = {
  ...full("These are the matches.", { type: "search", name: "blue", cards: [] }),
  patch: {
    game: "magic",
    q: "",
    cardType: "all",
    colorMode: "including",
    selectedColors: ["U"],
    colorCount: "all",
  },
};
const review = full("Review your choice.", { type: "resultCart", cards: ["2"], quantity: 1 });
const sample = (content = "Initial turn") => ({
  messages: [
    { role: "user", content },
    { role: "assistant", content: "Example answer" },
  ],
});
const chrome = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
async function main() {
  const browser = await chromium.launch({
    headless: true,
    ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}),
  });
  let child,
    seq = 0,
    waiting = new Map();
  const rpc = (action, payload, group = 0) =>
    new Promise((resolve) => {
      const id = ++seq;
      waiting.set(id, resolve);
      child.send({ id, action, payload, group });
    });
  let memory;
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 840 },
      serviceWorkers: "block",
    });
    const requests = [],
      errors = [];
    let current,
      delay,
      blocked = 0;
    async function setup() {
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      page.on("pageerror", (e) => errors.push(e.message.slice(0, 110)));
      await page.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url()),
          p = url.pathname;
        if (req.resourceType() === "image") return route.abort();
        if (url.hostname !== "fixture.invalid") {
          errors.push("external HTTP");
          return route.abort();
        }
        if (p === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><html><body></body></html>",
          });
        const send = (json, status = 200) => route.fulfill({ json, status });
        const payload = req.postDataJSON(),
          slug = p.split("/")[3];
        if (p.endsWith("/coach")) {
          requests.push(payload);
          if (payload.messages.at(-1)?.content==="stale question") memory.actor="other";
          if (payload.memoryScope !== memory.local(slug).scope) {
            blocked++;
            return send({ error: "Changed account" }, 409);
          }
          const response = current;
          if (delay) await delay;
          return send(response);
        }
        if (p.endsWith("/trade-credit")) return send({ balance: { balance: 123.45 } });
        if (p.endsWith("/collection")) return send({ cards });
        if (p.endsWith("/inventory-match"))
          return send({ inventoryByName: Object.fromEntries(inventory.map((c) => [c.name, c])) });
        if (p.endsWith("/artwork") || p.endsWith("/around")) {
          const { json, status } = await rpc(p.endsWith("/artwork") ? "artwork" : "around", payload);
          return send(json, status);
        }
        errors.push("unexpected " + p.split("/").at(-1));
        return route.abort();
      });
      if (!memory) memory = await memoryEndpoint(page);
      else await memoryEndpoint(page, memory);
      return page;
    }
    async function load(page, props, hard = false) {
      if (hard || page.url() === "about:blank") {
        await page.goto("https://fixture.invalid/");
        await page.addScriptTag({ content: bundle });
        await page.addStyleTag({ content: css.join("\n") });
      }
      await page.evaluate(
        ({ actor, props }) => {
          window.testActor = actor;
          window.mount(props);
        },
        { actor: memory.actor, props },
      );
      await page.getByRole("textbox").first().waitFor();
    }
    async function mount(page, props, hard = false) {
      await load(page, props, hard);
      await until(() => page.getByRole("textbox").first().isEnabled(), "memory hydration");
    }
    async function ask(page, q, out) {
      current = out;
      const input = page.getByRole("textbox").first(),
        n = requests.length;
      await input.fill(q);
      await input.press("Enter");
      await until(() => requests.length > n, "coach request");
      await until(() => input.isEnabled(), "answer");
      return requests.at(-1);
    }
    const page = await setup();
    const slug = "memory-ordinary",
      store = memory.local(slug);
    const props = { slug };
    store.memory = {
      messages: Array.from({ length: 12 }, (_, i) => ({
        role: i % 2 ? "assistant" : "user",
        content: "earlier " + i,
      })),
      notes: ["I prefer blue decks"],
    };
    let release;
    const slow = new Promise((r) => {
      release = r;
    });
    memory.beforeGet = () => slow;
    await load(page, props);
    assert(await page.getByRole("textbox").first().isDisabled());
    assert.equal(requests.length, 0);
    memory.beforeGet = null;
    release();
    await until(() => page.getByRole("textbox").first().isEnabled(), "delayed hydration");
    const sent = await ask(page, "Check my credit.", credit);
    assert.equal(sent.messages.length, 11);
    assert.equal(sent.messages[0].content, "earlier 2");
    assert.deepEqual(sent.earlier,[{role:"user",content:"earlier 0"},{role:"assistant",content:"earlier 1"}]);
    assert.equal(sent.memoryScope, store.scope);
    assert(sent.memoryNotes.includes("I prefer blue decks"));
    await until(() => store.memory?.messages.at(-1).content === credit.reply, "credit turn");
    assert(!JSON.stringify(store.memory).includes("123.45"));
    const before = JSON.stringify(store.memory.messages);
    await ask(page, "Failed request", { mode: "local", reply: "Service unavailable." });
    assert.equal(JSON.stringify(store.memory.messages), before);
    await ask(page, "Show blue cards.", search);
    await mount(page, { ...props, shopResults });
    await until(
      () => store.memory?.results?.rows?.[1]?.id === inventory[1].scryfallId,
      "shop search persisted before next prompt",
    );
    await page.evaluate(() => window.unmount());
    await page.getByRole("textbox").first().waitFor({ state: "detached" });
    await mount(page, { ...props, cards });
    const recall = await ask(page, "What about #2?", review);
    assert.equal(recall.recentResults?.titles[1], inventory[1].name);
    await page.getByRole("region", { name: "Review selected printings" }).waitFor();
    await until(() => store.memory?.results?.last?.positions?.[0] === "2", "result positions");
    await ask(page, "Find blue in my binder.", search);
    await until(() => store.memory?.results?.source === "binder", "binder result");
    await mount(page, props, true);
    const restored = await ask(page, "Show the second one.", review);
    assert.equal(restored.recentResults.source, "binder");
    assert.equal(restored.recentResults.titles[1], inventory[1].name);
    await page.getByRole("region", { name: "Review selected printings" }).waitFor();
    await until(() => store.memory?.results?.last?.positions?.[0] === "2", "last binder action");
    assert.equal(await page.evaluate(() => localStorage.getItem("cs9k-cart:memory-ordinary")), null);
    console.log(
      "PASS delayed hydration, 10-message window, notes, credit privacy, failed-turn rejection, normal search across binder/shop remount and reload",
    );
    const second = await setup();
    await mount(second, { ...props, cards });
    async function forget(p) {
      const button = p.getByRole("button", { name: /forget|clear memory|clear conversation/i }).first();
      if (!(await button.isVisible())) {
        const expander = p
          .locator("summary")
          .filter({ hasText: /memory|history|conversation/i })
          .first();
        if (await expander.isVisible()) await expander.click();
      }
      p.once("dialog", (dialog) => dialog.accept());
      await button.click();
      const yes = p.getByRole("button", { name: /confirm|yes|forget now/i }).first();
      if (await yes.isVisible()) await yes.click();
    }
    await forget(second);
    await until(() => store.memory === null, "forget response");
    await until(
      async () => !(await page.getByRole("region", { name: "Review selected printings" }).count()),
      "other tab clears previous action",
    );
    assert(!(await page.locator("body").textContent()).includes("Show the second one."));
    const cleared = await ask(page, "After clear", full("New beginning"));
    assert.equal(cleared.messages.length, 1);
    assert(!cleared.recentResults);
    assert(!cleared.memoryNotes?.length);
    await until(() => store.memory?.messages.length === 2, "fresh session");
    console.log("PASS clear removes history, notes, proposed actions and positions in both tabs");
    await second.close();
    memory.local(slug,"other").memory = sample("Other account only");
    await ask(page, "stale question", full("This should never run"));
    assert.equal(blocked, 1);
    await mount(page, props, true);
    const other = await ask(page, "new question", full("Other answer"));
    assert.equal(other.messages[0].content, "Other account only");
    assert(!JSON.stringify(other).includes("After clear"));
    assert(!other.recentResults);
    await until(
      () => memory.local(slug).memory.messages.at(-1).content === "Other answer",
      "new account answer",
    );
    memory.actor = "fresh";
    await mount(page, props);
    await until(
      async () => !(await page.locator("body").textContent()).includes("Other answer"),
      "previous account hidden after client switch",
    );
    const clean = await ask(page, "Same store, new customer", full("Switched."));
    assert.equal(clean.messages.length, 1);
    assert.equal(clean.memoryScope, memory.local(slug).scope);
    assert.equal(blocked, 1);
    await mount(page, { slug: "other-store" });
    const isolated = await ask(page, "Fresh store", full("Another store"));
    assert.equal(isolated.messages.length, 1);
    assert(!isolated.recentResults);
    let resume;
    delay = new Promise((resolve) => {
      resume = resolve;
    });
    const pending = requests.length;
    current = full("Delayed account response", { type: "binder", scope: "named", cards: ["Sol Ring"] });
    const input = page.getByRole("textbox").first();
    await input.fill("Slow request");
    await input.press("Enter");
    await until(() => requests.length > pending, "pending question");
    memory.actor = "fixture";
    await mount(page, props);
    resume();
    delay = null;
    const safe = await ask(page, "Check again", full("Clean session"));
    assert(!JSON.stringify(safe).includes("Delayed account response"));
    assert.equal(await page.getByRole("button", { name: /add to binder/i }).count(), 0);
    memory.actor = "guest";
    await load(page, props, true);
    await page.waitForTimeout(250);
    const guestText = await page.locator("body").textContent();
    assert(
      !guestText.includes("Clean session") &&
        !guestText.includes("earlier") &&
        !guestText.includes("Other account"),
    );
    assert(!memory.calls.some((c) => c.actor === "guest" && c.method !== "GET"));
    memory.actor = "fixture";
    console.log(
      "PASS 409 scope mismatch, account and store isolation, hidden guest history and delayed request guard",
    );
    if (process.argv.includes("--replay")) {
      child = require("node:child_process").fork(
        path.resolve("scripts/test-professor-account-dialogs.cjs"),
        ["--worker"],
        { stdio: ["ignore", "inherit", "inherit", "ipc"] },
      );
      await new Promise((resolve, reject) => {
        child.on("message", (m) => {
          if (!m.id) resolve();
          else {
            waiting.get(m.id)?.(m);
            waiting.delete(m.id);
          }
        });
        child.on("exit", () => reject(Error("worker failed")));
      });
      const artSwitch = read("dialogs/v8-2")[0];
      const switchProps = { slug: "switch-art", shopResults };
      await mount(page, switchProps, true);
      await ask(page, "Blue cards", search);
      await until(
        () => memory.local(switchProps.slug).memory?.results?.source === "shop",
        "ordinary shop tiles",
      );
      await ask(page, artSwitch.q, artSwitch.out);
      await until(
        () => memory.local(switchProps.slug).memory?.results?.tag === "dog",
        "artwork replaces ordinary search",
      );
      const artSource = memory.local(switchProps.slug).memory.results;
      assert.equal(artSource.source, "binder");
      assert.equal(artSource.shown, 2);
      await mount(page, {
        ...switchProps,
        shopResults: { ...shopResults, rows: [...shopResults.rows].reverse() },
      });
      const artOnly = await ask(page, "The second?", full("Second result."));
      assert.equal(artOnly.recentResults.subject, "dog");
      assert.equal(artOnly.recentResults.source, "binder");
      assert.equal(artOnly.recentResults.titles[1], artSource.rows[1].name);
      console.log("PASS ordinary shop page refresh cannot overwrite newer binder artwork");
      const stats = { turns: 0, bridgedDeckTurns: 0, artwork: 0, drafts: 0, cart: 0 };
      for (const key of ["v8-1", "v8-2"]) {
        const flow = read("dialogs/" + key);
        const active = memory.local(key);
        for (const [i, { surface, q, out, memory: results }] of flow.entries()) {
          assert.equal(out.mode, "model");
          if (surface !== "shop" && surface !== "binder") {
            const messages = active.memory.messages;
            active.memory = {
              messages: [
                ...messages,
                { role: "user", content: q },
                { role: "assistant", content: out.reply },
              ],
              results,
            };
            active.revision++;
            stats.bridgedDeckTurns++;
            continue;
          }
          await mount(
            page,
            {
              slug: key,
              ...(surface === "binder"
                ? {
                    cards: read("paired")[0].cards.map((r, i) => ({
                      ...r,
                      id: "real" + i,
                      createdAt: "2025-01-01",
                    })),
                  }
                : {}),
            },
            true,
          );
          const prev = active.memory;
          const req = await ask(page, q, out);
          if (i > 0) {
            assert(req.messages.some((m) => m.content.includes(flow[i - 1].q)));
            assert.equal(req.recentResults?.titles[1], prev.results.rows[1].name);
          }
          for (const t of out.tools ?? []) {
            if (t.type === "artwork") {
              await page.getByRole("region", { name: "Artwork matches" }).waitFor();
              await until(() => active.memory?.results?.tag === t.name, "artwork persistence");
              stats.artwork++;
            }
            if (t.type === "resultBuild") {
              const region = page.getByRole("region", { name: "Build around results" });
              await region.getByText(/Review 100 cards/).waitFor({ timeout: 50000 });
              for (const n of t.cards)
                assert((await region.textContent()).includes(prev.results.rows[Number(n) - 1].name));
              stats.drafts++;
            }
            if (t.type === "resultCart") {
              const region = page.getByRole("region", { name: "Review selected printings" });
              await region.waitFor();
              assert((await region.textContent()).includes(prev.results.rows[1].name));
              stats.cart++;
            }
          }
          await until(() => active.memory?.messages.at(-1).content === out.reply, "replayed turn persisted");
          stats.turns++;
        }
      }
      console.log("PASS saved live account responses across reloads and simulated deck transitions", stats);
    }
    assert.deepEqual(errors, []);
  } finally {
    if (child) child.kill();
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e.stack.slice(0, 530));
  process.exitCode = 1;
});
