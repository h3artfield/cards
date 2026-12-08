/**
 * Dry run for the approved release.
 * The store pays 50% cash or 70% store credit. Code defaults now match that.
 * A store document that still has defaultTradePercent 0.65 keeps the old rate
 * until this correction is applied. It does not rewrite past purchases.
 *
 * This file only prints the change. It writes when CONFIRM_LIVE_TRADE_RATE=yes
 * and the caller also passes --write. Live Firestore is still refused unless
 * FIRESTORE_EMULATOR_HOST is a loopback emulator.
 */
import { DEFAULT_STORE_SETTINGS } from "../src/lib/constants";

const write = process.argv.includes("--write");
const emulator = process.env.FIRESTORE_EMULATOR_HOST?.trim() ?? "";
const loopback = /^(127\.0\.0\.1|localhost):\d+$/.test(emulator);

console.log(JSON.stringify({
  setting: "defaultTradePercent",
  from: 0.65,
  to: DEFAULT_STORE_SETTINGS.defaultTradePercent,
  cash: DEFAULT_STORE_SETTINGS.defaultCashPercent,
  historicalPurchases: "left unchanged",
  write,
  emulator: emulator || null,
  willWrite: write && loopback && process.env.CONFIRM_LIVE_TRADE_RATE === "yes",
}, null, 2));

if (write && !(loopback && process.env.CONFIRM_LIVE_TRADE_RATE === "yes")) {
  console.error("Refusing to write. Use the Firestore emulator, or wait for the approved release.");
  process.exit(1);
}

if (!write) {
  process.exit(0);
}

console.error("The write path is intentionally not implemented in this dry run.");
process.exit(1);
