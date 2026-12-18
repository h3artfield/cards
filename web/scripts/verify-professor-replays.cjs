/* eslint-disable @typescript-eslint/no-require-imports */
// Exercise the production server lookup and client fingerprint against the same archived pairs.
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  ts = require("typescript");
const base = path.resolve(__dirname, "..");
const m = require("node:module"),
  resolve = m._resolveFilename;
m._resolveFilename = function (n, ...args) {
  return resolve.call(this, n.startsWith("@/") ? path.join(base, "src", n.slice(2)) : n, ...args);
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
const { fingerprint } = require("../src/lib/professor-deck-editor/experiments");
const { replayEvidence } = require("../src/lib/professor-deck-editor/replay-evidence");
const load = (p) => JSON.parse(fs.readFileSync(path.join(base, ".cache", p + ".json"), "utf8"));
const lists = load("local-playtests/lists"),
  plans = load("paired-experiments/reviewed-plans");
const games = load("experiments-2026/revised/reviewed-details");
async function main() {
  let matches = 0,
    excluded = 0;
  for (const deck of lists) {
    const before = await fingerprint(deck.cards);
    const evidence = replayEvidence([...deck.cards].reverse());
    assert.ok(evidence.every((r) => r.before === before && r.variant.valid && r.base.valid));
    assert.deepEqual(replayEvidence(deck.cards.slice(1)), []);
    for (const plan of plans.find((x) => x.id === deck.id).plans) {
      const trial = deck.cards.map((c) => (c.key === plan.out.key ? plan.add : c));
      const after = await fingerprint(trial);
      const found = evidence.filter(
        (r) => r.after === after && r.out === plan.out.name && r.add === plan.add.name,
      );
      const valid = games.filter(
        (g) => g.before === before && g.after === after && g.variant.valid && !g.caveats.length,
      );
      assert.equal(found.length, Number(!!valid.length), deck.id + " · " + plan.add.name);
      if (found.length) matches++;
      else excluded++;
    }
  }
  assert.equal(matches + excluded, 141);
  console.log("Exact replay lookup passed", { matches, excluded });
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
