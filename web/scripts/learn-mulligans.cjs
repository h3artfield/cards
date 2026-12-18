/* eslint-disable @typescript-eslint/no-require-imports */
// From web: node scripts/learn-mulligans.cjs [players root] [--write]
// Offline only. Ignore generated rationales, deck outcome, player, persona and hidden cards.
const fs = require("node:fs"),
  path = require("node:path"),
  ts = require("typescript"),
  { createHash } = require("node:crypto");
const root = path.resolve(__dirname, ".."),
  players = path.resolve(
    process.argv.slice(2).find((x) => !x.startsWith("--")) || path.join(root, "../../players"),
  );
const read = (f) => fs.readFileSync(path.join(players, f), "utf8");
const readLines = (f, callback, keep = () => true) => {
  for (const line of read(f).split(/\r?\n/)) if (line.trim() && keep(line)) callback(JSON.parse(line));
};
const league = new Set(),
  labels = new Map(),
  reject = new Set(Object.keys(JSON.parse(read("league/excluded.json"))));
readLines("league/results.jsonl", (x) => league.add(x.matchId));
for (const file of ["invalid", "interrupted"])
  readLines("league/" + file + ".jsonl", (x) => reject.add(x.run || x.matchId));
for (const f of fs.readdirSync(path.join(players, "teach/labels")).sort())
  if (f.endsWith(".jsonl"))
    readLines("teach/labels/" + f, (x) => {
      const prev = labels.get(x.id);
      if (prev !== undefined && prev?.actionId !== x.actionId) labels.set(x.id, null);
      else labels.set(x.id, { actionId: x.actionId, quality: x.quality });
    });
const cards = new Map();
for (const line of require("node:zlib")
  .gunzipSync(fs.readFileSync(path.join(root, ".cache/local-playtests/oracle-dec16.jsonl.gz")))
  .toString()
  .trim()
  .split("\n")) {
  const c = JSON.parse(line),
    a = c.card_faces?.[0] ?? c;
  const p = {
    name: c.name,
    typeLine: c.type_line || "",
    oracleText: c.oracle_text || a.oracle_text || "",
    manaCost: a.mana_cost || "",
    mv: c.cmc,
    produces: c.produced_mana || [],
    land: /\bland\b/i.test(a.type_line),
    flexLand: c.layout === "modal_dfc" && /land/i.test(c.card_faces[1].type_line),
    roles: [],
  };
  cards.set(c.name, p);
  if (c.name !== a.name && !cards.has(a.name)) cards.set(a.name, p);
}
const m = require("node:module"),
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
const { openerFeatures, adviseHand } = require("../src/lib/professor-deck-editor/experiments.ts");
const rows = [],
  seen = new Set(),
  stats = { first: 0, excluded: 0, unknown: 0, duplicate: 0 };
