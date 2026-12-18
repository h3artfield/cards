/* eslint-disable @typescript-eslint/no-require-imports */
// Run from web: node scripts/test-saved-experiments.cjs [label]. Offline fixtures only.
const fs = require("node:fs"),
  path = require("node:path"),
  ts = require("typescript"),
  m = require("node:module"),
  res = m._resolveFilename;
const base = path.resolve(__dirname, ".."),
  source = path.join(base, ".cache/local-playtests/lists.json"),
  dest = path.join(base, ".cache/paired-experiments");
fs.mkdirSync(dest, { recursive: true });
const tag = process.argv[2] || "current";
if (!/^[a-z0-9-]+$/.test(tag)) throw Error("Invalid label");
const save = (kind, data) =>
  fs.writeFileSync(path.join(dest, tag + "-" + kind + ".json"), JSON.stringify(data, null, 2) + "\n");
m._resolveFilename = function (n, ...a) {
  return res.call(this, n.startsWith("@/") ? path.join(base, "src", n.slice(2)) : n, ...a);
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
global.fetch = async () => {
  throw Error("External traffic disabled");
};
const { planChanges } = require("../src/lib/professor-deck-editor/workshop");
const { listKey } = require("../src/lib/professor-deck-editor/matched-hands");
const lists = JSON.parse(fs.readFileSync(source));
const experiments = lists.map((d) => {
  const raw = planChanges(d, d.target, "Balance", [], "");
  const names = new Set();
  const candidates = raw.filter((p) => p.out && !names.has(p.add.name) && names.add(p.add.name)).slice(0, 3);
  return {
    id: d.id,
    key: listKey(d.cards),
    target: d.target,
    leaders: d.cards.filter((c) => c.isCommander).map((c) => c.name),
    plans: candidates,
  };
});
save("plans", experiments);

const { parse, cost, mulligan, simulate } = require("./lib/opener-engine.cjs"),
  assert = require("node:assert/strict");
const byId = new Map();
const wanted = new Set([
  ...lists.flatMap((d) => d.cards.map((c) => c.oracleId)),
  ...experiments.flatMap((d) => d.plans.map((p) => p.add.oracleId)),
]);
const raw = require("node:zlib")
  .gunzipSync(fs.readFileSync(path.join(base, ".cache/local-playtests/oracle-dec16.jsonl.gz")))
  .toString("utf8");
for (const row of raw.trim().split("\n")) {
  const card = JSON.parse(row);
  if (wanted.has(card.oracle_id)) byId.set(card.oracle_id, parse(card));
}
const cardFor = (c) => {
  const p = byId.get(c.oracleId);
  assert.ok(p, c.name + " not in December catalog");
  return p;
};
const rounds = Number(process.argv[3] ?? 4096);
assert.ok(Number.isInteger(rounds) && rounds >= 10 && rounds <= 50000);
const results = [];
for (const d of experiments) {
  const input = lists.find((x) => x.id === d.id);
  const leaders = input.cards.filter((c) => c.isCommander).map(cardFor);
  const cmd = { ...leaders[0], identity: leaders.reduce((mask, v) => mask | v.identity, 0) };
  // No printed mana cost means commander access is unmodeled; never treat as free.
  const manaCost = cmd.spell?.mv ?? null;
  if (!cmd.spell) cmd.spell = cost("{12}");
  const skipCommander = manaCost === null;
  const lib = input.cards.filter((c) => !c.isCommander).flatMap((c) => Array(c.quantity).fill(c));
  assert.equal(lib.length + leaders.length, 100);
  const before = lib.map(cardFor);
  const next = d.plans.map((p) => {
    const a = lib.map((c) => cardFor(c.key === p.out.key ? p.add : c));
    assert.equal(a.filter((c, i) => c !== before[i]).length, 1, "one slot at a time");
    return a;
  });
  const output = d.plans.map(({ out, add }) => ({ out: out.name, add: add.name, metrics: {}, examples: {} }));
  for (let i = 0; i < rounds; i++) {
    const seed = (0x54bdc574 ^ Math.imul(Number(d.id), 192607) ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
    const x = simulate(before, cmd, seed, true);
    next.forEach((deck, j) => {
      const y = simulate(deck, cmd, seed, true);
      for (const k of Object.keys(x)) {
        if (skipCommander && ["onCurve", "turn4", "turn6"].includes(k)) continue;
        const m = (output[j].metrics[k] ??= { a: 0, b: 0, gained: 0, lost: 0 });
        m.a += +x[k];
        m.b += +y[k];
        m.gained += +(!x[k] && y[k]);
        m.lost += +(x[k] && !y[k]);
        if (x[k] && !y[k] && !output[j].examples[k])
          output[j].examples[k] = {
            seed,
            initial: mulligan(before, seed).hand.map((c) => c.name),
            candidate: mulligan(deck, seed).hand.map((c) => c.name),
          };
      }
    });
  }
  for (const row of output) {
    for (const m of Object.values(row.metrics)) {
      const diff = (m.b - m.a) / rounds;
      m.before = (100 * m.a) / rounds;
      m.after = (100 * m.b) / rounds;
      m.delta = 100 * diff;
      m.halfWidth = 196 * Math.sqrt(Math.max(0, (m.gained + m.lost) / rounds - diff * diff) / (rounds - 1));
    }
  }
  results.push({ id: d.id, key: d.key, leaders: d.leaders, manaCost, rounds, output });
}
save("results", results);
console.log(
  results.length +
    " decks and " +
    results.flatMap((d) => d.output).length +
    " experiments of " +
    rounds +
    " pairs.",
);
