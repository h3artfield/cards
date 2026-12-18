/**
 * Offline paired Commander mana rehearsal. From web:
 * node scripts/test-professor-openers.cjs .cache/trials 5000
 * The same trial stream is used for each pair. No network or store reads.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- Standalone Node CommonJS entry point. */
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib");
const assert = require("node:assert/strict"),
  crypto = require("node:crypto");
/* eslint-enable @typescript-eslint/no-require-imports */
const web = path.join(__dirname, "..");
const input = process.argv[2] ?? ".cache/trials";
const times = Number(process.argv[3] ?? 5000);
assert.match(input, /^\.cache\/(?:trials|revised|final|review|candidate|builds|full)$/);
assert.ok(Number.isInteger(times) && times >= 10 && times <= 100000);
const root = path.join(web, input);
const prefix = path.join(web, ".cache", "opener-" + path.basename(input));
const file = "oracle_cards-2026-11-03T10-02-04-085+00-00.jsonl.gz";
const bulk = fs.readFileSync(path.join(web, ".cache", "scryfall-bulk", file));
const sha = (x) => crypto.createHash("sha256").update(x).digest("hex");
const normalized = (s) => s.trim().replaceAll("’", "'").toLowerCase();
const wanted = new Set([
  "temple garden",
  "temple of abandon",
  "flooded strand",
  "timeless lotus",
  "kaust, eyes of the glade",
]);
function read(id, stage) {
  const source = fs
    .readFileSync(
      path.join(
        root,
        input === ".cache/full"
          ? stage === "before"
            ? "00-full.txt"
            : "03-full.txt"
          : id + "-" + stage + ".txt",
      ),
      "utf8",
    )
    .trim();
  const cmd = [],
    main = [];
  let board;
  for (const row of source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)) {
    if (row === "[Commander]") {
      board = cmd;
      continue;
    }
    if (row === "[Main]") {
      board = main;
      continue;
    }
    const [, n, name] = row.match(/^(\d+) (.+)$/) ?? [];
    assert.ok(n && board && +n <= 99, "Bad deck row " + row);
    wanted.add(normalized(name));
    for (let i = 0; i < +n; i++) board.push(normalized(name));
  }
  assert.equal(cmd.length, 1, "Single commander required for this cohort " + id);
  assert.equal(main.length, 99, "Expected 99 cards " + id + " " + stage);
  return { cmd: cmd[0], main: main.sort(), hash: sha(source) };
}
const pairs = Array.from(
  {
    length:
      input === ".cache/full"
        ? 1
        : input === ".cache/builds"
          ? require("./professor-draft-cases.json").length
          : 36,
  },
  (_, i) => {
    const id = String(i + 1).padStart(2, "0");
    const before = read(id, "before"),
      after = read(id, "after");
    assert.equal(before.cmd, after.cmd);
    const left = [],
      common = [],
      right = after.main.slice();
    for (const name of before.main) {
      const j = right.indexOf(name);
      if (j >= 0) common.push(right.splice(j, 1)[0]);
      else left.push(name);
    }
    const add = right.slice(),
      remove = left.slice();
    const aligned = before.main.map((n) => {
      if (n !== remove[0]) return n;
      remove.shift();
      return add.shift();
    });
    assert.deepEqual(aligned.slice().sort(), after.main);
    return { id, before, after, aligned, left, right };
  },
);
const {parse,cost,pay,any,enters,mulligan,simulate} = require("./lib/opener-engine.cjs");
const catalog = new Map();
for (const line of zlib.gunzipSync(bulk).toString("utf8").trim().split("\n")) {
  const c = JSON.parse(line);
  if (wanted.has(normalized(c.name))) catalog.set(normalized(c.name), parse(c));
}
for (const k of wanted) assert.ok(catalog.has(k), "Unresolved card: " + k);

