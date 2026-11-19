/**
 * Calee ↔ app calendar mapping (no live writes).
 */
import assert from "node:assert/strict";
import { caleeEventToStoreEvent, isoToLocalParts, localWallTimeToIso } from "../src/lib/store-calendar/calee-sync";
import type { CaleeEvent, CaleeTag } from "../src/lib/store-calendar/calee-client";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`  ✗ ${name}\n    ${err instanceof Error ? err.message : String(err)}`);
  }
}

const tags: CaleeTag[] = [
  { id: 2165, tag_name: "Pokemon" },
  { id: 1179, tag_name: "Commander" },
];

check("Chicago winter evening maps to the right UTC hour", () => {
  // 2026-11-20 18:00 America/Chicago is CST (UTC-6)
  const iso = localWallTimeToIso("2026-11-20 18:00:00", "America/Chicago");
  assert.equal(iso, "2026-11-21T00:00:00.000Z");
  const back = isoToLocalParts(iso, "America/Chicago");
  assert.equal(back.date, "2026-11-20");
  assert.equal(back.time, "18:00");
});

check("Calee row becomes a store event with Discord signup link", () => {
  const remote: CaleeEvent = {
    event_id: 74719,
    event_title: "Radiance Riftbound Summoner Skirmish",
    start_date_time: "2026-11-20 18:00:00",
    end_date_time: "2026-11-20 22:00:00",
    event_location: "The Game Lodge",
    event_details: "",
    external_url: "discord.gg/mxWCCqkrxH",
    event_color: "#086EA1",
    tag_id: null,
    iana_timezone: "America/Chicago",
  };
  const event = caleeEventToStoreEvent("the-game-lodge", remote, tags, "America/Chicago");
  assert.equal(event.id, "calee-74719");
  assert.equal(event.caleeEventId, 74719);
  assert.equal(event.category, "riftbound");
  assert.equal(event.signupUrl, "https://discord.gg/mxWCCqkrxH");
  assert.equal(event.startAt, "2026-11-21T00:00:00.000Z");
});

check("Pokemon tag maps to the pokemon category", () => {
  const remote: CaleeEvent = {
    event_id: 1,
    event_title: "League Night",
    start_date_time: "2026-11-05 18:00:00",
    end_date_time: "2026-11-05 22:00:00",
    tag_id: 2165,
    iana_timezone: "America/Chicago",
  };
  assert.equal(caleeEventToStoreEvent("s", remote, tags, "America/Chicago").category, "pokemon");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
