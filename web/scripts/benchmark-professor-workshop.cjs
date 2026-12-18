process.chdir(require("path").resolve(__dirname, ".."));
const fs = require("fs"),
  ts = require("typescript"),
  m = require("module"),
  res = m._resolveFilename,
  path = require("path");
m._resolveFilename = function (n, ...a) {
  return res.call(this, n.startsWith("@/") ? path.join(process.cwd(), "src", n.slice(2)) : n, ...a);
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
require("node:net").Socket.prototype.connect = function () {
  throw Error("offline");
};
const { loadSemanticMapPoints } = require("../src/lib/semantic-visualization/artifact-loader");
const { normalizeOracleName } = require("../src/lib/deck-builder/golden-catalog/normalize-name");
const { workshopEvidence } = require("../src/lib/professor-deck-editor/workshop-server");
const { planChanges, diagnose } = require("../src/lib/professor-deck-editor/workshop");
const lines = (f) =>
  fs
    .readFileSync("data/milestones/" + f, "utf8")
    .trim()
    .split(/\r?\n/)
    .map((t) => JSON.parse(t));
const points = loadSemanticMapPoints();

const dir = "data/milestones/deck-rating/v1/snapshots/2026-09-25/";
const gz = (f) =>
  require("zlib")
    .gunzipSync(fs.readFileSync(dir + f))
    .toString()
    .trim()
    .split(/\r?\n/);
const catalog = {
  byOracleId: new Map(),
  byNormalizedName: new Map(),
  paperByOracleId: new Map(
    lines("catalog-shadow/catalog-paper-eligibility-identities-v1.jsonl").map((c) => [c.oracleId, c]),
  ),
};
for (const line of gz("scryfall/oracle-cards-20260924210155.jsonl.gz")) {
  const r = JSON.parse(line);
  if (["art_series", "token", "double_faced_token", "emblem", "reversible_card"].includes(r.layout)) continue;
  const c = {
    oracleId: r.oracle_id,
    canonicalName: r.name,
    oracleText: r.oracle_text || r.card_faces?.map((f) => f.oracle_text).join("\n//\n"),
    typeLine: r.type_line,
    manaCost: r.mana_cost || r.card_faces?.[0].mana_cost,
    producedMana: r.produced_mana,
    manaValue: r.cmc,
    cardFaces: [
      {
        name: r.name,
        power: r.power ?? r.card_faces?.[0]?.power,
        oracleText: r.oracle_text ?? r.card_faces?.map((f) => f.oracle_text).join("\n//\n"),
      },
    ],
    legalities: r.legalities,
    colorIdentity: r.color_identity,
    layout: r.layout,
  };
  catalog.byOracleId.set(c.oracleId, c);
  for (const n of [r.name, r.name.split(" // ")[0]]) {
    const k = normalizeOracleName(n);
    catalog.byNormalizedName.set(k, [...(catalog.byNormalizedName.get(k) || []), c]);
  }
}
const lookup = require("../scripts/lib/load-golden-catalog-index").lookupGoldenByName;
const find = (n) => lookup(catalog, n);
const decks = [];
for (const set of ["bloomburrow", "the-lost-caverns-of-ixalan", "murders-at-karlov-manor"]) {
  const file = ".cache/" + set + ".html";
  if (!fs.existsSync(file)) continue;
  for (const m of fs
    .readFileSync(file, "utf8")
    .matchAll(/<deck-list [^>]*>[\s\S]*?<main-deck>([\s\S]+?)<\/main-deck>/g)) {
    let rows = m[1]
      .trim()
      .split(/\r?\n/)
      .map((l) => {
        const [, qty, name] = l.trim().match(/^(\d+)\s+(.+)/) || [];
        return [
          find(
            name
              ?.replace(/ \[.*| \((?:Accusations|Clues|Morph|Surveil)\)/g, "")
              .replaceAll("&#39;", "'")
              .replaceAll("&amp;", "&") || "",
          ) || name,
          Number(qty),
        ];
      });
    decks.push([set, rows, 3]);
  }
}
for (const b of [3, 4]) {
  let n = 0;
  for (const line of gz("archidekt/field-b" + b + ".jsonl.gz")) {
    const row = JSON.parse(line);
    if (row.commanders.length !== 1) continue;
    const raw = JSON.parse(fs.readFileSync(dir + "archidekt/raw/" + row.archidektId + ".json", "utf8"));
    const rows = raw.cards
      .filter((c) => !c.categories?.some((k) => /^(Maybeboard|Sideboard|Considering|Companion)$/i.test(k)))
      .map((c) => [
        catalog.byOracleId.get(c.card.oracleCard.uid) || find(c.card.oracleCard.name),
        c.quantity,
      ]);
    if (rows.some(([c]) => !c) || rows.reduce((s, [, q]) => s + q, 0) !== 100) continue;
    const i = rows.findIndex(([c]) => c.canonicalName === row.commanders[0]);
    if (i < 0) continue;
    rows.unshift(...rows.splice(i, 1));
    decks.push([row.url, rows, b]);
    if (++n === 12) break;
  }
}
const { applyDeckEditOpsV1 } = require("../src/lib/professor-deck-editor/ops-v1");
const { changeOps, tunePackage } = require("../src/lib/professor-deck-editor/workshop");
fs.writeFileSync(".cache/workshop-holdout.json", JSON.stringify(decks.map((d) => d[0].split("/").pop())));
const results = [];
const { construct, leaders, favorites } = require("../src/lib/professor-deck-editor/around-server");
const { createEditableDeckFromScratchV1 } = require("../src/lib/professor-deck-editor/from-scratch-v1");
const canLead = (n) => /^Legendary .*Creature/.test(find(n)?.typeLine.split("//")[0] || "");
const assert = require("node:assert/strict");
async function testAround() {
  const run = process.argv.find((a) => /^--draft-(before|after)$/.test(a))?.slice(8);
  let index = 0;
  const tasks = require("./professor-draft-cases.json");
  for (const [names, manual] of run
    ? tasks
    : [
        [["Scute Swarm", "Harrow"]],
        [["Blood Artist", "Reassembling Skeleton"]],
        [["Doubling Season", "Hardened Scales"], "Atraxa, Praetors' Voice"],
        [["Swiftfoot Boots"], "Krenko, Mob Boss"],
        [["Solemn Simulacrum"], "Zhulodok, Void Gorger"],
        [["Sol Ring", "Island"], "Talrand, Sky Summoner"],
        [["Tatyova, Benthic Druid", "Rampant Growth"], "Tatyova, Benthic Druid"],
        [["Forest", "Island", "Plains", "Mountain", "Swamp"], "Kenrith, the Returned King"],
      ]) {
    const seeds = favorites(
      catalog,
      names.map((n) => find(n).oracleId),
      [],
    );
    const choices = leaders(catalog, seeds, canLead, []);
    const c = find(manual || choices[0].name);
    const deck = createEditableDeckFromScratchV1({
      commander: { name: c.canonicalName, oracleId: c.oracleId, colorIdentity: c.colorIdentity },
      storeSlug: "demo",
      deckId: "test",
      customerId: "demo",
      storeId: "demo",
      now: new Date().toISOString(),
    });
    const d = await construct(catalog, deck, seeds, 3, []);
    assert.equal(
      deck.cards.reduce((n, c) => n + c.copies, 0),
      99,
    );
    assert.equal(new Set(deck.cards.map((c) => c.oracleId)).size, deck.cards.length);
    assert.ok(
      seeds.every(
        (s) =>
          s.oracleId === c.oracleId ||
          deck.cards.some((x) => x.oracleId === s.oracleId && x.markerIds.includes("build-around")),
      ),
    );
    assert.ok(
      deck.cards.every((x) =>
        catalog.byOracleId.get(x.oracleId).colorIdentity.every((k) => c.colorIdentity.includes(k)),
      ),
    );
    console.log(
      names.join("+"),
      c.canonicalName,
      d.lands,
      d.score,
      d.examples.length,
      deck.cards
        .slice(names.length, names.length + 5)
        .map((x) => x.name)
        .join(" / "),
    );
    if (run) {
      const root = ".cache/builds";
      fs.mkdirSync(root, { recursive: true });
      const file = root + "/" + String(++index).padStart(2, "0") + "-" + run;
      if (run === "before") assert(!fs.existsSync(file + ".txt"), "Preserve baseline");
      const { cards } = await workshopEvidence(deck, catalog);
      if (run === "after") {
        const { blueprint } = require("../src/lib/professor-deck-editor/blueprint");
        const { goals } = blueprint(cards.filter((c) => c.isCommander || names.includes(c.name)));
        const prior = file.replace(/-after$/, "-before.json");
        const before = fs.existsSync(prior) ? JSON.parse(fs.readFileSync(prior, "utf8")).cards : null;
        d.comparison = goals.map((g) => ({
          label: g.label,
          baseline: before?.filter((c) => !c.land && !c.isCommander && g.test(c)).length,
          now: cards.filter((c) => !c.land && !c.isCommander && g.test(c)).length,
        }));
        assert.ok(d.comparison.length, "No plan recognized for " + manual);
        assert.deepEqual(
          d.comparison.map((g) => g.now),
          d.gamePlan.map((g) => g.count),
        );
        if (!c.colorIdentity.length) assert.ok(!cards.some((x) => x.name === "Arcane Signet"));
        if (!c.colorIdentity.includes("B")) assert.ok(!cards.some((x) => x.name === "Jet Medallion"));
      }
      fs.writeFileSync(file + ".json", JSON.stringify({ names, cards, d }, null, 2));
      fs.writeFileSync(
        file + ".txt",
        ["[Commander]", "1 " + c.canonicalName, "[Main]", ...d.list].join("\n") + "\n",
      );
    } else if (!manual)
      fs.writeFileSync(".cache/draft-" + names[0] + ".json", JSON.stringify({ d, deck, choices }));
  }
}
if (process.argv.includes("--build")) {
  testAround().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
} else
  (async () => {
    for (const [source, rows, b] of decks) {
      if (rows.some(([c]) => !c?.oracleId)) {
        console.log(
          "Unresolved",
          source,
          rows.filter(([c]) => !c?.oracleId),
        );
        continue;
      }
      const [[cmd], ...library] = rows;
      const deck = {
        deckId: "test",
        revision: 1,
        commander: { name: cmd.canonicalName, oracleId: cmd.oracleId, colorIdentity: cmd.colorIdentity },
        cards: library.map(([c, copies]) => ({
          name: c.canonicalName,
          cardKey: "o:" + c.oracleId,
          oracleId: c.oracleId,
          copies,
          isLand: /Land\b/.test(c.typeLine),
          board: "mainboard",
          markerIds: [],
        })),
        markers: [],
        changeLog: [],
      };
      const data = await workshopEvidence(deck, catalog),
        d = diagnose(data.cards, b, data.pairs);
      if (!d.complete) {
        console.log("Incomplete", cmd.canonicalName, d.n);
        continue;
      }
      const plans = planChanges(data, b, "Balance", [], "");
      const p = plans[0];
      let after = d;
      if (p) {
        const { ops, undo } = changeOps(p),
          apply = (deck, ops) => applyDeckEditOpsV1({ deck, ops, now: new Date(0).toISOString() });
        const result = apply(deck, ops);
        if (
          result.rejected.length ||
          JSON.stringify(apply(result.deck, undo).deck.cards) !== JSON.stringify(deck.cards)
        )
          throw Error("edit " + cmd.canonicalName);
        const updated = await workshopEvidence(result.deck, catalog);
        after = diagnose(updated.cards, b, updated.pairs);
        if (!after.complete || (after.floor > d.floor && after.floor > b))
          throw Error("regression " + cmd.canonicalName);
      }
      const stats = (r) => ({
        score: r.score,
        roles: r.groups.map((g) => g.total),
        lands: r.lands,
        early: r.early,
        third: r.third,
        floor: r.floor,
        links: r.links.length,
        curve: +r.avg.toFixed(2),
      });
      const bundle = tunePackage(data, b, "Balance", []);
      if (bundle) {
        const edit = (deck, ops) => applyDeckEditOpsV1({ deck, ops, now: new Date(0).toISOString() });
        const saved = edit(deck, bundle.ops);
        assert.equal(saved.rejected.length, 0);
        assert.deepEqual(edit(saved.deck, bundle.undo).deck.cards, deck.cards);
        const again = await workshopEvidence(saved.deck, catalog);
        const final = diagnose(again.cards, b, again.pairs);
        assert.ok(final.complete && final.score > d.score && final.floor <= Math.max(d.floor, b));
      }
      if (process.argv.includes("--export")) {
        const root = ".cache/" + (process.argv.includes("--candidate") ? "candidate" : "scratch-export");
        fs.mkdirSync(root, { recursive: true });
        const prefix = root + "/" + String(results.length + 1).padStart(2, "0");
        const changes = bundle?.swaps ?? (p ? [p] : []);
        for (const version of ["before", "after"]) {
          const lines = deck.cards.map(
            (c) =>
              c.copies +
              " " +
              ((version === "after" && changes.find((p) => p.out.name === c.name)?.add.name) || c.name),
          );
          fs.writeFileSync(
            prefix + "-" + version + ".txt",
            "[Commander]\n1 " + deck.commander.name + "\n[Main]\n" + lines.join("\n") + "\n",
          );
        }
        fs.writeFileSync(prefix + ".json", JSON.stringify({ deck, data }));
      }
      const record = {
        bundle: bundle?.swaps.map((p) => [p.out.name, p.add.name]),
        combined: bundle ? stats(bundle.report) : undefined,
        source,
        target: b,
        name: cmd.canonicalName,
        before: stats(d),
        after: stats(after),
        cuts: new Set(plans.map((p) => p.out?.name)).size,
        top: plans.slice(0, 4).map((p) => [p.out?.name, p.add.name, p.reason]),
      };
      results.push(record);
      console.log(
        record.name.split(",")[0],
        record.cuts,
        p?.out?.name,
        "->",
        p?.add.name,
        d.score,
        after.score,
      );
      if (!process.argv.includes("--revised") && bundle && results.filter((r) => r.bundle).length === 1)
        fs.writeFileSync(".cache/workshop-published.json", JSON.stringify({ deck, data }));
    }
    fs.writeFileSync(
      process.argv.includes("--candidate")
        ? ".cache/professor-candidate.json"
        : process.argv.includes("--review")
          ? ".cache/professor-review.json"
          : process.argv.includes("--final")
            ? ".cache/professor-final.json"
            : process.argv.includes("--revised")
              ? ".cache/professor-revised.json"
              : ".cache/professor-benchmark.json",
      JSON.stringify(results, null, 2),
    );
  })().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