assert.equal(pay([1, 1], cost("{W}{U}")), null);
assert.equal(pay([any, any], cost("{1}{C}")), null);
assert.ok(pay([24, 16], cost("{R/W}{G}")));
assert.ok(pay([3, 1], cost("{W}{U}")));
assert.equal(pay([3], cost("{W}{U}")), null);
assert.equal(enters(catalog.get("temple garden"), [], [], 1), false);
assert.equal(enters(catalog.get("temple of abandon"), [], [], 1), true);
assert.equal(catalog.get("flooded strand").fetch.types, 3);
assert.equal(catalog.get("timeless lotus").tapped, true);
assert.equal(catalog.get("kaust, eyes of the glade").spell.mv, 2);
const seedBase = 0x819f0053;
const results = [];
const round = (x) => Number(x.toFixed(3));
for (const pair of pairs) {
  const a = pair.before.main.map((x) => catalog.get(x)),
    b = pair.aligned.map((x) => catalog.get(x));
  const cmd = catalog.get(pair.before.cmd);
  assert.ok(cmd.spell, "Commander cost missing for " + cmd.name);
  const metrics = {};
  let example = null;
  for (let i = 0; i < times; i++) {
    const seed = (seedBase ^ Math.imul(Number(pair.id), 192607) ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
    const x = simulate(a, cmd, seed),
      y = simulate(b, cmd, seed);
    if (!example && x.onCurve && !y.onCurve)
      example = {
        seed,
        mulliganBefore: mulligan(a, seed).hand.map((c) => c.name),
        mulliganAfter: mulligan(b, seed).hand.map((c) => c.name),
      };
    for (const k in x) {
      const m = (metrics[k] ??= { before: 0, after: 0, gains: 0, losses: 0 });
      m.before += Number(x[k]);
      m.after += Number(y[k]);
      m.gains += Number(y[k] && !x[k]);
      m.losses += Number(x[k] && !y[k]);
    }
  }
  for (const m of Object.values(metrics)) {
    const d = (m.gains - m.losses) / times;
    const h = 1.96 * Math.sqrt(((m.gains + m.losses) / times - d * d) / (times - 1));
    Object.assign(m, {
      a: round((m.before * 100) / times),
      b: round((m.after * 100) / times),
      delta: round(100 * d),
      halfWidth: round(100 * h),
    });
    if (!pair.left.length) assert.equal(m.gains + m.losses, 0);
  }
  results.push({
    id: pair.id,
    commander: cmd.key,
    cost: cmd.spell.mv,
    beforeHash: pair.before.hash,
    afterHash: pair.after.hash,
    out: pair.left,
    in: pair.right,
    metrics,
    example,
  });
  console.log(
    pair.id,
    cmd.name,
    "on curve",
    metrics.onCurve.a,
    metrics.onCurve.b,
    "delta",
    metrics.onCurve.delta,
    "T2",
    metrics.spell.delta,
    "T6",
    metrics.turn6.delta,
  );
}
const summary = {};
for (const k of Object.keys(results[0].metrics)) {
  const a = results.map((x) => x.metrics[k]);
  const mean = (f) => round(a.reduce((s, v) => s + v[f], 0) / a.length);
  summary[k] = {
    before: mean("a"),
    after: mean("b"),
    delta: mean("delta"),
    more: a.filter((m) => m.delta > 0).length,
    less: a.filter((m) => m.delta < 0).length,
  };
}
console.log(summary);
fs.writeFileSync(
  prefix + ".json",
  JSON.stringify(
    { input, times, seedBase, snapshot: file, sha256: sha(bulk), catalog: catalog.size, summary, results },
    null,
    2,
  ),
);
const fields = ["first", "seven", "spell", "land3", "ramp3", "onCurve", "turn4", "turn6"];
fs.writeFileSync(
  prefix + ".csv",
  [
    "id,commander,printedMana," +
      fields
        .flatMap((f) => ["before", "after", "delta", "halfWidth", "gains", "losses"].map((m) => f + "_" + m))
        .join(","),
    ...results.map((d) =>
      [
        d.id,
        '"' + d.commander.replaceAll('"', '""') + '"',
        d.cost,
        ...fields.flatMap((f) => {
          const m = d.metrics[f];
          return [m.a, m.b, m.delta, m.halfWidth, m.gains, m.losses];
        }),
      ].join(","),
    ),
  ].join("\n") + "\n",
);
