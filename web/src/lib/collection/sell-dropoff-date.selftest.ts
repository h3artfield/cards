import assert from "node:assert/strict";
import {
  addIsoDays,
  chicagoTodayIso,
  parseDropOffDate,
  SELL_DROP_OFF_HORIZON_DAYS,
} from "./sell-dropoff-date";
import { sellDropOffCardLines, sellDropOffStoreRecipients } from "./sell-dropoff-email";
import type { CollectionCard } from "../types";

const now = new Date("2026-12-02T18:00:00.000Z");
const today = chicagoTodayIso(now);
assert.equal(today, "2026-12-02");

const ok = parseDropOffDate("2026-12-05", now);
assert.equal(ok.ok, true);
if (ok.ok) assert.equal(ok.label, "Saturday, December 5, 2026");

const past = parseDropOffDate("2026-12-01", now);
assert.equal(past.ok, false);

const far = parseDropOffDate(addIsoDays(today, SELL_DROP_OFF_HORIZON_DAYS + 1), now);
assert.equal(far.ok, false);

const edge = parseDropOffDate(addIsoDays(today, SELL_DROP_OFF_HORIZON_DAYS), now);
assert.equal(edge.ok, true);

const lines = sellDropOffCardLines([
  { displayName: "Sol Ring", quantity: 2, setName: "Commander Masters", cardNumber: "380" },
  { displayName: "Lightning Bolt" },
] as CollectionCard[]);
assert.deepEqual(lines, ["2× Sol Ring (Commander Masters #380)", "Lightning Bolt"]);

const recipients = sellDropOffStoreRecipients("the-game-lodge", "Owner@Example.com");
assert.equal(new Set(recipients.map((email) => email.toLowerCase())).size, recipients.length);
assert.ok(recipients.some((email) => email.toLowerCase() === "owner@example.com"));

console.log("sell-dropoff-date.selftest: ok");
