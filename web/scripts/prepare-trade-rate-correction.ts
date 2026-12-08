/**
 * Store purchase rates for new offers: 50% cash, 70% store credit.
 * A stored defaultTradePercent of 0.65 overrides the code default until this
 * correction updates that field. Past purchases are not read and not rewritten.
 *
 * Default: print the intended change and exit.
 * --read: print the stored cash and credit percents.
 * --write: update only those two fields when CONFIRM_LIVE_TRADE_RATE=yes.
 */
import { DEFAULT_STORE_SETTINGS } from "../src/lib/constants";

const write = process.argv.includes("--write");
const read = process.argv.includes("--read") || write;
const emulator = process.env.FIRESTORE_EMULATOR_HOST?.trim() ?? "";
const loopback = /^(127\.0\.0\.1|localhost):\d+$/.test(emulator);

if (write && process.env.CONFIRM_LIVE_TRADE_RATE !== "yes") {
  console.error("Refusing to write. Set CONFIRM_LIVE_TRADE_RATE=yes when the release is approved.");
  process.exit(1);
}
if ((read || write) && emulator && !loopback) {
  console.error("Refusing to use a non-local FIRESTORE_EMULATOR_HOST.");
  process.exit(1);
}
if (!read) {
  console.log(JSON.stringify({
    cash: DEFAULT_STORE_SETTINGS.defaultCashPercent,
    credit: DEFAULT_STORE_SETTINGS.defaultTradePercent,
    historicalPurchases: "left unchanged",
    write: false,
  }, null, 2));
  process.exit(0);
}

async function applyRates(): Promise<void> {
const { loadProjectEnvLocal } = await import("./lib/script-env");
loadProjectEnvLocal();
const { requireFirestore } = await import("../src/lib/firebase/admin");
const { COLLECTIONS, DEFAULT_STORE_ID, STORE_SETTINGS_DOC } = await import("../src/lib/firebase/collections");
const db = requireFirestore();
const patch = {
  defaultCashPercent: DEFAULT_STORE_SETTINGS.defaultCashPercent,
  defaultTradePercent: DEFAULT_STORE_SETTINGS.defaultTradePercent,
};
const storeRef = db.collection(COLLECTIONS.stores).doc(DEFAULT_STORE_ID);
const legacyRef = db.collection(COLLECTIONS.storeSettings).doc(STORE_SETTINGS_DOC);
const storeSnap = await storeRef.get();
if (!storeSnap.exists) {
  console.error("Store document is missing. Refusing to create it.");
  process.exit(1);
}
const raw = storeSnap.data() as { defaultCashPercent?: number; defaultTradePercent?: number };
if (write) {
  await storeRef.update(patch);
  if ((await legacyRef.get()).exists) await legacyRef.update(patch);
}
console.log(JSON.stringify({
  storeId: DEFAULT_STORE_ID,
  storedCash: raw.defaultCashPercent ?? null,
  storedCredit: raw.defaultTradePercent ?? null,
  cash: patch.defaultCashPercent,
  credit: patch.defaultTradePercent,
  wrote: write,
  orders: "not read and not written",
}, null, 2));
}

applyRates().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
