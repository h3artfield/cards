// With the isolated local card-studio server running, from web:
// node scripts/test-professor-deck-pins.cjs
// Replay recorded action responses against real deck card snapshots.
// No model calls or authenticated sessions. Memory and binder edits are simulated.
const fs = require("fs"),
  assert = require("node:assert/strict"),
  { chromium } = require("playwright");
const read = (f) => JSON.parse(fs.readFileSync(f));
const root = ".cache/coach-eval/",
  dir = root + "complex-deck/";
const indices = read(".cache/complex-deck-index.json");
const data = read(".cache/local-playtests/lists.json");
const roster = read(root + "paired.json").flatMap((c) =>
  c.decks.filter((d) => d.savedId).map((d) => d.savedId),
);
const origin = "http://127.0.0.1:18309";
const draft = (id, deckId) => {
  const sample = data.find((c) => c.id === roster[indices[id - 1]]);
  const commander = sample.cards.find((c) => c.isCommander);
  const cards = sample.cards
    .filter((c) => !c.isCommander && !c.bench)
    .map((c) => ({
      name: c.name,
      cardKey: c.key,
      oracleId: c.oracleId,
      markerIds: [],
      board: "mainboard",
      copies: c.quantity,
      isLand: c.land,
    }));
  return {
    deck: {
      commander: {
        name: commander.name,
        oracleId: commander.oracleId,
        colorIdentity: id === 1 ? ["U"] : ["W"],
      },
      cards,
      deckName: "Isolated sample",
      deckId,
      revision: 1,
      markers: [],
      changeLog: [],
    },
    data: { cards: sample.cards, pool: sample.pool, pairs: sample.pairs, revision: 1 },
  };
};
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const p = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1260, height: 870 } });
    let owner = "a".repeat(43),
      revision = 0,
      memory = null,
      turn;
    const payloads = [],
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
    const routes = (r) => {
      const req = r.request(),
        url = new URL(req.url());
      if (url.origin !== origin) return r.abort();
      if (url.pathname.endsWith("/professor/coach")) {
        payloads.push(req.postDataJSON());
        return r.fulfill({ json: turn.out });
      }
      if (url.pathname.endsWith("/professor/memory")) {
        if (req.method() === "PUT") {
          memory = req.postDataJSON().memory;
          revision++;
        }
        return r.fulfill({ json: { scope: owner, memory, revision } });
      }
      if (url.pathname.startsWith("/api/") && url.pathname !== "/api/lab-card") return r.abort();
      return r.continue();
    };
    await p.route("**/*", routes);
    let example = draft(3, "oswald-a");
    await p.addInitScript((sample) => {
      if (!sessionStorage.getItem("previewDraft"))
        sessionStorage.setItem("previewDraft", JSON.stringify(sample));
    }, example);
    const input = p.locator(".vd-ask input:visible:enabled").first();
    const answer = p.locator(".deck-answer").first();
    await p.goto(origin + "/lab-full-draft", { waitUntil: "load" });
    await input.waitFor();
    async function open(sample, account = "a") {
      owner = account.repeat(43);
      memory = null;
      revision = 0;
      await p.evaluate((s) => sessionStorage.setItem("previewDraft", JSON.stringify(s)), sample);
      await p.reload({ waitUntil: "load" });
      await input.waitFor();
      assert.equal(await answer.count(), 0);
    }
    async function ask(item, locks, review) {
      turn = item;
      assert.equal(item.out.mode, "model");
      await input.fill(item.q);
      await input.press("Enter");
      await answer.filter({ hasText: item.q }).waitFor();
      assert.deepEqual(new Set(payloads.at(-1).locked), new Set(locks));
      if (review) await answer.getByRole("button", { name: review }).first().click();
    }
    const recorded = (id) =>
      read(
        dir +
          fs
            .readdirSync(dir)
            .filter((f) => f.endsWith("-" + id + ".json"))
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
            .at(-1),
      );
    const a = recorded(3),
      names = ["Ichor Wellspring", "Scrap Trawler"];
    await ask(a[0], []);
    await open(example);
    await ask(a[0], [], /Protect cards/);
    await answer.getByText(/Protected Ichor Wellspring/).waitFor();
    const state = await p.context().storageState();
    const saved = state.origins
      .flatMap((x) => x.localStorage)
      .filter((k) => k.name.startsWith("professor:pins:2:"));
    assert.equal(saved.length, 1);
    assert.match(saved[0].name, /^professor:pins:2:[0-9a-f]{64}$/);
    const confirmed = JSON.parse(saved[0].value);
    assert.deepEqual(
      new Set(confirmed.ids),
      new Set(example.deck.cards.filter((c) => names.includes(c.name)).map((c) => c.oracleId)),
    );
    assert(Math.abs(confirmed.until - Date.now() - 30 * 86400000) < 45000);
    const restart = await chromium.launch({ headless: true });
    try {
      const context = await restart.newContext({ serviceWorkers: "block", storageState: state });
      const restored = await context.newPage();
      await restored.route("**/*", routes);
      await restored.addInitScript(
        (sample) => sessionStorage.setItem("previewDraft", JSON.stringify(sample)),
        example,
      );
      await restored.goto(origin + "/lab-full-draft", { waitUntil: "load" });
      const resumed = restored.locator(".vd-ask input:visible:enabled").first();
      await resumed.waitFor();
      for (const name of names)
        await restored
          .getByRole("button", { name: "Inspect " + name + ", protected", exact: true })
          .waitFor();
      await restored.evaluate((k) => {
        const data = JSON.parse(localStorage.getItem(k));
        data.until = Date.now() - 1;
        localStorage.setItem(k, JSON.stringify(data));
      }, saved[0].name);
      await restored.reload({ waitUntil: "load" });
      await resumed.waitFor();
      for (const name of names)
        await restored.getByRole("button", { name: "Inspect " + name, exact: true }).waitFor();
      assert.equal(await restored.evaluate((k) => localStorage.getItem(k), saved[0].name), null);
      console.log("PASS separate browser restore from local storage, opaque identifiers and 30-day expiry");
    } finally {
      await restart.close();
    }
    await open(example);
    await ask(a[5], names, /Select cards/);
    await answer.getByText(/Selected 2 copies/).waitFor();
    await open(draft(3, "oswald-b"));
    await ask(a[3], []);
    await open(example, "b");
    await ask(a[3], []);
    await open(example);
    await ask(a[3], names);
    console.log("PASS unaccepted protection, accepted pins, reload, selection, deck/account isolation");
    const binder = read(root + "complex-binder/v3-4.json")[4];
    await ask(binder, names, /Review collection additions/);
    const dialog = p.locator("dialog[open]");
    assert.match(await dialog.innerText(), /Hare Apparent/);
    await dialog.getByRole("button", { name: "Add 1 to collection", exact: true }).click();
    await p.getByText("Added 1 copy. Collection updated.", { exact: false }).first().waitFor();
    console.log("PASS one exact out-of-deck collection addition");
    const b = recorded(1),
      talrand = draft(1, "talrand");
    await open(talrand);
    await ask(b[2], [], /Protect cards/);
    await open(talrand);
    await ask(b[4], ["Counterspell", "Murmuring Mystic"], /Preview 2 swaps/);
    await p.getByRole("button", { name: "Apply 2 swaps", exact: true }).click();
    for (const name of [
      "Flusterstorm",
      "Case of the Ransacked Lab",
      "Counterspell, protected",
      "Murmuring Mystic, protected",
    ])
      await p.getByRole("button", { name: "Inspect " + name, exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS two swaps together and both protections preserved");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 340), e.stack.split("\n").slice(-2));
  process.exitCode = 1;
});
