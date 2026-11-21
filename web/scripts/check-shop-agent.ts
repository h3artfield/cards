/**
 * Runs every shop assistant test suite, one after another, and prints one
 * line per suite and a total. No Firestore, no OpenAI, no network.
 *
 *   npx tsx scripts/check-shop-agent.ts
 *
 * Exits 1 if any suite fails, could not be read, or ran fewer checks than
 * the floor beside its name (so a suite that silently stops early is caught).
 * The real-model eval (eval-shop-agent.ts) costs money and is not run here.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";

/** Suite, arguments, and the fewest checks it may report. Raise a floor when a suite grows. */
const SUITES: Array<[file: string, args: string[], floor: number]> = [
  ["test-shop-assistant.ts", [], 244],
  ["test-shop-agent.ts", [], 110],
  ["test-shop-reports.ts", [], 116],
  ["test-shop-redaction.ts", [], 49],
  ["test-shop-usage.ts", [], 34],
  ["test-shop-stream.ts", [], 27],
  ["test-shop-query.ts", [], 126],
  ["test-shop-proposals.ts", [], 93],
  ["test-shop-sql.ts", [], 86],
  ["test-shop-notes.ts", [], 102],
  ["test-shop-roles.ts", [], 26],
  ["test-shop-redteam.ts", [], 50],
  ["test-shop-customer.ts", [], 110],
  ["test-shop-stuck-orders.ts", [], 60],
  ["test-shop-calendar.ts", [], 120],
  ["test-shop-card-lookup.ts", [], 50],
  ["eval-shop-assistant-chooser.ts", ["--fallback"], 50],
];

type Row = { name: string; ok: boolean; passed: number; failed: number; note: string; seconds: number };

function run(file: string, args: string[], floor: number): Row {
  const name = [file.replace(/\.ts$/, ""), ...args].join(" ");
  const started = Date.now();
  const result = spawnSync("npx", ["--yes", "tsx", path.join("scripts", file), ...args], { encoding: "utf8", shell: process.platform === "win32", timeout: 300_000 });
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  const out = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const tally = out.match(/(\d+) passed, (\d+) failed/);
  const outOf = out.match(/(\d+) of (\d+) passed/);
  const passed = tally ? Number(tally[1]) : outOf ? Number(outOf[1]) : 0;
  const failed = tally ? Number(tally[2]) : outOf ? Number(outOf[2]) - Number(outOf[1]) : 0;
  const limits = out.match(/(\d+) known limits?/);
  let note = limits ? `${limits[1]} known limit${limits[1] === "1" ? "" : "s"}` : "";
  let ok = true;
  if (!tally && !outOf) { ok = false; note = result.error ? `did not run: ${result.error.message}` : "no result line"; }
  else if (failed > 0) { ok = false; note = out.split("\n").filter((line) => line.includes("✗") || line.startsWith("FAIL")).slice(0, 5).map((line) => line.trim()).join(" | "); }
  else if (result.status !== 0) { ok = false; note = `exit ${result.status}`; }
  else if (passed < floor) { ok = false; note = `only ${passed} checks ran; at least ${floor} expected`; }
  return { name, ok, passed, failed, note, seconds };
}

const rows = SUITES.map(([file, args, floor]) => {
  const row = run(file, args, floor);
  console.log(`${row.ok ? "PASS" : "FAIL"}  ${row.name.padEnd(42)} ${String(row.passed).padStart(4)} passed ${String(row.failed).padStart(3)} failed  ${String(row.seconds).padStart(5)}s${row.note ? `  ${row.note}` : ""}`);
  return row;
});
const bad = rows.filter((row) => !row.ok);
const total = rows.reduce((sum, row) => sum + row.passed, 0);
console.log(`\n${bad.length ? `FAILED: ${bad.map((row) => row.name).join(", ")}` : "ALL PASS"}: ${total} checks in ${rows.length} suites`);
process.exit(bad.length ? 1 : 0);
