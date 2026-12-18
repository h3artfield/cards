import assert from "node:assert/strict";
import {
  emptyRules,
  readRules,
  readOrder,
  pins,
  type SessionPlan,
} from "../src/lib/professor-deck-editor/coach-goals";
import {
  available,
  cost,
  deckBlockers,
  holdings,
  stockDetails,
  investigate,
  recommendation,
  roleProof,
  type Choice,
} from "../src/lib/professor-deck-editor/coach-search";
import { triggerAccess } from "../src/lib/professor-deck-editor/trigger-access";
import { deckBridge } from "../src/lib/professor-deck-editor/deck-bridge";
import type { Piece, Plan } from "../src/lib/professor-deck-editor/workshop";
import type { CollectionCard } from "../src/lib/types";
const make = (name: string, extra: Partial<Piece> = {}): Piece => ({
  name,
  key: name,
  oracleId: name,
  oracleText: "",
  isCommander: false,
  quantity: 1,
  roles: [],
  typeLine: "Creature — Dragon",
  manaCost: "{2}",
  mv: 2,
  land: false,
  ...extra,
});
const cards = ["Go for the Throat", "Teferi's Protection", "The One Ring", "Sol Ring", "Fire and Ice"].map(
  (name) => make(name),
);
const base = emptyRules();
assert.match(deckBlockers([make("Forest", { quantity: 93 })]), /Add 7 cards/);
assert.match(deckBlockers([make("Forest", { quantity: 101 })]), /Remove 1 card/);
assert.match(deckBlockers([make("Card // Card", { quantity: 100 })]), /Art Series/);
const initial = readOrder(
  "Improve recovery under $5 against sweepers. Keep Go for the Throat and Teferi’s Protection.",
  null,
  base,
  cards,
)!;
assert.equal(initial.error, undefined);
assert.deepEqual(initial.rules.locks, ["Go for the Throat", "Teferi's Protection"]);
assert.equal(initial.rules.goal, "Recovery");
assert.equal(initial.rules.lane, "Sweepers");
assert.equal(initial.rules.cap, 499);
assert.equal(readOrder("Run experiments under $10", null, base, cards)?.rules.cap, 999);
assert.equal(readOrder("Suggest an upgrade from my binder", null, base, cards)?.rules.owned, true);
assert.equal(readOrder("Keep The One Ring and Fire and Ice", null, base, cards)?.rules.locks.length, 2);
assert.equal(readOrder("Keep all dragons", null, base, cards)?.rules.protect[0], "dragon");
assert.equal(pins({ ...base, protect: ["dragon"] }, cards).length, cards.length);
assert.equal(readRules({ ...base, cap: 1.2 }), null);
assert.equal(readRules({ ...base, locks: ["Sol Ring\nNew message"] }), null);
assert.ok(readOrder("Improve draw under $1.234", null, base, cards)?.error);
const r1 = { out: "Sol Ring", add: "First idea" },
  r2 = { out: "The One Ring", add: "Second idea" },
  r3 = { out: "Fire and Ice", add: "Third idea" };
