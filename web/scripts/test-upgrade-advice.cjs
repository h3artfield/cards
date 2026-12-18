/* eslint-disable @typescript-eslint/no-require-imports */
// Offline: node scripts/test-upgrade-advice.cjs [--saved]. No account access or Forge jobs.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  ts = require("typescript"),
  mod = require("node:module");
const web = path.resolve(__dirname, ".."),
  base = path.join(web, ".cache/experiments-2026/revised");
const resolve = mod._resolveFilename;
mod._resolveFilename = function (n, ...args) {
  return resolve.call(this, n.startsWith("@/") ? path.join(web, "src", n.slice(2)) : n, ...args);
};
require.extensions[".ts"] = (m, file) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText,
    file,
  );
global.fetch = async () => {
  throw Error("offline only");
};
const {
  decision,
  upgradeAdvice,
  runExperiments,
  paymentPath,
  tradeoff,
} = require("../src/lib/professor-deck-editor/experiments");
const { drawLimit } = require("../src/lib/professor-deck-editor/draw-quality");
const { gameSignature } = require("../src/lib/professor-deck-editor/replay-evidence");
const { planChanges, jobsOf } = require("../src/lib/professor-deck-editor/workshop");
const read = (name) => JSON.parse(fs.readFileSync(path.join(base, name), "utf8"));
function saved() {
  const lists = read("../../local-playtests/lists.json"),
    proposals = read("reviewed-plans.json"),
    trials = read("reviewed-details.json"),
    activity = read("reviewed-activity.json");
  const rows = [];
  const library = new Map(lists.flatMap((d) => d.cards.map((c) => [c.name, c])));
  const all = new Map(lists.flatMap((d) => [...d.cards, ...d.pool].map((c) => [c.name, c])));
  for (const name of [
    "Frantic Search",
    "Brainstorm",
    "Faithless Looting",
    "Faldorn, Dread Wolf Herald",
    "Opt",
    "Mind Stone",
    "Thrill of Possibility",
    "Charming Scoundrel",
  ]) {
    const c = all.get(name);
    assert(c && drawLimit(c), "missed limited draw on " + name);
    assert.deepEqual(paymentPath(c, "Draw"), []);
  }
  for (const name of [
    "Esper Sentinel",
    "Shorikai, Genesis Engine",
    "Baleful Strix",
    "Skullclamp",
    "Jace, the Mind Sculptor",
    "Rite of Harmony",
    "Great Intelligence's Plan",
    "Plumb the Forbidden",
  ]) {
    const c = all.get(name);
    assert(c && !drawLimit(c), "blocked a real source on " + name);
    assert(paymentPath(c, "Draw").length, "missing draw path on " + name);
  }
  const tagged = Array.from(library.values()).filter((c) => jobsOf(c).includes("Draw"));
  console.log("Unique saved Draw tags", tagged.length, "limited", tagged.filter(drawLimit).length);
  for (const d of lists) {
    const batch = proposals.find((v) => v.id === d.id).plans;
    const seen = new Set();
    const current = planChanges(d, d.target, "Balance", [], "")
      .filter((p) => p.out && !seen.has(p.add.name) && seen.add(p.add.name))
      .slice(0, 3);
    const ids = (p) => [p.out.oracleId, p.add.oracleId];
    assert.deepEqual(current.map(ids), batch.map(ids), "The saved proposal rankings changed");
    const results = runExperiments(d, batch, d.target, "Combo", 4);
    assert.equal(results.length, 3);
    for (const r of results) {
      const before = gameSignature(d.cards),
        after = gameSignature(r.cards);
      const t = trials.find((x) => x.before === before && x.after === after);
      assert(t, "unknown trial");
      const act = activity.find((x) => x.id === d.id && x.base.name === t.out && x.variant.name === t.add);
      const reason = decision(r, "Balance");
      const a = upgradeAdvice(r, "Balance");
      const drawRisk = drawLimit(r.plan.add);
      const drawAdvice = upgradeAdvice(r, "Draw");
      if (drawRisk) {
        assert.equal(drawAdvice.stance, "keep");
        assert(drawAdvice.risks.includes(drawRisk));
        assert.equal(r.metrics.find((m) => m.label === "Draw").plus, 0, "a filter cannot generate net draw");
      }
      const { stance, risks } = a;
      assert(!(stance === "trial" && risks.length));
      assert(!(stance === "trial" && a.losses.length));
      assert.equal(typeof reason, "string");
      for (const goal of ["Draw", "Recovery", "Ramp", "Protection", "Answers", "Connections", "Bracket"]) {
        const request = upgradeAdvice(r, goal);
        if (request.stance === "trial") {
          assert(!request.risks.length);
          assert(
            goal === "Bracket"
              ? r.newFloor < r.oldFloor
              : goal === "Connections"
                ? r.gained.length > r.lost.length
                : request.gains.includes(goal),
          );
        }
      }
      const inputs = { id: d.id, out: t.out, add: t.add, before, after, metrics: r.metrics, seen: r.seen };
      rows.push({
        ...inputs,
        stance,
        reason,
        warning: r.warning,
        risks,
        analysis: a.reason,
        drawRisk,
        drawAdvice,
        cutObserved: !!act?.base.observed,
        addObserved: !!act?.variant.observed,
        matched: !!t.base.valid,
        diagnostic: !!t.caveats.length,
      });
    }
  }
  const count = (arr) => arr.reduce((agg, r) => ({ ...agg, [r.stance]: (agg[r.stance] || 0) + 1 }), {});
  const tag = "after-draw";
  assert.equal(rows.length, 141);
  const oldFile = path.join(base, "advice-before-draw.json");
  if (fs.existsSync(oldFile)) {
    const before = read("advice-before-draw.json");
    const sample = ({ id, out, add, before, after, metrics, seen }) => ({
      id,
      out,
      add,
      before,
      after,
      metrics: metrics.filter((m) => m.label !== "Draw"),
      seen,
    });
    assert.deepEqual(rows.map(sample), before.map(sample), "rank, card identity or paired draws changed");
    const draw = (r) => r.metrics.find((m) => m.label === "Draw");
    const changed = rows.filter((r, i) => JSON.stringify(draw(r)) !== JSON.stringify(draw(before[i])));
    const limited = rows
      .map((r, i) => ({ r, prior: draw(before[i]).plus, now: draw(r).plus }))
      .filter(({ r }) => r.drawRisk);
    console.log(
      "Before",
      count(before),
      "All 141 original ranks, draw positions and non-Draw metrics preserved.",
    );
    console.log(
      "Revised Draw rows",
      changed.length,
      "Limited additions",
      limited.map(({ r, prior, now }) => [r.add, prior, now]),
    );
  }
  fs.writeFileSync(path.join(base, "advice-" + tag + ".json"), JSON.stringify(rows, null, 2));
  console.log({
    tag,
    all: count(rows),
    cutObserved: count(rows.filter((t) => t.cutObserved)),
    bothObserved: count(rows.filter((t) => t.cutObserved && t.addObserved)),
    matched: count(rows.filter((t) => t.matched && !t.diagnostic)),
  });
}
function guardTests() {
  const piece = (name, oracleText, extra = {}) => ({
    name,
    oracleId: name,
    key: name,
    typeLine: "Creature",
    quantity: 1,
    roles: [],
    isCommander: false,
    land: false,
    mv: 2,
    manaCost: "{2}",
    oracleText,
    ...extra,
  });
  const cut = piece("Old", "");
  const add = piece("New", "Draw a card.");
  const change = (label, plus = 60, minus = 0) => ({
    label,
    plus,
    minus,
    before: 500,
    after: 500 + plus - minus,
  });
  const trial = {
    plan: { out: cut, add },
    cards: [add],
    gained: [],
    lost: [],
    losses: [],
    metrics: [change("Draw")],
    seen: 190,
    oldFloor: 3,
    newFloor: 3,
  };
  const advice = (r = {}, goal = "Draw") => upgradeAdvice({ ...trial, ...r }, goal);
  assert.equal(advice().stance, "trial");
  assert.equal(advice({}, "Answers").stance, "unclear");
  assert.equal(advice({}, "Connections").stance, "unclear");
  assert.equal(advice({}, "Bracket").stance, "unclear");
  assert.equal(advice({ newFloor: 2 }, "Bracket").stance, "trial");
  assert.equal(advice({ newFloor: 4 }).stance, "keep");
  assert.equal(advice({ gained: ["A", "B"] }, "Connections").stance, "trial");
  assert.equal(advice({ metrics: [change("Draw", 1, 0)] }).stance, "unclear");
  assert.equal(advice({ metrics: [change("Draw", 2, 60)] }).stance, "keep");
  assert.equal(advice({ metrics: [change("MV 0–2 creature")] }, "Balance").stance, "unclear");
  assert.equal(advice({ metrics: [change("Draw"), change("Answers", 0, 70)] }).stance, "tradeoff");
  assert.equal(advice({ seen: 2048 }).stance, "tradeoff");
  const finalAnswer = piece("Only answer", "Destroy target creature.");
  assert.equal(advice({ plan: { out: finalAnswer, add } }).stance, "keep");
  const test = (original, replacement, pattern) => {
    const from = piece("One", original);
    const to = piece("Two", replacement);
    const warning = tradeoff(from, to);
    assert.match(warning, pattern);
    const a = advice({ plan: { out: from, add: to }, cards: [to], warning });
    assert.notEqual(a.stance, "trial");
    assert(a.risks.includes(warning));
  };
  test(
    "Each player discards their hand, then draws seven cards.",
    "Discard a card, then draw a card.",
    /refill/,
  );
  test(
    "Search your library for an enchantment card, reveal it, then shuffle.",
    "Search your library for a Plains card.",
    /enchantment/,
  );
  test("Evoke—Exile a white card from your hand.", "Exile target creature.", /evoke/);
  test("Flying, vigilance, lifelink", "Flying, vigilance", /lifelink/);
  test("Reach\\nDeathtouch", "Deathtouch\\n{T}: Add {C}.", /reach/);
  test("Take an extra turn after this one.", "Draw a card.", /extra turn/);
  test("Equipped creature can't be blocked and has shroud.", "Trample", /unblockable/);
  test(
    "At the beginning of combat, create a 1\/1 creature token.",
    "Whenever another creature you control dies, create a Treasure token.",
    /token maker/,
  );
  test(
    "Search your library for a creature card and put it onto the battlefield.",
    "Search your library for a creature card and put it into your hand.",
    /directly/,
  );
  test(
    "When this creature enters, create five 1/1 creature tokens with flying.",
    "Sacrifice an artifact: Add {C}.",
    /flying token army/,
  );
  assert.equal(tradeoff(piece("A", "Reach"), piece("B", "Flying")), "");
  assert.equal(tradeoff(piece("A", "Search your library for a basic land card."), add), "");
  assert.equal(tradeoff(piece("A", "Draw two cards."), piece("B", "Draw two cards.")), "");
  const leader = piece(
    "Pilot",
    "Whenever a creature you control deals combat damage to a player, that player gets two poison counters.",
    { isCommander: true },
  );
  const threat = piece(
    "Attacker",
    "Trample\nToxic 1\nWhenever this creature deals combat damage to a player, proliferate.",
  );
  const gear = piece("Gear", "Equipped creature can't be blocked and has shroud.");
  const alt = advice(
    {
      cards: [leader, threat],
      plan: { out: gear, add: threat },
      metrics: [],
      warning: tradeoff(gear, threat),
    },
    "Balance",
  );
  assert.equal(alt.stance, "tradeoff");
  assert.match(alt.reason, /toxic and then proliferate/);
  assert.match(alt.reason, /unblockable/);
  const spell = (s) => piece("Example", s, { typeLine: "Instant" });
  assert.match(drawLimit(spell("Scry 2. Draw a card.")), /replaces/);
  assert.match(
    drawLimit(spell("Its controller may draw up to two cards.\nYou draw a card.")),
    /replaces/,
  );
  assert.match(
    drawLimit(
      spell("Draw three cards, then put two cards from your hand on top of your library in any order."),
    ),
    /library/,
  );
  assert.match(
    drawLimit(spell("As an additional cost to cast this spell, discard a card.\nDraw two cards.")),
    /cost/,
  );
  assert.match(drawLimit(spell("Draw two cards, then discard two cards.")), /discard/);
  assert.match(
    drawLimit(
      piece("Filter", "{T}, Discard a card: Exile the top card of your library. You may play it this turn."),
    ),
    /exiled/,
  );
  assert.match(drawLimit(piece("Relic", "{1}, Sacrifice this artifact: Draw a card.")), /Sacrificing/);
  assert.equal(drawLimit(spell("Draw two cards.")), null);
  assert.equal(drawLimit(spell("Draw three cards, then discard a card.")), null);
  assert.equal(drawLimit(spell("Whenever you cast a spell this turn, draw a card.")), null);
  assert.equal(drawLimit(piece("Lookout", "{T}: Draw two cards, then discard a card.")), null);
  assert.equal(drawLimit(piece("Ally", "Whenever an opponent discards a card, draw a card.")), null);
  assert.equal(drawLimit(piece("Ally", "When this creature enters, draw a card.")), null);
  const mixed = piece("Choice", "{T}: Draw a card, then discard a card.\n{3}, {T}: Draw a card.");
  assert.equal(drawLimit(mixed), null);
  assert.deepEqual(
    paymentPath(mixed, "Draw").map((s) => s.mv),
    [2, 3],
  );
  const filter = spell("Draw two cards, then discard two cards.");
  const protectedDraw = advice({ plan: { out: add, add: filter }, cards: [filter] });
  assert.equal(protectedDraw.stance, "keep");
  assert.match(protectedDraw.reason, /discard/);
  const cards = [
    piece("Leader", "", { isCommander: true }),
    piece("Forest", "", { typeLine: "Basic Land — Forest", land: true, quantity: 37 }),
    cut,
    piece("Other", "", { quantity: 61 }),
  ];
  const [filtered, real] = runExperiments(
    { cards, revision: 1, pool: [], pairs: [] },
    [
      { out: cut, add: filter },
      { out: cut, add: spell("Draw two cards.") },
    ],
    3,
    "Combo",
    4,
  );
  assert.equal(filtered.metrics.find((m) => m.label === "Draw").plus, 0);
  assert.ok(real.metrics.find((m) => m.label === "Draw").plus > 0);
  console.log("Upgrade advice guards passed");
}
guardTests();
if (process.argv.includes("--saved")) saved();
