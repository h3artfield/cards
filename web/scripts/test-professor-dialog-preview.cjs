// Replay recorded OpenAI turns against a local sample shop. Real artwork
// snapshots from the recording, no external network, checkout or saved decks.
// Run from web, node scripts/test-professor-dialog-preview.cjs [dialog number].
const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const origin = "http://127.0.0.1:18309";
const id = Number(process.argv[2] ?? 17);
const records = JSON.parse(
  fs.readFileSync(".cache/coach-eval/dialogs/" + (process.argv[3] ?? "") + id + ".json"),
);
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const p = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1280, height: 800 } });
    p.setDefaultTimeout(55000);
    let step = 0,
      previous,
      forced = false;
    const errors = [];
    p.on("response", (r) => {
      if (r.url().endsWith("/deck-editor/around")) console.log("Draft status", r.status());
    });
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 110)));
    await p.route("**/*", async (r) => {
      const req = r.request(),
        u = new URL(req.url());
      if (u.origin !== origin) return r.abort();
      if (u.pathname.endsWith("/professor/coach")) {
        const record = records[step++],
          body = req.postDataJSON();
        assert.equal(body.messages.at(-1).content, record.q);
        if (previous) {
          assert.equal(body.recentResults.subject, previous.tag);
          assert.equal(body.recentResults.count, previous.rows.length);
          if (previous.remembered?.length)
            assert.deepEqual(body.recentResults.remembered, previous.remembered);
          if (id === 15 && step === 4) assert.deepEqual(body.recentResults.last?.positions, ["all"]);
          assert(!JSON.stringify(body.recentResults).includes("inventoryItemId"));
        }
        previous = record.memory;
        return r.fulfill({ json: record.out });
      }
      if (u.pathname.endsWith("/professor/artwork")) {
        const tag = req.postDataJSON().tag;
        assert.equal(tag, previous.tag);
        return r.fulfill({
          json: {
            tag,
            shop: previous.rows,
            snapshot: true,
            binder: null,
            catalog: [],
            total: previous.rows.length,
            unresolved: { shop: 0, binder: 0 },
          },
        });
      }
      if (u.pathname.endsWith("/deck-editor/around")) {
        const body = req.postDataJSON();
        assert(!body.save);
        if (id === 17 && !forced && body.name) {
          forced = true;
          return r.fulfill({ status: 503, json: { error: "Temporary catalog outage." } });
        }
        return r.continue();
      }
      if (u.pathname.endsWith("/trade-credit")) return r.fulfill({ json: { balance: { balance: 0 } } });
      if (req.method() !== "GET" && u.pathname.startsWith("/api/")) return r.abort();
      return r.continue();
    });
    await p.goto(origin + "/lab-full-shelf-0", { waitUntil: "load" });
    for (const { q, out, memory } of records) {
      assert.equal(out.mode, "model");
      const input = p.locator(".vd-ask input:visible:enabled").first();
      await input.fill(q);
      await input.press("Enter");
      const answer = p.locator(".deck-answer").filter({ hasText: q }).first();
      await answer.waitFor();
      const tool = out.tools?.[0],
        gallery = answer.locator(".pa-gallery");
      if (tool?.type === "artwork") await gallery.locator("article").first().waitFor();
      if (tool?.type === "resultBuild") {
        if (id === 17 && step === 2) {
          await gallery
            .getByRole("button", { name: "Retry preview" })
            .click({ timeout: 18000 })
            .catch(async (e) => {
              console.log("Retry state", (await p.locator("body").innerText()).slice(0, 460));
              throw e;
            });
          assert.equal(await gallery.locator(".pa-favorites button").count(), 2);
        }
        if (id === 15 && step === 3) {
          const all = gallery.getByRole("button", { name: "All matches · 19" }),
            shown = gallery.getByRole("button", { name: "Shown · 8" });
          await all.waitFor();
          assert.equal(await all.getAttribute("aria-pressed"), "true");
          assert.equal(await gallery.locator(".pa-favorites button").count(), 17);
          await shown.click();
          assert.equal(await shown.getAttribute("aria-pressed"), "true");
          assert.equal(await gallery.locator(".pa-favorites button").count(), 8);
          await all.click();
          assert.equal(await gallery.locator(".pa-favorites button").count(), 17);
        }
        const summary = gallery.locator("summary");
        await summary.waitFor();
        await summary.click();
        const list = await gallery.locator(".pa-decklist").innerText();
        const count = list.split(/\n/).reduce((n, c) => n + (Number.parseInt(c, 10) || 0), 0);
        assert.equal(count, 100);
        if (tool.name) assert.equal(await gallery.locator("select").first().inputValue(), tool.name);
        assert.match(await gallery.innerText(), /How the picks fit/);
        assert.equal(await gallery.getByRole("button", { name: /Save as a new deck/ }).count(), 0);
        await p.setViewportSize({ width: 390, height: 820 });
        assert(await gallery.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        await p.setViewportSize({ width: 1280, height: 800 });
      }
      if (tool?.type === "resultCart") {
        const chosen = memory.rows[Number(tool.cards[0]) - 1];
        const add = gallery.getByRole("button", { name: /Add to cart/ });
        await add.waitFor();
        assert((await gallery.innerText()).includes(chosen.printedTitle || chosen.name));
        await add.click();
        await gallery.getByText("Added to cart.", { exact: false }).waitFor();
      }
      console.log("PASS", id, step, tool?.type ?? "answer");
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 420));
  process.exitCode = 1;
});