const prior: SessionPlan = {
  rules: { ...initial.rules, owned: true },
  revision: 3,
  refs: [r3],
  previous: [r2],
  history: [r1, r2, r3],
};
const ask = (s: string) => readOrder(s, prior, prior.rules, cards);
for (const topic of ["holdings", "supply", "oracle", "explain"] as const) {
  const follow = readOrder(
    "What about the first one?",
    { ...prior, refs: [r1, r2], focus: 1, topic },
    prior.rules,
    cards,
  )!;
  assert.equal(follow.index, 0);
  assert.equal(follow.step, topic === "holdings" ? "supply" : topic);
  assert.equal(!!follow.holdings, topic === "holdings");
}
assert.equal(ask("What about ramp instead?")?.rules.cap, 499);
assert.equal(ask("What about ramp instead?")?.rules.owned, true);
assert.equal(ask("Allow shopping up to $5")?.rules.owned, false);
assert.equal(ask("Allow shopping up to $5")?.rules.cap, 500);
assert.equal(ask("Why that one?")?.step, "explain");
assert.equal(ask("Which one would you choose?")?.step, "decide");
assert.equal(ask("Compare that with the first one")?.first, true);
assert.equal(ask("Compare that with the previous one")?.first, false);
assert.deepEqual(ask("Another swap")?.cycle, ["First idea", "Second idea", "Third idea"]);
assert.deepEqual(ask("Skip that")?.rules.reject, ["Third idea"]);
assert.ok(ask("Keep the first cut and try a different one")?.rules.locks.includes("Sol Ring"));
assert.equal(ask("Remember this plan")?.step, "save");
assert.equal(ask("Forget this plan")?.step, "forget");
assert.equal(ask("Which one kept the most hands?")?.step, "hands");
assert.equal(ask("What was my budget?")?.step, "recall");
assert.equal(ask("Show me the printings of Sol Ring"), null);
assert.equal(ask("Clone this deck"), null);
assert.equal(ask("Do I already own that one?")?.step, "supply");
assert.equal(ask("Show printings for option 1")?.step, "supply");
assert.equal(ask("What does it do?")?.step, "oracle");
assert.equal(ask("Price that card")?.step, "supply");
assert.equal(ask("Add option 1 to my cart")?.step, "cart");
assert.equal(ask("Which cards are worth under $5?"), null);
assert.equal(ask("What did I ask you to keep?")?.step, "recall");
assert.equal(ask("Clear budget")?.rules.cap, null);
assert.equal(ask("Unlock Go for the Throat")?.rules.locks.length, 1);
assert.equal(ask("Clear pins")?.rules.locks.length, 0);
assert.equal(ask("Clear pins")?.rules.cap, 499);
assert.equal(
  roleProof(
    make("Conditional", { oracleText: "{T}: Draw a card. Activate only if you created a token this turn." }),
    cards,
    "Draw",
  ).fit,
  0,
);
assert.equal(
  roleProof(
    make("Delayed", {
      oracleText:
        "III — Exile the top three cards of target opponent’s library. You may play those cards this turn.",
    }),
    cards,
    "Draw",
  ).fit,
  0,
);
assert.equal(available(cost(), initial.rules), false);
assert.equal(available({ from: "shop", cents: 500 }, initial.rules), false);
assert.equal(available({ from: "shop", cents: 499 }, initial.rules), true);
assert.equal(available({ from: "cart", cents: 0 }, prior.rules), false);
const art = {
  status: "owned",
  displayName: "Sol Ring",
  setName: "Art Series",
  quantity: 1,
  id: "fake",
} as CollectionCard;
assert.equal(deckBridge([cards[3]], [art], {}, {}, {}, [])[0].owned, 0);
const printing = {
  ...art,
  setName: "Sample",
  cardNumber: "123",
  finish: "foil",
  quantity: 2,
  id: "a",
} as CollectionCard;
const second = { ...printing, id: "b", finish: "nonfoil", quantity: 1 } as CollectionCard;
const listing = {
  inventoryItemId: "stock",
  quantity: 2,
  onlineQty: 1,
  listPrice: 4.99,
  cartEligible: true,
  setName: "First",
  finish: "foil",
};
const editions = {
  "Sol Ring": {
    ...listing,
    shelfCopies: [{ ...listing, inventoryItemId: "second", setName: "Other", listPrice: 5 }],
  },
};
const [multi] = deckBridge(
  [cards[3]],
  [printing, second, art, { ...second, status: "sold_to_store", id: "sold" }],
  editions as unknown as Parameters<typeof deckBridge>[2],
  {},
  {},
  [],
);
assert.match(holdings(multi), /3 in your binder.*2 × Sample 123 foil.*1 × Sample 123 nonfoil/);
assert.equal(cost(multi).from, "binder");
assert.match(stockDetails(multi, 499), /First · foil · \$4.99\nOther · foil · \$5.00 · over limit/);
assert.equal(available(cost({ ...multi, owned: 0 }), initial.rules), true);
const examples = [
  ["Frantic Search", "Instant", "Draw two cards, then discard two cards. Untap up to three lands."],
  [
    "Faldorn",
    "Creature",
    "{1}, {T}, Discard a card: Exile the top card of your library. You may play it this turn.",
  ],
  ["Opt", "Instant", "Scry 1. Draw a card."],
  ["Mind Stone", "Artifact", "{1}, {T}, Sacrifice this artifact: Draw a card."],
];
for (const [name, typeLine, oracleText] of examples)
  assert.ok(roleProof(make(name, { typeLine, oracleText }), cards, "Draw").fit <= 0, name);
assert.equal(
  roleProof(
    make("Wheel", { oracleText: "Each player discards their hand, then draws seven cards." }),
    cards,
    "Draw",
  ).fit,
  0,
);
const exile = roleProof(
  make("Reckless Impulse", {
    typeLine: "Sorcery",
    oracleText:
      "Exile the top two cards of your library. Until the end of your next turn, you may play those cards.",
  }),
  cards,
  "Draw",
);
assert.match(exile.evidence, /exile/);
const leader = make("Leader", { mv: 6, isCommander: true, manaCost: "{6}" });
const land = make("Forest", { typeLine: "Basic Land — Forest", land: true, quantity: 98 });
const old = make("Old");
const sage = make("Engine", {
  typeLine: "Enchantment",
  oracleText:
    'Commander creatures you own have "When this creature enters or leaves the battlefield, draw a card."',
});
const plan: Plan = { out: old, add: sage, reason: "", weight: 0 };
const list = [leader, land, old];
const blocked = triggerAccess(list, plan, 4)!;
assert.ok(blocked.ready > 0);
assert.equal(blocked.paired, 0);
assert.ok(triggerAccess(list, plan, 6)!.paired > 0);
const choice = (name: string, gain: number, stance: string) =>
  ({
    trial: { plan: { ...plan, add: make(name) } },
    proof: { fit: 1 },
    gain,
    supply: { from: "binder", cents: 0 },
    advice: { risks: [], reason: "Evidence", stance },
    check: "Draw access",
  }) as unknown as Choice;
assert.equal(recommendation([choice("Weak", 10, "tradeoff"), choice("Good", 8, "trial")]).focus, 1);
assert.match(recommendation([choice("Weak", 1, "keep")]).text, /keep the current/);
async function test() {
  const data = { revision: 3, cards: list, pool: [sage], pairs: [] };
  const stop = async () => {
    throw Error("Unexpected inventory request");
  };
  const stale = await investigate(data, prior.rules, {
    owned: async () => ({ ...data, revision: 2 }),
    stock: stop,
  });
  assert.match(stale.why, /deck changed/);
  const result = await investigate(
    data,
    { ...prior.rules, goal: "Draw" },
    { owned: async () => ({ ...data, pool: [] }), stock: stop },
  );
  assert.equal(result.choices.length, 0);
  assert.match(result.why, /binder/);
  console.log("Coach plan, memory, decision, trigger access and inventory checks passed.");
}
void test();
