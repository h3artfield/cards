/**
 * Two processes claim one fingerprint in Firestore, then those test docs are deleted.
 * Touches only collectibleVariantRegistry and collectibleVariantAliases.
 */
import { spawn } from "node:child_process";
import { loadEnvLocal } from "./lib/script-env";
import { resolveMagicPrinting } from "../src/lib/collectible-variant/resolve";

loadEnvLocal();
if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Refusing to run the registry concurrency test against the live store. Set FIRESTORE_EMULATOR_HOST to a local emulator.");
}
process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES = "true";

const printing = resolveMagicPrinting({
  name: "Registry concurrency probe",
  setCode: "tst",
  collectorNumber: "phase4-probe",
  scryfallId: "phase4-probe",
  finishes: ["nonfoil"],
  prices: { usd: "1.00" },
});
const variant = printing.selected;

async function child() {
  if (!variant) throw new Error("no variant");
  const { claimPersistentVariant } = await import("../src/lib/collectible-variant/persistence");
  const stored = await claimPersistentVariant(variant);
  process.stdout.write(stored.id);
}

function runChild(): Promise<string> {
  return new Promise((resolve, reject) => {
    const childProcess = spawn("npx --yes tsx scripts/test-variant-registry-distributed.ts --child", {
      cwd: process.cwd(),
      env: process.env,
      shell: true,
    });
    let out = "";
    let err = "";
    childProcess.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    childProcess.stderr.on("data", (chunk) => {
      err += String(chunk);
    });
    childProcess.on("exit", (code) => {
      if (code === 0) resolve(out.trim());
      else reject(new Error(err || out || `child exit ${code}`));
    });
  });
}

async function main() {
  if (!variant) throw new Error("no variant");
  if (process.argv.includes("--child")) {
    await child();
    return;
  }
  try {
    const [left, right] = await Promise.all([runChild(), runChild()]);
    console.log(JSON.stringify({ left, right, same: left === right && left.length > 0 }));
    if (left !== right || !left) process.exitCode = 1;
  } finally {
    const { deletePersistentTestVariant } = await import("../src/lib/collectible-variant/persistence");
    await deletePersistentTestVariant(variant.fingerprint).catch(() => undefined);
  }
}

void main();
