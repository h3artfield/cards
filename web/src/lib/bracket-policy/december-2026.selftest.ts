/** Offline integration checks. Uses only bundled identities and local CommanderSpellbook artifacts. */
import assert from "node:assert/strict";
import { assessCommanderBracket, BRACKET_NAMES, GAME_CHANGER_CATEGORIES } from "./december-2026";
import { loadCommanderGameChangerSnapshot } from "../commander-strategy/model-c/game-changer-snapshot-v1";
import { measurePlanBracket } from "../deck-rating/v1/plan-bracket-v1";
import { classifyCommanderBracketV1 } from "../commander-bracket-rubric/v1";
import { isPlayableInCommanderFormat } from "../deck-builder/commander-format-legality-snapshot-v1";
import { isSoleCommanderPoolCandidate } from "../deck-builder/commander-pool-eligibility";
import { PROFESSOR_BREW_BRACKET_OPTIONS } from "../deck-synthesis/professor-brew-bracket-v4-v1";
import { getBracketPolicy } from "./bracket-policy-v1";
import { loadCommanderBracketPolicyV49 } from "../deck-synthesis/professor-bracket-policy-v4-9-v1";

async function check() {
  const snapshot = loadCommanderGameChangerSnapshot();
  assert.equal(snapshot.cards.length, 59);
  assert.equal(new Set(snapshot.oracleIds).size, 59);
  assert.deepEqual(
    Object.values(GAME_CHANGER_CATEGORIES).map((v) => v.length),
    [17, 15, 11, 12, 4],
  );
  assert.deepEqual(
    PROFESSOR_BREW_BRACKET_OPTIONS.map((o) => o.label),
    Object.entries(BRACKET_NAMES).map(([b, n]) => "Bracket " + b + " — " + n),
  );
  for (const { value } of PROFESSOR_BREW_BRACKET_OPTIONS) {
    const policy = loadCommanderBracketPolicyV49(value);
    assert.equal(policy.name, BRACKET_NAMES[value]);
    assert.equal(policy.gameChangerMax, getBracketPolicy(value).hardRules.gameChangerMax);
  }
  assert.deepEqual(
    assessCommanderBracket(
      ["Biorhythm", "Coalition Victory", "Consecrated Sphinx", "Panoptic Mirror", "Sol Ring"],
      2,
    ).gameChangers,
    [],
  );
  assert.equal(
    assessCommanderBracket(
      ["Tergrid, God of Fright // Tergrid's Lantern", "Gaea’s Cradle", "  Mox   Opal"],
      3,
    ).gameChangers.length,
    3,
  );
  const cases: [string[], number][] = [
    [["Sol Ring"], 2],
    [["Entomb", "Griselbrand", "Mana Drain"], 3],
    [["Gaea's Cradle"], 4],
    [["Mox Opal", "Mox Amber", "Gemstone Caverns", "Griselbrand", "Sylvan Primordial", "Farewell"], 4],
    [["Mox Opal", "Mox Amber", "Gemstone Caverns", "Ancient Tomb"], 5],
    [["Mana Drain", "Entomb", "Farewell", "Crop Rotation", "Smothering Tithe", "Force of Will", "Gamble"], 5],
    [["Thassa's Oracle", "Tainted Pact"], 4],
    [["Sanguine Bond", "Exquisite Blood"], 4],
    [["Time Warp"], 2],
    [["Time Warp", "Temporal Mastery"], 4],
    [["Time Stretch"], 4],
    [["Armageddon"], 5],
  ];
  for (const [names, expected] of cases) {
    const cards = names.map((name) => ({
      name,
      oracleId: snapshot.cards.find((c) => c.canonicalName === name)?.oracleId ?? name,
      quantity: 1,
      text: "",
      oracleText: "",
      typeLine: "",
      cmc: 0,
      power: 0,
      isCommander: false,
    }));
    const preview = assessCommanderBracket(names, 3);
    assert.equal(preview.minimumBracket, expected, names.join(", "));
    assert.equal(preview.conflicts.length > 0, expected > 3);
    assert.equal(
      classifyCommanderBracketV1({ cards, gameChangerOracleIds: new Set(snapshot.oracleIds) })
        .assignedBracket,
      expected,
    );
    assert.equal(await measurePlanBracket([], cards), expected, names.join(", "));
  }
  for (const name of ["Griselbrand", "Sylvan Primordial"]) {
    const oracleId = snapshot.cards.find((c) => c.canonicalName === name)!.oracleId;
    const card = {
      oracleId,
      name,
      canonicalName: name,
      legalities: { commander: "banned" },
      colorIdentity: [name === "Griselbrand" ? "B" : "G"],
      typeLine: name === "Griselbrand" ? "Legendary Creature — Demon" : "Creature — Avatar",
    };
    assert.equal(isPlayableInCommanderFormat(card, "2026-12-13"), false);
    assert.equal(isPlayableInCommanderFormat(card, "2026-12-14"), true);
    assert.equal(isSoleCommanderPoolCandidate(card), name === "Griselbrand");
    assert.equal(
      isPlayableInCommanderFormat({ ...card, oracleId: "another-banned-card" }, "2026-12-14"),
      false,
    );
  }
  console.log(
    "December Commander checks passed: 12 preview/rubric/rating comparisons, 5 build labels, 59 identities and both unbans.",
  );
}
void check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
