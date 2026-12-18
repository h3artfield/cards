// Run from web with node scripts/test-professor-shopping-estimates.cjs.
// Replay captured model turns in a local browser. No network or payment services.
async function run() {
  const [{ default: assert }, { default: fs }, { chromium }, { default: rig }] = await Promise.all([
    import("node:assert/strict"),
    import("node:fs"),
    import("playwright"),
    import("./test-professor-account-ui.cjs"),
  ]);
  const { bundle, css, memoryEndpoint } = rig;
  const turns = JSON.parse(fs.readFileSync(".cache/coach-eval/open-checkout/alpha-1.json", "utf8"));
  const estimates = turns
    .filter((t) => t.out.tools?.some((tool) => tool.type === "resultEstimate"))
    .slice(0, 3);
  assert.equal(estimates.length, 3, "Missing captured price estimates");

  const slug = "prize-basket";

  async function scenario(browser, width, deep=false) {
    const gallery=deep?JSON.parse(fs.readFileSync(".cache/coach-eval/open-checkout/deep-6.json","utf8"))[0].memory:turns[0].memory;
    const shelf=gallery.rows;
    const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: "block" });
    const errors = [],
      requests = [];
    let current,
      drift = false;
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (req.resourceType() === "image") return route.abort();
      if (url.hostname === "fixture.invalid") {
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!DOCTYPE html><html><body></body></html>",
          });
        if (url.pathname.endsWith("/coach")) {
          const question = req.postDataJSON();
          requests.push(question);
          return route.fulfill({ json: current.out });
        }
        if (url.pathname.endsWith("/artwork")) {
          const shop = drift ? shelf.filter((o) => o.name !== "Flow State") : shelf;
          return route.fulfill({ json: { shop: [...shop].reverse() } });
        }
      }
      errors.push(req.method() + " " + url.pathname);
      return route.abort();
    });
    const state = await memoryEndpoint(page);
    const initial = turns.indexOf(estimates[0]) - 1;
    state.local(slug).memory = { messages: [], results: deep?gallery:turns[initial].memory };
    await page.goto("https://fixture.invalid/");
    await page.addScriptTag({ content: bundle });
    await page.addStyleTag({ content: css.join("\n") });
    await page.evaluate((slug) => {
      window.testActor = "fixture";
      window.mount({ slug, cards: [] });
    }, slug);
    const input = page.getByRole("textbox").first();
    const result = page.getByRole("region", { name: "Price estimate" });
    const cartKey = "cs9k-cart:" + slug;
    const expected = [
      [7.06, 1.06],
      [5.14, -0.86],
      [5.39, -0.61],
    ];
    const ask = async (turn) => {
      current = turn;
      await input.fill(turn.q);
      const response = page.waitForResponse((r) => r.url().endsWith("/professor/coach"));
      await input.press("Enter");
      await response;
      const outbound = requests.at(-1);
      assert.equal(outbound.recentResults?.subject, "dog");
      assert.equal(outbound.recentResults?.shown, 8);
      assert(!JSON.stringify(outbound.recentResults).includes("inventoryItemId"));
    };
    if(deep){
      for(const [label,price,remaining,copies] of [["fixdeep1b-6",10.91,0.09,6],["fixdeep7a-6",7.44,0.56,4]]){
        const [turn]=JSON.parse(fs.readFileSync(".cache/coach-eval/open-checkout/"+label+".json","utf8"));
        await ask(turn);
        await result.getByText("Subtotal · $"+price.toFixed(2),{exact:true}).waitFor();
        const visible=await result.innerText();
        assert(visible.includes(copies+" × $1.61"),visible);
        assert(visible.includes("$"+remaining.toFixed(2)+" left from"),visible);
        assert.equal(visible.includes("Chief Warg"),copies===6);
        assert.equal(await result.getByRole("button").count(),0);
        assert.equal(await page.evaluate((k)=>localStorage.getItem(k),cartKey),null);
      }
      console.log("PASS",width,"px · birthday allocation and revised items match both live estimates");
      assert.deepEqual(errors,[]);
      await page.close();
      return;
    }
    for (const [i, turn] of estimates.entries()) {
      const [total, delta] = expected[i];
      await ask(turn);
      await result.getByText("Subtotal · $" + total.toFixed(2), { exact: true }).waitFor();
      const text = await result.innerText();
      assert(text.includes("$" + Math.abs(delta).toFixed(2) + (delta > 0 ? " over" : " left from")), text);
      assert(text.includes("$6.00 budget"));
      assert.match(text, /No items added or held/i);
      for (const [name, quantity, price, number] of turn.report.quote.items) {
        assert(text.includes(name));
        assert(text.includes("#" + number));
        assert(text.includes(quantity + " × $" + price.toFixed(2) + " = $" + (price * quantity).toFixed(2)));
      }
      assert.equal(await result.getByRole("button").count(), 0);
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), cartKey), null);
      assert.equal(await result.evaluate((el) => el.scrollWidth > el.clientWidth + 1), false);
    }
    await ask({...estimates[2],q:"How much is left before tax? Just the numbers."});
    await result.getByText("$6.00 − $5.39 = $0.61",{exact:true}).waitFor();
    assert.equal(await result.getByRole("button").count(),0);
    assert.equal(await page.evaluate((k)=>localStorage.getItem(k),cartKey),null);
    drift = true;
    await ask(estimates[0]);
    await page.getByText(/exact printing of Flow State/i).waitFor();
    assert.equal(await result.count(), 0);
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), cartKey), null);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "PASS",
      width,
      "px · archived AI answers, line totals, budget above/below, stock drift, no cart or hold action",
    );
  }
  async function printingOwnership(browser, width) {
    const history = JSON.parse(fs.readFileSync(".cache/coach-eval/open-checkout/final-3.json", "utf8"));
    const turn = history.find((t) => t.out.tools?.some((a) => a.type === "resultInspect"));
    assert(turn, "Missing exact-printing inspection");
    const previous = history[history.indexOf(turn) - 1].memory;
    const [first, , third] = previous.rows;
    const card = (p, finish, quantity, overrides = {}) => ({
      id: p.id + "-" + finish,
      displayName: p.name,
      scryfallId: p.id,
      setName: p.setName,
      cardNumber: p.number,
      category: "magic",
      status: "owned",
      detailsChosen: true,
      finish,
      quantity,
      ...overrides,
    });
    const fixtures = [
      [],
      [
        card(first, "nonfoil", 2),
        card(first, "foil", 7),
        card(first, "nonfoil", 1, { detailsChosen: false }),
        card(third, "foil", 3),
        card(third, "etched", 4),
        card(third, "foil", 8, { status: "sold_to_store" }),
        card(third, "foil", 1, { scryfallId: undefined }),
        card(third, "foil", 2, { detailsChosen: false }),
      ],
      null,
    ];
    const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: "block" });
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", async (r) => {
      const req = r.request(),
        url = new URL(req.url());
      if (req.resourceType() === "image") return r.abort();
      if (url.hostname === "fixture.invalid") {
        if (url.pathname === "/")
          return r.fulfill({ contentType: "text/html", body: "<!DOCTYPE html><html><body></body></html>" });
        if (url.pathname.endsWith("/coach")) {
          const payload = req.postDataJSON();
          if (payload.recentResults?.last?.type !== "resultHold") errors.push("Prior pickup proposal lost");
          if (payload.recentResults?.subject !== "cat") errors.push("Lost cat artwork");
          return r.fulfill({ json: turn.out });
        }
        if (url.pathname.endsWith("/collection") && req.method() === "GET") {
          const cards = fixtures.shift();
          if (cards === undefined) errors.push("Unexpected additional read");
          return cards
            ? r.fulfill({ json: { cards } })
            : r.fulfill({ status: 503, json: { error: "Unavailable" } });
        }
      }
      errors.push(req.method() + " " + url.pathname);
      return r.abort();
    });
    const state = await memoryEndpoint(page);
    state.local(slug).memory = { messages: [], results: previous };
    await page.goto("https://fixture.invalid/");
    await page.addScriptTag({ content: bundle });
    await page.addStyleTag({ content: css.join("\n") });
    await page.evaluate((s) => {
      window.testActor = "fixture";
      window.mount({ slug: s, cards: [] });
    }, slug);
    const input = page.getByRole("textbox").first();
    const region = page.getByRole("region", { name: "Exact printing ownership" });
    const ask = async () => {
      await input.fill(turn.q);
      const reply = page.waitForResponse((r) => r.url().endsWith("/collection"));
      await input.press("Enter");
      await reply;
    };
    await ask();
    await region.getByText("0 owned", { exact: true }).first().waitFor();
    assert.equal(await region.getByText("0 owned", { exact: true }).count(), 2);
    await ask();
    await region.getByText("2 owned", { exact: true }).waitFor();
    const rows = await region.locator(".pa-choice").allTextContents();
    assert.match(rows[0], /#376.*Nonfoil.*2 owned.*1 unverified/i);
    assert.match(rows[1], /#148.*Foil.*4 owned.*2 unverified/i);
    assert.equal(await region.evaluate((el) => el.scrollWidth > el.clientWidth + 1), false);
    assert.equal(await region.getByRole("button").count(), 0);
    await ask();
    await page.getByText(/couldn’t verify your binder/i).waitFor();
    assert.equal(await region.count(), 0);
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), "cs9k-cart:" + slug), null);
    assert.equal(state.local(slug).memory.results.last.type, "resultHold");
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "PASS",
      width,
      "px · exact printing and finish ownership, uncertain imports, unchanged proposal, failed collection read",
    );
  }

  async function main() {
    const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
    const browser = await chromium.launch({
      headless: true,
      ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}),
    });
    try {
      for (const width of [390, 1280]) {
        await scenario(browser, width);
        if(process.argv.includes("--deep"))await scenario(browser,width,true);
        await printingOwnership(browser, width);
      }
    } finally {
      await browser.close();
    }
  }
  await main();
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
