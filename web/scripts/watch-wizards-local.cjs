// Temporary bridge until the hosted job is enabled. Uses the local demo Firestore only.
// Run from web with --watch. Stop with Ctrl+C or create .cache/stop-wizards-watch (news only) or .cache/stop-wizards-mail (alerts).
// --alerts is for the explicitly opted-in operator. Never run alongside the hosted mailer.
const alerts = process.argv[3] === "--alerts";
const fs = require("node:fs"),
  path = require("node:path");
const dir = path.resolve(__dirname, "..");
process.chdir(dir);
if (process.argv[2] !== "--watch") throw Error("Use --watch to monitor public news locally without email.");
for (const key of Object.keys(process.env))
  if (!/^(path|systemroot|windir|temp|tmp|comspec)$/i.test(key)) delete process.env[key];
Object.assign(process.env, {
  NODE_ENV: "development",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:18272",
  METADATA_SERVER_DETECTION: "none",
  MAGIC_NEWS_SPIKE_ENABLED: "0",
});
if (alerts) {
  const local = require("node:util").parseEnv(fs.readFileSync(".env.local", "utf8"));
  for (const key of [
    "MAGIC_NEWS_SPIKE_RECIPIENT",
    "MAGIC_NEWS_SPIKE_SECOND_RECIPIENT",
    "RESEND_API_KEY",
    "EMAIL_FROM",
    "PRICECHARTING_IMPORT_EMAIL_FROM",
    "PRICECHARTING_IMPORT_EMAIL_FROM_NAME",
    "EBAY_CLIENT_ID",
    "EBAY_CLIENT_SECRET",
  ])
    if (local[key]) process.env[key] = local[key];
  if (!process.env.MAGIC_NEWS_SPIKE_RECIPIENT || !process.env.RESEND_API_KEY)
    throw Error("Missing recipient or mail provider.");
  process.env.MAGIC_NEWS_SPIKE_ENABLED = "1";
}
const request = global.fetch;
global.fetch = async function (url, options = {}) {
  const u = new URL(url);
  if (
    alerts &&
    u.origin === "https://api.ebay.com" &&
    ["/identity/v1/oauth2/token", "/buy/browse/v1/item_summary/search"].includes(u.pathname)
  )
    return request(url, { ...options, redirect: "error" });
  if (alerts && u.href === "https://api.resend.com/emails" && options.method === "POST") {
    const payload = JSON.parse(options.body);
    if (
      !payload.to ||
      ![process.env.MAGIC_NEWS_SPIKE_RECIPIENT, process.env.MAGIC_NEWS_SPIKE_SECOND_RECIPIENT].includes(
        payload.to,
      ) ||
      payload.subject !== "POTENTIAL CARD SPIKE" ||
      payload.cc ||
      payload.bcc
    )
      throw Error("Unexpected email scope");
    return request(url, { ...options, redirect: "error" });
  }
  if (
    u.origin !== "https://magic.wizards.com" ||
    !u.pathname.startsWith("/en/news") ||
    (options.method ?? "GET") !== "GET"
  )
    throw Error("Unexpected destination");
  return request(url, { ...options, redirect: "error" });
};
const ts = require("typescript"),
  m = require("module"),
  resolve = m._resolveFilename;
m._resolveFilename = function (n, ...args) {
  return resolve.call(this, n.startsWith("@/") ? path.join(__dirname, "../src", n.slice(2)) : n, ...args);
};
require.extensions[".md"] = (mod, f) => {
  mod.exports = fs.readFileSync(f, "utf8");
};
require.extensions[".ts"] = (mod, f) =>
  mod._compile(
    ts.transpileModule(fs.readFileSync(f, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText,
    f,
  );

const { refreshWizardsSignals } = require("../src/lib/magic-news/signals-server");
fs.mkdirSync(".cache", { recursive: true });
const stopped = () => fs.existsSync(alerts ? ".cache/stop-wizards-mail" : ".cache/stop-wizards-watch");

const report = (details) => {
  const status = { time: new Date().toISOString(), ...details };
  fs.writeFileSync(".cache/wizards-watch.json", JSON.stringify(status));
  console.log(status);
};
async function check() {
  if (stopped()) {
    if (alerts) report({ status: "stopped" });
    process.exit(0);
  }
  try {
    const signals = await refreshWizardsSignals();
    if (stopped()) process.exit(0);
    const result = alerts
      ? await require("../src/lib/magic-news/spike-alerts").deliverSpikeAlerts(signals)
      : { status: "news-only", up: signals.filter((s) => s.direction === "up").length };
    report({
      signals: signals.length,
      recipients: alerts ? (process.env.MAGIC_NEWS_SPIKE_SECOND_RECIPIENT ? 2 : 1) : 0,
      ...result,
    });
  } catch (e) {
    report({
      status: "retry",
      error: e?.name,
      reason: /^(No recent Wizards|Wizards did not|Spike delivery unavailable)/.test(e?.message)
        ? e.message
        : "check feed or emulator",
    });
  }
  setTimeout(check, 300000);
}
check();
