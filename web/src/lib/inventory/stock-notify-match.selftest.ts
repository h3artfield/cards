import assert from "node:assert/strict";
import {
  planStockNotifyRun,
  stockCountsByName,
  stockNotifyRequestClosed,
  type StockNotifyWaiter,
} from "./stock-notify-match";

const NOW = "2026-12-03T08:00:00.000Z";

function waiter(
  id: string,
  createdAt: string,
  names: string[],
  notified: string[] = [],
): StockNotifyWaiter {
  return {
    id,
    customerEmail: `${id}@example.com`,
    createdAt,
    cards: names.map((name) => ({
      name,
      holding: notified.includes(name),
      notifiedAt: notified.includes(name) ? "2026-12-02T08:00:00.000Z" : undefined,
    })),
  };
}

const counts = stockCountsByName([
  { name: "Sol Ring", quantity: 1 },
  { name: "Sol Ring (Borderless)", quantity: 1 },
  { name: "Island", quantity: 0 },
]);
assert.equal(counts.get("sol ring"), 2);

const firstNight = planStockNotifyRun({
  requests: [
    waiter("bob", "2026-12-02T12:00:00.000Z", ["Sol Ring"]),
    waiter("alice", "2026-12-01T12:00:00.000Z", ["Sol Ring", "Lightning Bolt"]),
  ],
  stockByName: new Map([
    ["sol ring", 1],
    ["lightning bolt", 0],
  ]),
  now: NOW,
});
assert.deepEqual(
  firstNight.deliveries.map((row) => [row.requestId, row.cardNames]),
  [["alice", ["Sol Ring"]]],
);
const alice = firstNight.requests.find((row) => row.id === "alice")!;
assert.equal(alice.cards.find((card) => card.name === "Lightning Bolt")!.notifiedAt, undefined);
assert.equal(alice.cards.find((card) => card.name === "Sol Ring")!.holding, true);

const stillOne = planStockNotifyRun({
  requests: firstNight.requests,
  stockByName: new Map([["sol ring", 1]]),
  now: "2026-12-04T08:00:00.000Z",
});
assert.equal(stillOne.deliveries.length, 0);

const soldOut = planStockNotifyRun({
  requests: stillOne.requests,
  stockByName: new Map([["sol ring", 0]]),
  now: "2026-12-05T08:00:00.000Z",
});
assert.equal(soldOut.requests.find((row) => row.id === "alice")!.cards[0]!.holding, false);
assert.equal(stockNotifyRequestClosed(soldOut.requests.find((row) => row.id === "alice")!.cards), false);

const restock = planStockNotifyRun({
  requests: soldOut.requests,
  stockByName: new Map([["sol ring", 1]]),
  now: "2026-12-06T08:00:00.000Z",
});
assert.deepEqual(restock.deliveries.map((row) => row.requestId), ["bob"]);

const twoCopies = planStockNotifyRun({
  requests: [
    waiter("late", "2026-12-02T00:00:00.000Z", ["Opt"]),
    waiter("early", "2026-12-01T00:00:00.000Z", ["Opt"]),
  ],
  stockByName: new Map([["opt", 2]]),
  now: NOW,
});
assert.deepEqual(
  twoCopies.deliveries.map((row) => row.requestId).sort(),
  ["early", "late"],
);

console.log("stock-notify-match.selftest: ok");
