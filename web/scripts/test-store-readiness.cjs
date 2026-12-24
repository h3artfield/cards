// Run with node scripts/test-store-readiness.cjs from web. No external services.
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const checks = [
  "signup-activation.mjs",
  "professor-calendar-tenants.cjs",
  "professor-workshop.ts",
  "professor-experiments.ts",
  "coach-plan.ts",
  "professor-atlas.ts",
  "professor-paper-catalog.ts",
  "professor-oracle.mjs",
  "professor-decision.ts",
  "professor-engine.ts",
  "professor-pilot.ts",
  "deck-review.ts",
  "deck-bridge.ts",
  "professor-visual-deck.ts",
  "professor-retheme.ts",
  "bracket-import.ts",
  "bracket-stamp.ts",
  "news-price-review.ts",
  "magic-news-alerts.mjs",
  "wizards-signals.ts",
  "professor-news.ts",
  "professor-deck-links.ts",
  "professor-coach.mjs",
  "professor-assistant.ts",
  "professor-artwork.ts",
  "professor-memory.mjs",
  "professor-continuity.ts",
  "professor-freeplay.ts",
  "professor-shop.ts",
  "topdeck-discovery.ts",
  "professor-combat-ledger.ts",
  "professor-account.cjs",
  "professor-checkout.mjs",
  "professor-workshop-actions.ts",
  "shop-signup.ts",
  "camera-lab.ts",
  "pos-sandbox.mjs",
  "pos-export.cjs",
  "trade-credit-ledger.ts",
  "shopify-store-credit.ts",
  "professor-shelf-availability.ts",
  "csv-intake.ts",
  "inventory-manual-add.ts",
  "sld-rainbow.ts",
  "stock-watchlist.cjs",
  "customer-order-processing.ts",
  "buyback-shelf.ts",
  "intake-card-images.ts",
  "intake-jobs.ts",
  "platform-planning.ts",
  "second-store-operations.ts",
  "pickup-mail-isolation.ts",
  "shop-assistant-shift.ts",
  "shop-roles.ts",
  "store-calendar.ts",
  "shop-calendar.ts",
  "shopify-shop-domain.ts",
  "shopify-oauth-token.ts",
];
if (process.argv[2] === "--run") {
  const fs = require("node:fs"),
    ts = require("typescript"),
    m = require("module"),
    resolve = m._resolveFilename;
  const name = process.argv[3];
  if (!checks.includes(name)) throw Error("Unknown rehearsal");
  require("node:net").Socket.prototype.connect = function () {
    throw Error("External traffic disabled");
  };
  global.fetch = async () => {
    throw Error("External traffic disabled");
  };
  if (name.endsWith(".ts")) {
    m._resolveFilename = function (n, ...args) {
      return resolve.call(this, n.startsWith("@/") ? path.join(root, "src", n.slice(2)) : n, ...args);
    };
    require.extensions[".md"] = (mod, f) => {
      mod.exports = fs.readFileSync(f, "utf8");
    };
    require.extensions[".tsx"] = require.extensions[".ts"] = (mod, f) =>
      mod._compile(
        ts.transpileModule(fs.readFileSync(f, "utf8"), {
          fileName: f,
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.CommonJS,
            jsx: ts.JsxEmit.ReactJSX,
            esModuleInterop: true,
          },
        }).outputText,
        f,
      );
    require("./test-" + name);
  } else
    import("./test-" + name).catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
} else {
  const env = { NODE_ENV: "test" };
  for (const k of ["PATH", "Path", "TEMP", "TMP", "SystemRoot", "ComSpec"])
    if (process.env[k]) env[k] = process.env[k];
  for (const name of checks) {
    const p = spawnSync(process.execPath, [__filename, "--run", name], {
      cwd: root,
      env,
      timeout: 60000,
      encoding: "utf8",
    });
    console.log(
      p.status === 0 ? "PASS" : "FAIL",
      name,
      p.stdout?.trim().split("\n").at(-1)?.slice(-140) ?? "",
    );
    if (p.status !== 0) {
      console.error(p.error || p.stderr?.slice(0, 450));
      process.exitCode = 1;
    }
  }
}
