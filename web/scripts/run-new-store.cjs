// Use a fresh Firestore emulator dedicated to this rehearsal. No .env files or live services.
const path = require("node:path");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
if (process.argv[2] !== "isolated-child") {
  const env = {
    NODE_ENV: "test",
    METADATA_SERVER_DETECTION:"none",
    CUSTOMER_SESSION_SECRET:require("node:crypto").randomUUID(),
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:18271",
    ADMIN_SESSION_SECRET: require("node:crypto").randomUUID(),
    STRIPE_SECRET_KEY: "mock",
    STRIPE_WEBHOOK_SECRET: "mock-signature",
    STRIPE_PRICE_ID_CARD_SCANNER_STORE_MONTHLY: "price_example",
    RESEND_API_KEY: "fake-local",
  };
  for (const key of ["Path", "SystemRoot", "TEMP", "TMP", "ComSpec", "PATH"])
    if (process.env[key]) env[key] = process.env[key];
  const child = spawnSync(process.execPath, [__filename, "isolated-child"], {
    env,
    stdio: "inherit",
    timeout: 90000,
  });
  process.exit(child.status ?? 1);
}
if (
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:18271" ||
  process.env.STRIPE_SECRET_KEY !== "mock" ||
  process.env.RESEND_API_KEY !== "fake-local"
)
  throw Error("Run through the isolated parent");
const net = require("node:net"),
  connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) {
  const opts = Array.isArray(a[0]) ? a[0][0] : a[0];
  if (opts?.host !== "127.0.0.1" || Number(opts.port) !== 18271)
    throw Error("Only local Firestore is available");
  return connect.apply(this, a);
};
global.fetch = async () => {
  throw Error("No external fetch");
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
require("./test-new-store.cjs")().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
