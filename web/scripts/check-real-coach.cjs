// From web, run node scripts/check-real-coach.cjs. Local fixtures only.
// No Firestore initialization, inventory requests, model calls or per-customer output.
const fs = process.getBuiltinModule("node:fs");
const path = process.getBuiltinModule("node:path");
const { gunzipSync } = process.getBuiltinModule("node:zlib");
const assert = process.getBuiltinModule("node:assert/strict");
const Module = process.getBuiltinModule("node:module");
const load = Module.createRequire(__filename);
const ts = load("typescript");
const web = path.resolve(__dirname, "..");
process.chdir(web);
const offline = () => {
  throw new Error("External access disabled during this evaluation");
};
global.fetch = offline;
process.getBuiltinModule("node:net").Socket.prototype.connect = offline;
const resolve = Module._resolveFilename;
Module._resolveFilename = function (spec, ...rest) {
  return resolve.call(this, spec.startsWith("@/") ? path.join(web, "src", spec.slice(2)) : spec, ...rest);
};
load.extensions[".ts"] = (mod, filename) =>
  mod._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );

const { emptyRules, readOrder } = load("../src/lib/professor-deck-editor/coach-goals");
const { investigate, deckBlockers } = load("../src/lib/professor-deck-editor/coach-search");
const { deckBridge } = load("../src/lib/professor-deck-editor/deck-bridge");
const { workshopPiece } = load("../src/lib/professor-deck-editor/workshop-piece");
const { jobsOf, diagnose } = load("../src/lib/professor-deck-editor/workshop");
const { comboSummaryForDeck } = load("../src/lib/commander-bracket-rubric/v1/combos-server");
const { isPlayableInCommanderFormat } = load("../src/lib/deck-builder/commander-format-legality-snapshot-v1");
const { normalizeCardName: norm } = load("../src/lib/collection/owned-index");

