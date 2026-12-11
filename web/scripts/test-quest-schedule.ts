import assert from "node:assert/strict";
import { storeEventToQuest } from "../src/lib/store-calendar/quest-events";
import {
  canRegister,
  dayKey,
  normalizeOccurrences,
  selectBoard,
  shiftMonth,
  timeLabel,
  type QuestRaw,
} from "../src/lib/store-calendar/quest-schedule";

const e = (id: string, startAt: string | null, endAt: string | null, extra: Partial<QuestRaw> = {}): QuestRaw => ({
  occurrenceId: id,
  title: id,
  categoryIds: ["magic"],
  kind: "event",
  status: "scheduled",
  registrationState: "open",
  startAt,
  endAt,
  ...extra,
});

const raw = [
  e("last night", "2026-12-10T18:00:00-06:00", "2026-12-10T22:00:00-06:00"),
  e("friday", "2026-12-11T19:00:00-06:00", "2026-12-12T00:00:00-06:00"),
  e("bracket", "2026-12-12T12:00:00-06:00", "2026-12-12T19:00:00-06:00", { featurePriority: 10 }),
  e("pokemon", "2026-12-14T18:00:00-06:00", "2026-12-14T22:00:00-06:00", { categoryIds: ["pokemon"] }),
  e("cancelled", "2026-12-12T11:00:00-06:00", "2026-12-12T12:00:00-06:00", { status: "cancelled", featurePriority: 99 }),
  e("closed", null, null, {
    kind: "closure",
    allDay: true,
    startDay: "2026-12-25",
    endDayExclusive: "2026-12-26",
    categoryIds: [],
    featurePriority: 100,
  }),
  e("unknown", "2026-12-17T18:00:00-06:00", "2026-12-17T18:00:00-06:00"),
  e("jan", "2027-01-02T12:00:00-06:00", "2027-01-02T18:00:00-06:00"),
];

const { items, issues } = normalizeOccurrences(raw);
const now = Date.parse("2026-12-10T23:07:00-06:00");
const board = (over: Parameters<typeof selectBoard>[0] extends infer T ? Partial<T> : never = {}) =>
  selectBoard({ items, month: "2026-12", anchorDay: "2026-12-10", now, ...over });

assert.equal(dayKey(now), "2026-12-10");
assert.equal(dayKey(Date.parse("2027-03-14T05:30:00Z")), "2027-03-13");
assert.equal(shiftMonth("2026-12", 1), "2027-01");

const featured = board();
assert.equal(featured.featured?.occurrenceId, "bracket");
assert.ok(!featured.upcoming.some((row) => row.occurrenceId === "bracket"));
assert.equal(featured.dayEvents[0]?.phase, "past");
assert.equal(canRegister(featured.dayEvents[0]!), false);

assert.equal(board({ categoryId: "pokemon" }).featured?.occurrenceId, "pokemon");
assert.equal(board({ month: "2027-01", anchorDay: "2027-01-01" }).featured?.occurrenceId, "jan");

const day = board({ anchorDay: "2026-12-12", explicitDay: true });
assert.equal(day.featured?.occurrenceId, "bracket");
assert.ok(!day.dayEvents.some((row) => row.occurrenceId === "friday"));

const closed = board({ anchorDay: "2026-12-25", explicitDay: true });
assert.equal(closed.featured, null);
assert.equal(closed.dayEvents[0]?.kind, "closure");
assert.equal(canRegister(closed.dayEvents[0]!), false);
assert.ok(board().notices.some((row) => row.status === "cancelled"));

const history = board({ anchorDay: "2026-12-10", now: Date.parse("2026-12-15T12:00:00-06:00") });
assert.equal(history.featured, null);
assert.ok(history.history.some((row) => row.occurrenceId === "bracket"));
assert.equal(canRegister(history.history[0]!), false);

assert.equal(issues[0]?.id, "unknown");
const unconfirmed = board({ anchorDay: "2026-12-17", now: Date.parse("2026-12-17T19:00:00-06:00") });
assert.equal(unconfirmed.featured?.phase, "started-unconfirmed");
assert.equal(canRegister(unconfirmed.featured!), false);
assert.match(timeLabel(unconfirmed.featured!), /end time not confirmed/);

const bad = normalizeOccurrences([raw[0]!, raw[0]!, e("naive", "2026-12-11T19:00:00", null)]);
assert.equal(bad.items.length, 1);
assert.equal(bad.issues.length, 2);

assert.equal(canRegister({ ...featured.featured!, registrationState: "unknown" }), false);
assert.equal(canRegister(featured.featured!), true);

const full = storeEventToQuest(
  {
    id: "night",
    storeId: "store",
    title: "Riftbound",
    category: "riftbound",
    startAt: "2026-12-11T00:00:00.000Z",
    endAt: "2026-12-11T00:00:00.000Z",
    published: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    signupCount: 8,
    spotsRemaining: 0,
  },
  "America/Chicago",
);
assert.equal(full.registrationState, "full");
assert.equal(full.categoryIds[0], "riftbound");

const armory = storeEventToQuest(
  {
    id: "armory",
    storeId: "store",
    title: "Flesh and Blood Armory",
    description: "<p>Join us for our Flesh and Blood Armory</p>",
    category: "other",
    startAt: "2026-12-13T19:00:00.000Z",
    endAt: "2026-12-13T23:00:00.000Z",
    published: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
  "America/Chicago",
);
assert.deepEqual(armory.categoryIds, ["flesh-and-blood"]);
assert.equal(armory.descriptionPlain, "Join us for our Flesh and Blood Armory");

console.log("quest schedule: ok");