readLines(
  "teach/queue.jsonl",
  (r) => {
    if (r.kind !== "mulligan") return;
    const a = r.packet.legalActions;
    if (a.length !== 2 || !a.some((x) => /bottoms no cards/i.test(x.label))) return;
    stats.first++;
    const t = labels.get(r.id),
      label = a.find((x) => x.id === t?.actionId)?.label;
    if (!["clear", "close"].includes(t?.quality) || !label || !league.has(r.match) || reject.has(r.match)) {
      stats.excluded++;
      return;
    }
    const zones = r.packet.observation.players.find((x) => x.seat === r.seat).zones;
    const hand = zones.Hand.visible.map((c) => cards.get(c.name));
    if (hand.length !== 7 || hand.some((c) => !c)) {
      stats.unknown++;
      return;
    }
    const key = hand
      .map((c) => c.name)
      .sort()
      .join("|");
    if (seen.has(key)) {
      stats.duplicate++;
      return;
    }
    seen.add(key);
    rows.push({
      hand: hand.map((c) => c.name),
      leader: zones.Command.visible.find((c) => c.commander && cards.has(c.name))?.name,
      lands: hand.filter((c) => c.land || c.flexLand).length,
      match: r.match,
      group: createHash("sha256").update(r.match).digest()[0] % 5,
      clear: t.quality === "clear",
      features: openerFeatures(hand),
      keep: +/^Keep/i.test(label),
      rule: +(adviseHand(hand, [], 0, false, []).call !== "Consider a mulligan"),
    });
  },
  (line) => line.includes("mulligan"),
);
// Fixed ridge penalty and 5 game-group folds. Each validation forecast excludes every seat in its game.
const dot = (a, b) => a.reduce((v, x, i) => v + x * b[i], 0);
const predict = (w, x) => 1 / (1 + Math.exp(-dot(w, x)));
function fit(data) {
  const w = data[0].features.map(() => 0);
  for (let i = 0; i < 900; i++) {
    const grad = w.map((v, k) => (k ? 2 * v : 0));
    for (const r of data) {
      const err = predict(w, r.features) - r.keep;
      w.forEach((_, j) => (grad[j] += err * r.features[j]));
    }
    w.forEach((_, j) => (w[j] -= (0.24 * grad[j]) / data.length));
  }
  return w.map((x) => +x.toFixed(6));
}
for (let i = 0; i < 5; i++) {
  const w = fit(rows.filter((r) => r.group !== i));
  for (const r of rows.filter((r) => r.group === i)) r.pred = predict(w, r.features);
}
function score(set) {
  const count = (f) => set.filter(f).length;
  return {
    hands: set.length,
    keeps: count((r) => r.keep),
    rule: count((r) => r.keep === r.rule),
    learned: count((r) => r.keep === +(r.pred >= 0.5)),
    missedMulligans: count((r) => !r.keep && r.pred >= 0.5),
    missedKeeps: count((r) => r.keep && r.pred < 0.5),
  };
}
const result = {
  stats,
  matches: new Set(rows.map((r) => r.match)).size,
  all: score(rows),
  clear: score(rows.filter((r) => r.clear)),
  strong: score(rows.filter((r) => r.pred <= 0.25 || r.pred >= 0.75)),
  weights: fit(rows),
};
console.log(result);
const grouped = new Map(),
  duels = new Map();
const count = (r, x) => {
  r.seen++;
  r.kept += x.keep;
  r.clear += +x.clear;
  r.games.add(x.match);
};
for (const r of rows) {
  const key = r.lands + "-" + Number(!!r.features[3]);
  if (!grouped.has(key)) grouped.set(key, { games: new Set(), seen: 0, kept: 0, clear: 0, examples: [] });
  const g = grouped.get(key);
  count(g, r);
  if (r.clear && r.leader && !g.examples.some((e) => e.keep === r.keep))
    g.examples.push({ keep: r.keep, hand: r.hand, leader: r.leader });
}
const counted = new Set(),
  house = new Set(JSON.parse(fs.readFileSync(path.join(root, ".cache/experiments-2026/house.json"), "utf8")));
readLines(
  "teach/queue.jsonl",
  (r) => {
    if (
      house.has(r.match) ||
      !league.has(r.match) ||
      reject.has(r.match) ||
      counted.has(r.id) ||
      !["priority", "attack", "block", "target"].includes(r.kind)
    )
      return;
    const label = labels.get(r.id);
    if (!label || !["clear", "close"].includes(label.quality)) return;
    const actions = r.packet.legalActions.filter((x) => x.legality === "legal");
    if (!actions.some((x) => x.id === label.actionId) || actions.length < 2) return;
    counted.add(r.id);
    const pattern = {
      priority: /^Cast (.+?) #\d+ from Hand\b/,
      target: /^Target (.+?) #\d+ \[Battlefield\]/,
      attack: /^Attack Seat \d+ with (.+?) #\d+/,
      block: /^Block .+? #\d+ with (.+?) #\d+/,
    }[r.kind];
    const names = new Map();
    for (const a of actions) {
      const n = pattern.exec(a.label)?.[1],
        c = cards.get(n);
      if (!c || c.land) continue;
      names.set(c.name, !!names.get(c.name) || a.id === label.actionId);
    }
    for (const [name, selected] of names) {
      if (!duels.has(name)) duels.set(name, new Map());
      const byRole = duels.get(name);
      if (!byRole.has(r.kind)) byRole.set(r.kind, { games: new Set(), seen: 0, kept: 0, clear: 0 });
      count(byRole.get(r.kind), { match: r.match, keep: +selected, clear: label.quality === "clear" });
    }
  },
  (line) => /priority|attack|block|target/.test(line),
);
// Keep only a single unblocked attacker, one legal blocker and an explicit pass.
// This is a position excerpt. No hidden information or freeform teacher explanations.
const drills = [],
  dupes = new Set();
