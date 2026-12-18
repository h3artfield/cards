// From web with the isolated card-studio demo listening on 127.0.0.1:18309,
// run node scripts/test-professor-deck-memory.cjs. This replays the saved v8
// model conversations. All memory reads/writes and account replies are mocked.
// Only local sample deck rendering and draft previews reach the dev server.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const origin = "http://127.0.0.1:18309";
const load = (n) => JSON.parse(fs.readFileSync(".cache/coach-eval/dialogs/v8-" + n + ".json", "utf8"));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const note = "I value resilience over speed.";
async function scenario(browser, n) {
  const p = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1280, height: 820 } });
  try {
    const records = load(n),
      entry = records.findIndex((x) => x.surface === "deck");
    assert(entry > 0 && records.slice(0, entry).every((x) => x.out.mode === "model"));
    let memory = {
      notes: [note],
      messages: records.slice(0, entry).flatMap((x) => [
        { role: "user", content: x.q },
        { role: "assistant", content: x.out.reply },
      ]),
      results: { ...records[entry - 1].memory, snapshot: true },
    };
    let scope = "a".repeat(43),
      revision = 5,
      gets = 0,
      deletes = 0,
      puts = 0,
      calls = 0,
      drafts = 0,
      delay = true;
    const page = (i) => origin + "/lab-full-shelf-" + i;
    const input = p.locator(".vd-ask input[type=text]").first();
    const local = p.locator(".deck-answer");
    const errors = [];
    const requests = [];
    let expected,
      ephemeral = false;
    let blockDelete, releaseReply;
    let release;
    const gate = new Promise((r) => (release = r));
    const waitFor = async (pred, why) => {
      for (let i = 0; i < 200; i++) {
        if (errors.length) throw Error(errors[0]);
        if (pred()) return;
        await pause(50);
      }
      throw Error("Timed out waiting for " + why);
    };
    p.setDefaultTimeout(30000);
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 170)));
    p.on("dialog", async (d) => d.accept());
    await p.route("**/*", async (r) => {
      const req = r.request(),
        u = new URL(req.url()),
        path = u.pathname;
      try {
        if (u.origin !== origin) return r.abort();
        if (path.endsWith("/professor/memory")) {
          if (req.method() === "GET") {
            gets++;
            if (ephemeral) return r.fulfill({ status: 503, json: { error: "Memory unavailable." } });
            if (delay) await gate;
          } else {
            assert(!ephemeral, "No remote writes in page-only mode");
            const b = req.postDataJSON();
            assert.equal(b.scope, scope);
            assert.equal(b.revision, revision);
            if (req.method() === "DELETE") {
              deletes++;
              if (blockDelete) await blockDelete;
              memory = null;
            } else {
              assert.equal(req.method(), "PUT");
              puts++;
              memory = b.memory;
            }
            revision++;
          }
          return r.fulfill({ json: { scope, memory, revision } });
        }
        if (path.endsWith("/professor/coach")) {
          calls++;
          const body = req.postDataJSON();
          requests.push(body);
          assert(expected, "Reload replayed a tool");
          assert.equal(body.memoryScope, scope);
          const shared = memory?.messages.slice(-10) ?? [];
          assert.deepEqual(body.messages.slice(0, -1), shared);
          assert.equal(body.messages.at(-1).content, expected.q);
          assert.equal(body.sharedHistoryCount, shared.length);
          assert.deepEqual(body.memoryNotes ?? [], memory?.notes ?? []);
          if (memory?.results) {
            assert.deepEqual(body.recentResults?.remembered, memory.results.remembered);
            assert.equal(body.recentResults?.subject, memory.results.tag);
            assert.equal(body.recentResults?.source, memory.results.source);
            assert.equal(body.recentResults?.count, memory.results.rows.length);
            assert(!JSON.stringify(body.recentResults).includes("inventoryItemId"));
          } else assert.equal(body.recentResults, undefined);
          if (expected.conflict) {
            scope = "b".repeat(43);
            revision = 1;
            memory = null;
            return r.fulfill({
              status: 409,
              json: { memoryChanged: true, error: "Your account changed. Refresh the conversation." },
            });
          }
          const response = expected;
          if (response.defer) await response.defer;
          return r.fulfill({ status: response.status ?? 200, json: response.out }).catch((error) => {
            if (!response.defer) throw error;
          });
        }
        if (path.endsWith("/deck-editor/around")) {
          const b = req.postDataJSON();
          assert(!b.save);
          assert.equal(b.picks.length, 1);
          assert.equal(b.picks[0].id, memory.results.rows[1].id);
          drafts++;
          return r.continue();
        }
        if (path.endsWith("/trade-credit")) return r.fulfill({ json: { balance: { balance: 17.13 } } });
        if (path.startsWith("/api/")) return r.abort();
        return r.continue();
      } catch (e) {
        errors.push(e.message.slice(0, 270));
        await r.abort().catch(() => {});
      }
    });
    const open = async (i, reload = false) => {
      const count = gets,
        asked = calls,
        previews = drafts;
      console.log("Loading deck", i, reload ? "reload" : "");
      if (reload) await p.reload({ waitUntil: "domcontentloaded" });
      else await p.goto(page(i), { waitUntil: "domcontentloaded" });
      await waitFor(() => gets > count, "conversation read");
      if (delay) {
        await p.getByText("Loading your Professor conversation…").first().waitFor();
        assert(await input.isDisabled());
        delay = false;
        release();
      }
      await p.locator(".vd-ask input[type=text]:enabled:visible").first().waitFor();
      await p.waitForLoadState("load");
      assert.equal(calls, asked);
      assert.equal(drafts, previews);
      if (memory) assert((await p.locator(".pa-memory").innerText()).includes("Professor memory"));
      assert.equal(await local.count(), 0);
      assert.equal(await p.locator("dialog[open]").count(), 0);
    };
    const ask = async (record) => {
      expected = record;
      const before = calls;
      await input.fill(record.q);
      await input.press("Enter");
      await waitFor(() => calls > before, "coach request");
      console.log("Asked", n, before + 1);
      if (!record.defer && !record.conflict) await local.filter({ hasText: record.q }).first().waitFor();
      assert.equal(calls, before + 1);
      if (!record.defer) expected = undefined;
    };
    await open(0);
    const deckTurns = records.filter((x) => x.surface === "deck");
    for (const [idx, record] of deckTurns.entries()) {
      assert.equal(record.out.mode, "model");
      const count = memory.messages.length;
      await ask(record);
      await waitFor(() => memory?.messages.length === count + 2, "saving successful model response");
      const last = memory.messages.slice(-2);
      assert.equal(last[1].content, record.out.reply);
      assert.equal(last[0].content, "[Deck · " + requests.at(-1).sampleCommander.name + "] " + record.q);
      assert(!JSON.stringify(memory.messages).includes("17.13"));
      if (record.out.tools?.some((t) => t.type === "resultBuild")) {
        const gallery = local.locator(".pa-gallery");
        await gallery.locator("summary").waitFor({ timeout: 60000 });
        assert.equal(await gallery.locator(".pa-favorites button").count(), 1);
        assert.equal(await gallery.locator(".pa-go").count(), 0);
        assert.deepEqual(memory.results.last?.positions, ["2"]);
      }
      if (idx < deckTurns.length - 1) await open(idx ? 1 : 0, !idx);
    }
    assert.equal(requests[0].deckId, "test-0");
    if (n === 1) assert.equal(requests.at(-1).deckId, "test-1");
    console.log(
      "PASS",
      n,
      "restored",
      records[entry - 1].memory.source,
      "across",
      gets,
      "loads",
      calls,
      "deck turns",
      drafts,
      "preview requests",
    );
    if (n === 1) {
      const committed = JSON.stringify(memory);
      await open(1, true);
      const failure = {
        q: "Test an unavailable answer",
        out: { mode: "local", reply: "AI unavailable. Please retry." },
      };
      await ask(failure);
      assert.equal(JSON.stringify(memory), committed);
      await ask({ q: "Test a connection failure", status: 503, out: { error: "Temporary error." } });
      assert.equal(JSON.stringify(memory), committed);
      await p.getByRole("button", { name: "Report", exact: true }).first().click();
      const report = p
        .getByRole("button", { name: /current list with OpenAI|Refresh written review/ })
        .first();
      await report.waitFor();
      const pending = {
        q: "What was the card again?",
        out: deckTurns[1].out,
        defer: new Promise((done) => (releaseReply = done)),
      };
      await ask(pending);
      await input.fill("Unsent question stays in place");
      let allowForget;
      blockDelete = new Promise((done) => (allowForget = done));
      const putsBefore = puts;
      const forget = p.getByRole("button", { name: "Clear memory", exact: true }).first();
      if (!(await forget.isVisible())) await p.locator(".vd-ask details summary").first().click();
      await forget.click();
      await p.getByRole("button", { name: "Confirm clear", exact: true }).click();
      await waitFor(() => deletes === 1, "forget");
      releaseReply();
      await pause(200);
      allowForget();
      expected = undefined;
      await waitFor(() => memory === null, "memory delete");
      await p.locator(".rt-working").waitFor({ state: "detached" });
      await p.locator(".vd-ask input[type=text]:enabled:visible").first().waitFor();
      assert.equal(puts, putsBefore);
      await local.waitFor({ state: "detached" });
      assert.equal(await input.inputValue(), "Unsent question stays in place");
      assert.equal(await p.locator(".dr-history").count(), 0);
      assert(await report.isVisible());
      const reads = gets;
      await ask({ q: "Check a changed account", conflict: true });
      await waitFor(() => gets > reads, "fresh scope after conflict");
      await waitFor(() => !memory, "scope conflict");
      await p.locator(".rt-working").waitFor({ state: "detached" });
      assert.equal(await local.count(), 0);
      console.log(
        "PASS transient failures, forget, preserved unsent question and report workspace, account conflict",
      );
    }
    if (n === 1) {
      ephemeral = true;
      scope = undefined;
      memory = null;
      await open(1, true);
      const before = puts;
      await ask(deckTurns[0]);
      memory = {
        messages: [
          {
            role: "user",
            content: "[Deck · " + requests.at(-1).sampleCommander.name + "] " + deckTurns[0].q,
          },
          { role: "assistant", content: deckTurns[0].out.reply },
        ],
      };
      await ask(deckTurns[1]);
      assert.equal(before, puts);
      console.log("PASS page-only memory when persistence is unavailable");
    }
    assert.deepEqual(errors, []);
    assert(puts >= deckTurns.length);
  } finally {
    await p.close();
  }
}
(async () => {
  const b = await chromium.launch({ headless: true });
  try {
    for (const n of [1, 2]) await scenario(b, n);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 450), e.stack.split("\n").slice(-2));
  process.exitCode = 1;
});
