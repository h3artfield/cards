// No model, account, inventory or network dependencies. The fixture represents
// structured output from a reviewer, not hard-coded responses in the advisor.
import assert from "node:assert/strict";
import { combatLedgerFor } from "../src/lib/professor-deck-editor/combat-ledger";
const first =
  "In a four-player game I attack with one creature. Nobody blocks. How much life does each of us gain or lose?";
const follow = "Wait, how do the numbers change if I have the enchantment too?";
const ledger = combatLedgerFor(follow, [first, "Earlier incorrect answer."]);
assert(ledger);
assert.equal(combatLedgerFor("Can I keep this card?", []), undefined);
assert.equal(combatLedgerFor("What is my balance?", [first]), undefined);
assert.equal(combatLedgerFor("What is the account value?", []), undefined);
assert(combatLedgerFor(first, []));
assert(combatLedgerFor("What if the second one was blocked instead?", [first]));
assert(combatLedgerFor("What's the combat damage?", []));
assert(ledger.schema.required.includes("reply"));
assert.match(ledger.instructions, /declared attackers/);
const base = {
  reply: "Only declared attackers trigger an attack ability.",
  players: ["You", "A", "B", "C"],
  starts: [40, 40, 40, 40],
  scenarios: [
    {
      title: "Unblocked",
      events: [
        { source: "Hordechief", kind: "loss", each: 1, counts: [0, 2, 0, 0] },
        { source: "Hordechief", kind: "gain", each: 1, counts: [2, 0, 0, 0] },
        { source: "Adeline", kind: "combat", each: 9, counts: [0, 1, 0, 0] },
        { source: "Human", kind: "combat", each: 1, counts: [0, 2, 2, 2] },
      ],
    },
  ],
};
const scenario = base.scenarios[0];
const changed = {
  title: "After ordering attack triggers",
  resolveFirst:["Create attackers","Count attacking creatures"],
  events: scenario.events.map((e) => (e.source === "Adeline" ? { ...e, each: 21 } : e)),
};
const report = ledger.render({ ...base, scenarios: [scenario, changed] })!;
assert.match(report,/Stack from bottom to top · Count attacking creatures → Create attackers/);
assert.match(report,/Resolve first to last · Create attackers → Count attacking creatures/);
assert.match(report, /You\s+40 → 42/);
assert.match(report, /A\s+40 → 27/);
assert.match(report, /Hordechief · life loss · A -2/);
assert.match(report, /Adeline · combat · A -9/);
assert.match(report, /Human · combat · A, B, C -2 each/);
assert.match(report, /A\s+40 → 15/);
for (const seat of ["B", "C"]) assert.equal(report.split(seat + "  40 → 38").length, 3);
assert.equal(report.split(base.reply).length, 2);
const noStart = ledger.render({ ...base, starts: [null, null, null, null] })!;
assert.match(noStart, /A\s+-13 life/);
assert.doesNotMatch(noStart, /40|→/);
const examples = [
  { source: "Leader", kind: "commanderCombat", each: 5, counts: [0, 1, 0, 0] },
  { source: "Tremors", kind: "noncombat", each: 1, counts: [0, 6, 6, 6] },
];
const render = (events: unknown[]) => ledger.render({ ...base, scenarios: [{ title: "Example", events }] })!;
assert.match(render(examples), /A\s+40 → 29/);
assert.match(render(examples), /Leader · commander combat · A -5/);
assert.match(render(examples), /Tremors · noncombat damage · A, B, C -6 each/);
const added = render([...scenario.events, examples[1], { ...examples[1], source: "God", each: 2 }]);
assert.match(added, /You\s+40 → 42.*A\s+40 → 9.*B\s+40 → 20.*C\s+40 → 20/);
const asymmetrical = render([{ ...examples[1], counts: [0, 1, 2, 2] }]);
assert.match(asymmetrical, /A\s+40 → 39.*B\s+40 → 38.*C\s+40 → 38/);
assert.match(asymmetrical, /B, C -2 each/);
assert.match(render(examples), /B\s+40 → 34/);
assert.match(render([]), /C\s+40 → 40/);
assert.equal(ledger.render({ ...base, scenarios: [] }), undefined);
for (const event of [
  { ...examples[0], kind: "combat" },
  { ...examples[0], counts: [1, -2, 0, 1] },
  { ...examples[0], counts: [0, 2, 2] },
  { ...examples[0], each: 0.5 },
  { ...examples[0], source: "invalid\nline" },
  { ...examples[0], kind: "undefined" },
])
  assert.match(render([examples[0], event]), /couldn’t reconcile/);
assert.match(ledger.render({ ...base, players: ["You", "A", "B", "a"] })!, /couldn’t reconcile/);
assert.match(ledger.render({ ...base, starts: [40] })!, /couldn’t reconcile/);
console.log("Combat ledger passed.");
