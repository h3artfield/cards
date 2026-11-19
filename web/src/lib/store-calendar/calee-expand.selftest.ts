import assert from "node:assert/strict";
import { expandCaleeEventsForSync, type CaleeEvent } from "./calee-client";

function event(partial: Partial<CaleeEvent> & Pick<CaleeEvent, "event_id" | "event_title" | "start_date_time" | "end_date_time">): CaleeEvent {
  return {
    is_recurring: 0,
    recurrence_type: "weekly",
    repeat_interval: 1,
    ...partial,
  };
}

{
  const oneOff = event({
    event_id: 1,
    event_title: "One off",
    start_date_time: "2026-11-20 18:00:00",
    end_date_time: "2026-11-20 22:00:00",
  });
  const out = expandCaleeEventsForSync([oneOff]);
  assert.equal(out.length, 1);
  assert.equal(out[0]?.occurrenceDate, undefined);
}

{
  // Monday series through mid-November — should fill Mondays, not a single March row.
  const series = event({
    event_id: 51504,
    event_title: "Pokemon League Night",
    start_date_time: "2026-03-02 18:00:00",
    end_date_time: "2026-03-02 22:00:00",
    is_recurring: 1,
    recurrence_type: "weekly",
    repeat_interval: 1,
    end_recurring_event: "2026-11-17 12:00:00",
  });
  const out = expandCaleeEventsForSync([series]);
  const nov = out.filter((e) => e.start_date_time.startsWith("2026-11-"));
  assert.ok(nov.length >= 2, `expected Nov Mondays, got ${nov.length}`);
  assert.ok(nov.some((e) => e.start_date_time.startsWith("2026-11-02")));
  assert.ok(nov.some((e) => e.start_date_time.startsWith("2026-11-16")));
  assert.equal(nov[0]?.occurrenceDate, "2026-11-02");
}

{
  // Two masters same title/day — keep the higher event id.
  const older = event({
    event_id: 10,
    event_title: "Pokemon League Night",
    start_date_time: "2026-11-05 18:00:00",
    end_date_time: "2026-11-05 22:00:00",
    is_recurring: 1,
    end_recurring_event: "2026-11-05 23:00:00",
  });
  const newer = event({
    event_id: 20,
    event_title: "Pokemon League Night",
    start_date_time: "2026-11-05 18:00:00",
    end_date_time: "2026-11-05 22:00:00",
    is_recurring: 1,
    end_recurring_event: "2026-11-05 23:00:00",
  });
  const out = expandCaleeEventsForSync([older, newer]);
  assert.equal(out.length, 1);
  assert.equal(out[0]?.event_id, 20);
}

console.log("calee-expand.selftest: ok");