readLines(
  "teach/queue.jsonl",
  (r) => {
    if (r.kind !== "block" || house.has(r.match) || !league.has(r.match) || reject.has(r.match)) return;
    const t = labels.get(r.id);
    if (!t || !["clear", "close"].includes(t.quality)) return;
    const a = r.packet.legalActions.filter((c) => c.legality === "legal");
    if (a.length !== 2 || !a.find((c) => c.id === t.actionId)) return;
    const pass = a.find((c) => /^(?:No blocks|Finish declaring blockers)/i.test(c.label));
    const block = a.find((c) => /^Block[: ]/i.test(c.label));
    if (!block || !pass) return;
    const o = r.packet.observation;
    if (o.combat.length !== 1 || o.combat[0].blockers.length || o.combat[0].defender !== "seat:" + r.seat)
      return;
    const you = o.players.find((p) => p.seat === r.seat),
      ids = block.label.match(/#\d+/g);
    if (ids?.length !== 2 || +ids[0].slice(1) !== o.combat[0].attacker) return;
    const attacker = o.players
      .flatMap((p) => p.zones?.Battlefield?.visible ?? [])
      .find((c) => c.id === o.combat[0].attacker);
    const defender = you?.zones?.Battlefield?.visible?.find((c) => c.id === +ids[1].slice(1));
    if (!defender) return;
    const leader =
      you.zones.Command?.visible?.find((c) => c.commander && cards.has(c.name))?.name ||
      you.zones.Battlefield.visible.find((c) => c.commander && cards.has(c.name))?.name;
    if (
      !attacker ||
      !defender ||
      !leader ||
      !cards.has(attacker.name) ||
      !cards.has(defender.name) ||
      ![attacker.power, attacker.toughness, defender.power, defender.toughness, you.life].every(
        Number.isInteger,
      ) ||
      attacker.power < 1 ||
      you.life < 1
    )
      return;
    const key = attacker.name + "|" + defender.name;
    if (dupes.has(key)) return;
    dupes.add(key);
    const publicFace = (c) => ({
      name: c.name,
      power: c.power,
      toughness: c.toughness,
      traits: [
        ...new Set(
          (c.oracle || "")
            .toLowerCase()
            .match(
              /\b(?:trample|double strike|first strike|infect|deathtouch|indestructible|lifelink|wither|flying|reach|vigilance)\b/g,
            ) ?? [],
        ),
      ],
    });
    drills.push({
      leader,
      life: you.life,
      attack: publicFace(attacker),
      defend: publicFace(defender),
      block: t.actionId === block.id,
      close: t.quality === "close",
    });
  },
  (l) => l.includes("block"),
);
console.log("Practice positions", drills.length, drills.slice(0, 1));
const cohorts = Object.fromEntries(
  [...grouped].filter(([, g]) => g.games.size >= 5).map(([k, v]) => [k, { ...v, games: v.games.size }]),
);
const choices = [...duels]
  .flatMap(([name, roles]) =>
    [...roles]
      .filter(([, g]) => g.games.size >= 3 && g.kept > 0)
      .map(([kind, g]) => ({ name, kind, games: g.games.size, selected: g.kept, menus: g.seen })),
  )
  .sort((a, b) => b.games - a.games || b.selected - a.selected);
const data = { cohorts, choices, drills };
console.log(
  "Decisions",
  counted.size,
  "groups",
  Object.keys(cohorts),
  "card contexts",
  choices.length,
  choices.slice(0, 3),
);
if (process.argv.includes("--write")) {
  fs.writeFileSync(
    path.join(root, "src/lib/professor-deck-editor/players-study.json"),
    JSON.stringify({ evaluated: result.all.hands, games: result.matches, ...data }, null, 1) + "\n",
  );
  fs.mkdirSync(path.join(root, ".cache/experiments-2026"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".cache/experiments-2026/mulligan-study.json"),
    JSON.stringify(result, null, 2) + "\n",
  );
}
