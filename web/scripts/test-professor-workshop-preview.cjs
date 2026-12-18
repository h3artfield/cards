// Run against the local card-studio demo at 127.0.0.1:18309.
// Simulates verified OpenAI action payloads. Uses the sample shop, never a signed-in customer session.
const assert = require("node:assert/strict"),
  { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ headless: true });
  try {
    const origin = "http://127.0.0.1:18309",
      p = await b.newPage({ serviceWorkers: "block", viewport: { width: 1300, height: 880 } });
    let actions = [],
      calls = 0;
    p.setDefaultTimeout(35000);
    const evidence = [];

    await p.route("**/*", (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== origin) return r.abort();
      if (url.pathname.endsWith("/professor/coach")) {
        calls++;
        evidence.push(r.request().postDataJSON().proposals);
        return r.fulfill({ json: { reply: "Review requested changes.", mode: "model", tools: actions } });
      }
      return r.continue();
    });
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message.slice(0, 140));
      console.error(e.message.slice(0, 140));
    });
    p.on("request", (r) => {
      if (r.isNavigationRequest()) console.log("Page", r.url().slice(0, 90));
    });
    const click = async (name) => await p.getByRole("button", { name, exact: true }).first().click();
    const ask = async (tools, needsReview = true) => {
      actions = tools;
      const before = calls;
      const input = p.locator(".vd-ask input").first();
      await input.fill("Review these actions " + before);
      await input.press("Enter");
      await p
        .locator(".deck-answer")
        .filter({ hasText: "Review these actions " + before })
        .waitFor();
      assert.equal(calls, before + 1);
      const buttons = p.locator(".deck-answer button");
      if (!needsReview) {
        assert.equal(await buttons.count(), 0);
        return;
      }
      assert.equal(await buttons.count(), 1);
      await buttons.first().click();
    };
    await p.goto(origin + "/lab-full-shelf-0", { waitUntil: "domcontentloaded" });
    await p.locator(".vd-ask input:enabled").first().waitFor();
    await p.waitForLoadState("load");
    await ask([
      { type: "swap", cards: ["Rapacious Dragon", "Garruk's Uprising"] },
      { type: "swap", cards: ["Ponder", "Elemental Bond"] },
    ]);
    await p.getByRole("button", { name: "Apply 2 swaps" }).waitFor();
    const listed = await p.locator(".pw-list").last().locator("button b").allInnerTexts();
    assert.equal(evidence[0].length, 5);
    assert.deepEqual(
      evidence[0].map((x) => x.out + " → " + x.in),
      listed.slice(0, 5),
    );
    assert(evidence[0].every((x) => x.reason?.trim()));
    await click("Apply 2 swaps");

    const n = async (name) => p.getByRole("button", { name: "Inspect " + name, exact: true }).count();
    await p
      .getByRole("button", { name: "Inspect Elemental Bond", exact: true })
      .waitFor({ timeout: 12000 })
      .catch(async (e) => {
        console.log("State after apply", (await p.locator("body").innerText()).slice(0, 720));
        throw e;
      });
    assert.equal(await n("Ponder"), 0);
    assert.equal(await n("Garruk's Uprising"), 1);
    assert.equal(await n("Rapacious Dragon"), 0);
    await click("↶ Undo");
    await p.getByRole("button", { name: "Inspect Ponder", exact: true }).waitFor();
    assert.equal(await n("Elemental Bond"), 0);
    assert.equal(await n("Garruk's Uprising"), 0);
    assert.equal(await n("Rapacious Dragon"), 1);
    console.log("PASS two swaps and undo");
    assert(evidence.every((info) => Array.isArray(info) && info.length <= 5));
    console.log("Proposal count", evidence[0].length);
    await ask([{ type: "inspect", scope: "named", cards: ["Goblin Guide", "Sol Ring"] }], false);
    const read = await p.locator(".deck-answer").innerText();
    assert.match(read, /Goblin Guide ·/);
    assert.match(read, /Sol Ring ·/);
    assert.match(read, /Demo set/);
    const missing = { type: "hold", scope: "deck", cards: [], missing: true };
    await ask([missing]);
    const pickup = p.locator("dialog[open]");
    assert.equal(await pickup.locator("input[type=checkbox]").isChecked(), true);
    await click("Close preview");
    await ask([
      missing,
      { type: "cart", scope: "named", cards: ["Goblin Guide"], quantity: 1, maxSubtotal: 0 },
    ]);
    assert.match(await pickup.innerText(), /Goblin Guide/);
    assert.equal(await pickup.locator("button.db-buy").isEnabled(), false);
    await click("Close preview");
    console.log("PASS named off-deck inspection and whole deck hold plus capped extras");
    const a = { type: "cart", scope: "named", cards: ["Sol Ring"], quantity: 2, maxSubtotal: 1 };
    const c = { type: "hold", scope: "named", cards: ["Dragon Tempest"], quantity: 1, maxSubtotal: 8 };
    await ask([a, c]);
    let dialog = p.locator("dialog[open]");
    assert.equal(await dialog.getByRole("button", { name: /Add 3 to cart/ }).isEnabled(), false);
    await click("Close preview");
    await ask([{ ...a, maxSubtotal: 8 }, c]);
    assert.equal(await dialog.getByRole("button", { name: /Add 3 to cart/ }).isEnabled(), true);
    await dialog.getByRole("button", { name: /Add 3 to cart/ }).click();
    await p.getByText("Added 3 copies to the cart.", { exact: false }).first().waitFor();
    await ask([{ ...a, maxSubtotal: 8 }, c]);
    assert.match(await dialog.innerText(), /3 already in cart/);
    await click("Close preview");
    console.log("PASS combined cart cap/add and no duplicate cart");
    await ask([
      { ...a, type: "binder", maxSubtotal: undefined },
      { ...c, type: "binder", maxSubtotal: undefined },
    ]);
    assert.equal(await dialog.getByRole("button", { name: /Add 3 to collection/ }).isEnabled(), true);
    await click("Add 3 to collection");
    await p.getByText("Added 3 copies. Collection updated.", { exact: false }).first().waitFor();
    await ask([
      { ...a, type: "removeBinder", maxSubtotal: undefined },
      { ...c, type: "removeBinder", maxSubtotal: undefined },
    ]);
    await click("Remove 3");
    await p.getByText("Removed 3 copies. Collection updated.", { exact: false }).first().waitFor();
    console.log("PASS mixed binder add and remove");
    await click("Report");
    await p
      .getByRole("button", { name: /current list with OpenAI|Refresh written review/ })
      .first()
      .click();
    await p.getByText("The written review is on the Report tab", { exact: false }).first().waitFor();
    await p
      .getByRole("button", { name: /Refresh written review/ })
      .first()
      .waitFor();
    console.log("PASS authored report refresh");
    await ask([{ type: "clone", cards: [], name: "Sky Twin" }]);
    await click("Create copy");
    await p.getByText("Preview draft · Sky Twin", { exact: false }).waitFor();
    await p.waitForLoadState("load");
    console.log("PASS clone");
    await ask([{ type: "create", cards: ["Krenko, Mob Boss"], name: "Test Goblins" }]);
    await p
      .getByText("Preview draft · Test Goblins", { exact: false })
      .waitFor({ timeout: 14000 })
      .catch(async (e) => {
        console.log("State after create", (await p.locator("body").innerText()).slice(0, 470));
        throw e;
      });
    console.log("PASS create");
    await ask([
      { type: "add", cards: ["Goblin King"] },
      { type: "add", cards: ["Goblin Chieftain"] },
    ]);
    await click("Apply 2 changes");
    await p.getByRole("button", { name: "Inspect Goblin Chieftain", exact: true }).waitFor();
    assert.equal(await n("Goblin King"), 1);
    console.log("PASS empty deck joined additions");
    assert.deepEqual(errors, []);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 400));
  process.exitCode = 1;
});