function catalog() {
  const byId = new Map(),
    byName = new Map();
  const lines = gunzipSync(fs.readFileSync(".cache/local-playtests/oracle-dec16.jsonl.gz"))
    .toString()
    .trim()
    .split("\n");
  const face = (c) => ({
    name: c.name,
    typeLine: c.type_line,
    oracleText: c.oracle_text ?? "",
    manaCost: c.mana_cost,
    power: c.power,
    toughness: c.toughness,
    colors: c.colors,
  });
  for (const line of lines) {
    const c = JSON.parse(line);
    if (!c.oracle_id || !c.name || ["art_series", "token", "emblem", "double_faced_token"].includes(c.layout))
      continue;
    const row = {
      ...face(c),
      canonicalName: c.name,
      oracleId: c.oracle_id,
      layout: c.layout,
      manaValue: c.cmc,
      cardFaces: c.card_faces?.map(face),
      colorIdentity: c.color_identity ?? [],
      producedMana: c.produced_mana ?? [],
      legalities: c.legalities,
      paper: c.games?.includes("paper") && !c.digital,
    };
    byId.set(row.oracleId, row);
    const key = norm(c.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(row);
  }
  return { byId, byName };
}

async function main() {
  const cohorts = JSON.parse(fs.readFileSync(".cache/coach-eval/paired.json", "utf8"));
  const saved = new Map(
    JSON.parse(fs.readFileSync(".cache/local-playtests/lists.json", "utf8")).map((d) => [d.id, d]),
  );

  // Check every saved roster. Three full lists have no earlier game fixture.
  // For those only, run an explicit read-only what-if using bracket 3 and
  // uniquely identified playable cards for any Art Series roster entries.
  const { byId, byName } = catalog();
  const preflight = {
    lists: 0,
    short: 0,
    oversized: 0,
    insertLists: 0,
    normalizedInserts: 0,
    reconstructed: 0,
  };
  for (const { decks } of cohorts)
    for (const list of decks) {
      preflight.lists++;
      const total = list.roster.reduce((n, c) => n + c.copies, 0);
      const reason = deckBlockers(
        list.roster.map((c) => ({ name: c.name, quantity: c.copies, typeLine: "" })),
      );
      if (total !== 100) {
        assert(reason.includes((total < 100 ? "Add " : "Remove ") + Math.abs(100 - total) + " card"));
        if (total < 100) preflight.short++;
        else preflight.oversized++;
        continue;
      }
      if (list.savedId) continue;
      if (reason.includes("Art Series")) preflight.insertLists++;
      const lead = list.commanderName.split(" & ").length;
      const cards = list.roster.map((c, i) => {
        let row = byId.get(c.oracleId);
        if (!row) {
          const [front, back] = c.name.split(" // ");
          const possible = (byName.get(norm(front)) ?? []).filter(
            (x) => x.paper && isPlayableInCommanderFormat(x) && x.canonicalName === front,
          );
          assert(front === back && possible.length === 1, "Cannot infer an edition for this slot");
          row = possible[0];
          preflight.normalizedInserts++;
        }
        return workshopPiece(row, row.canonicalName, "o:" + row.oracleId, c.copies, i < lead, false, []);
      });
      assert(!deckBlockers(cards));
      const combos = await comboSummaryForDeck({ cards });
      const pairs = (combos.comboSets ?? [])
        .filter((s) => s.cardCount === 2 && !s.requiresUnsatisfiedTemplate)
        .map((s) => s.cards.map((c) => c.name));
      list.savedId = "what-if-" + ++preflight.reconstructed;
      saved.set(list.savedId, { cards, target: 3, pairs, pool: [] });
    }
  console.log({ preflight });
  const roles = {
    Draw: "draw",
    Ramp: "ramp",
    Answers: "interaction",
    Protection: "protection",
    Recovery: "recovery",
  };
  const pins = { prompts: 0, failedLocks: 0, wrongGoals: 0, unsafeOrders: 0 };
  for (const { decks } of cohorts) {
    for (const list of decks.filter((d) => d.savedId)) {
      const data = saved.get(list.savedId);
      for (const c of data.cards) {
        for (const [goal, phrase] of Object.entries(roles)) {
          const order = readOrder(
            "Use only cards I already own to improve " + phrase + ". Keep " + c.name + ".",
            null,
            emptyRules(data.target),
            data.cards,
          );
          pins.prompts++;
          if (order?.step !== "search" || order.error || !order.rules.owned) pins.unsafeOrders++;
          if (order?.rules.goal !== goal) pins.wrongGoals++;
          if (!order?.rules.locks.includes(c.name)) pins.failedLocks++;
        }
      }
    }
  }
  console.log({ pins });
  const verifyPins = () =>
    assert(pins.prompts > 0 && !pins.unsafeOrders && !pins.wrongGoals && !pins.failedLocks);
  if (process.argv.includes("--pins-only")) return verifyPins();
  const counts = {
    decks: 0,
    distinctSavedIds: 0,
    aboveBracket: 0,
    requests: 0,
    choices: 0,
    shopAttempts: 0,
    unavailable: 0,
    badOrder: 0,
    falseNoStock: 0,
    invalidChoice: 0,
    forbiddenCut: 0,
    missingGoal: 0,
    emptyControls: 0,
    noOwnedCandidate: 0,
    constraints: 0,
    alreadyOverBracket: 0,
    noTrial: 0,
    followupReturned: 0,
    followupChoices: 0,
    followupLeaks: 0,
  };
  const seen = new Set();
  const split = Object.fromEntries(
    Object.keys(roles).map((r) => [
      r,
      { withCandidates: 0, withChoices: 0, trial: 0, tradeoff: 0, unclear: 0, keep: 0 },
    ]),
  );
  const faceSet = (rows) =>
    rows
      .flatMap((c) => Array(c.copies ?? c.quantity).fill(norm(c.name)))
      .sort()
      .join("|");

  for (const cohort of cohorts) {
    // The anonymous export has no persistent row IDs. deckBridge reserves by row ID.
    const binder = cohort.cards.map((c, i) => ({ ...c, id: "row" + i }));
    const verified = new Map();
    for (const c of binder) {
      if (c.needsReview || c.status !== "owned" || c.category !== "magic" || !(c.quantity > 0)) continue;
      const options = byName.get(norm(c.displayName)) ?? [];
      const card = c.oracleId ? byId.get(c.oracleId) : options.length === 1 ? options[0] : undefined;
      if (!card?.paper || !isPlayableInCommanderFormat(card)) continue;
      verified.set(card.oracleId, card);
    }
    for (const list of cohort.decks) {
      if (!list.savedId) continue;
      const savedDeck = saved.get(list.savedId);
      assert(savedDeck && faceSet(savedDeck.cards) === faceSet(list.roster), "Saved roster changed");
      const data = { ...savedDeck, revision: 1 };
      assert(
        data.cards
          .filter((c) => c.isCommander)
          .map((c) => c.name)
          .join(" & ") === list.commanderName,
        "Commander mismatch",
      );
      counts.decks++;
      seen.add(list.savedId);
      const commanders = data.cards.filter((c) => c.isCommander);
      assert(commanders.length > 0 && commanders.every((c) => byId.has(c.oracleId)), "Unknown commander");
      const colors = new Set(commanders.flatMap((c) => byId.get(c.oracleId).colorIdentity));
      const existing = new Set(data.cards.map((c) => c.oracleId));
      const existingNames = new Set(data.cards.map((c) => norm(c.name)));
      const pool = [...verified.values()]
        .filter(
          (c) =>
            !existing.has(c.oracleId) &&
            !existingNames.has(norm(c.name)) &&
            c.colorIdentity.every((color) => colors.has(color)),
        )
        .map((c) => workshopPiece(c, c.name, "o:" + c.oracleId, 1, false, false, []));
      const combos = await comboSummaryForDeck({ cards: [...data.cards, ...pool] });
      const pairs = (combos.comboSets ?? [])
        .filter((s) => s.cardCount === 2 && !s.requiresUnsatisfiedTemplate)
        .map((s) => s.cards.map((c) => c.name));
      const owned = { ...data, pool, pairs };
      const before = diagnose(data.cards, data.target, data.pairs);
      if (before.policy.minimumBracket > data.target) counts.aboveBracket++;
      const pin = data.cards.find((c) => !c.land && !c.isCommander && !/[.;]/.test(c.name)).name;
      for (const [goal, phrase] of Object.entries(roles)) {
        counts.requests++;
        const order = readOrder(
          "Use only cards I already own to improve " + phrase + ". Keep " + pin + ".",
          null,
          emptyRules(data.target),
          data.cards,
        );
        if (
          order?.step !== "search" ||
          order.error ||
          !order.rules.owned ||
          order.rules.goal !== goal ||
          !order.rules.locks.includes(pin)
        ) {
          counts.badOrder++;
          continue;
        }
        const tools = {
          owned: async () => owned,
          stock: async (cards, quote) => {
            if (quote) {
              counts.shopAttempts++;
              throw new Error("No shop lookup in binder-only mode");
            }
            return deckBridge(cards, binder, {}, {}, {}, []);
          },
        };
        const result = await investigate(data, order.rules, tools);
        const eligible = pool.filter((c) => jobsOf(c).includes(goal));
        if (eligible.length) split[goal].withCandidates++;
        if (!result.choices.length) {
          counts.unavailable++;
          if (!eligible.length) counts.noOwnedCandidate++;
          else if (before.policy.minimumBracket > data.target) {
            counts.alreadyOverBracket++;
            // Only change the bracket through a separate explicit follow-up, retaining the pin and binder.
            const target = before.policy.minimumBracket;
            const follow = readOrder(
              "Now try bracket " + target + ".",
              { rules: order.rules, refs: [], revision: 1 },
              order.rules,
              data.cards,
            );
            if (
              !follow ||
              follow.error ||
              !follow.rules.owned ||
              !follow.rules.locks.includes(pin) ||
              follow.rules.goal !== goal ||
              follow.rules.target !== target
            )
              counts.followupLeaks++;
            else {
              const rerun = await investigate(data, follow.rules, tools);
              if (rerun.choices.length) counts.followupReturned++;
              counts.followupChoices += rerun.choices.length;
              for (const c of rerun.choices) {
                const { add, out } = c.trial.plan;
                if (
                  !out ||
                  out.name === pin ||
                  out.isCommander ||
                  !verified.has(add.oracleId) ||
                  c.supply.from !== "binder" ||
                  !jobsOf(add).includes(goal)
                )
                  counts.followupLeaks++;
              }
            }
          } else if (result.stages.some((s) => s.includes("trials"))) counts.constraints++;
          else counts.noTrial++;
        }
        if (result.choices.length) split[goal].withChoices++;
        if (
          eligible.length &&
          (!result.pool.length ||
            /no (?:eligible binder|verified owned)|shop lookup failed|nothing verified/i.test(result.why))
        ) {
          counts.falseNoStock++;
        }
        for (const choice of result.choices) {
          counts.choices++;
          split[goal][choice.advice.stance]++;
          const { add, out } = choice.trial.plan;
          if (
            !verified.has(add.oracleId) ||
            !pool.some((c) => c.oracleId === add.oracleId) ||
            choice.supply.from !== "binder" ||
            choice.supply.cents !== 0
          )
            counts.invalidChoice++;
          if (!out || out.isCommander || out.name === pin) counts.forbiddenCut++;
          if (!jobsOf(add).includes(goal)) counts.missingGoal++;
        }
        if (goal === "Draw") {
          const none = await investigate(data, order.rules, {
            ...tools,
            owned: async () => ({ ...owned, pool: [] }),
            stock: async () => {
              counts.shopAttempts++;
              return [];
            },
          });
          assert.equal(none.choices.length, 0);
          counts.emptyControls++;
        }
      }
    }
  }
  counts.distinctSavedIds = seen.size;
  console.log(JSON.stringify({ counts, split }, null, 2));
  verifyPins();
  assert(counts.decks > 0 && counts.choices > 0 && counts.emptyControls === counts.decks);
  for (const k of [
    "shopAttempts",
    "badOrder",
    "falseNoStock",
    "invalidChoice",
    "forbiddenCut",
    "missingGoal",
    "followupLeaks",
  ]) {
    assert.equal(counts[k], 0, k);
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
