/* eslint-disable @typescript-eslint/no-require-imports */
// Exercise both interactive comparison modes against the 47-list cohort, without a browser or network.
const fs = require("node:fs"),
  path = require("node:path"),
  ts = require("typescript"),
  m = require("node:module"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  resolve = m._resolveFilename;
m._resolveFilename = function (n, ...args) {
  return resolve.call(this, n.startsWith("@/") ? path.join(root, "src", n.slice(2)) : n, ...args);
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
const { runExperiments, sampleSize, decision } = require("../src/lib/professor-deck-editor/experiments");
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, ".cache", f + ".json")));
const plans = read("paired-experiments/reviewed-plans"),
  decks = read("local-playtests/lists"),
  out = [];
const needed = new Set(
  [...decks.flatMap((d) => d.cards), ...plans.flatMap((d) => d.plans.map((p) => p.add))]
    .filter((c) => !c.land && !c.manaCost)
    .map((c) => c.oracleId),
);
const faces = new Map();
for (const line of require("node:zlib")
  .gunzipSync(fs.readFileSync(path.join(root, ".cache/local-playtests/oracle-dec16.jsonl.gz")))
  .toString()
  .trim()
  .split("\n")) {
  const c = JSON.parse(line);
  if (needed.has(c.oracle_id) && c.card_faces?.[0].mana_cost)
    faces.set(c.oracle_id, c.card_faces[0].mana_cost);
}
function enrich(c) {
  c.manaCost ||= faces.get(c.oracleId) || "";
}
for (const d of decks) {
  const { plans: trials } = plans.find((z) => z.id === d.id);
  d.cards.forEach(enrich);
  trials.forEach((p) => {
    enrich(p.out);
    enrich(p.add);
  });
  const normal = runExperiments(d, trials, d.target, "Sweepers", 4);
  const forced = runExperiments(d, trials, d.target, "Sweepers", 4, true);
  assert.equal(normal.length, 3);
  assert.equal(forced.length, 3);
  const base = normal.map((t) => t.metrics.map((m) => m.before));
  assert.deepEqual(base[0], base[1]);
  assert.deepEqual(base[1], base[2]);
  for (const [i, t] of normal.entries()) {
    const f = forced[i];
    assert.equal(f.seen, sampleSize);
    assert.ok(t.seen > 0 && t.seen < sampleSize);
    for (const trial of [t, f])
      for (const metric of trial.metrics) {
        assert.equal(metric.after - metric.before, metric.plus - metric.minus);
        assert.ok(metric.plus + metric.minus <= trial.seen);
      }
    const changed = f.metrics
      .filter((m) => m.plus + m.minus)
      .sort((a, b) => b.plus + b.minus - a.plus - a.minus);
    const message = decision(t, "Balance");
    out.push({
      id: d.id,
      out: t.plan.out.name,
      add: t.plan.add.name,
      sampleSize,
      normalSeen: t.seen,
      verdict: message,
      costs: t.gated,
      focused: changed,
      warning: t.warning,
    });
  }
}
assert.equal(out.length, 141);
fs.writeFileSync(path.join(root, ".cache/experiments-2026/stress.json"), JSON.stringify(out, null, 2));
console.log(
  "Checked",
  out.length,
  "swaps per mode ·",
  2 * out.length * sampleSize,
  "paired comparisons ·",
  out.filter((r) => r.verdict.startsWith("Keep")).length,
  "recommendations to keep the original",
);
