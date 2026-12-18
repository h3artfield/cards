import { localWallTimeToIso } from "./date-utils";
import type { StoreEvent } from "./types";

export const WEEKDAY_LABELS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export function endOfMonth(year: number, monthIndex: number): Date {
  return new Date(year, monthIndex + 1, 0, 23, 59, 59, 999);
}

export function startOfMonthDate(year: number, monthIndex: number): Date {
  return new Date(year, monthIndex, 1, 0, 0, 0, 0);
}

/** Extract clock time from an ISO/local datetime string. */
export function clockParts(iso: string): {
  hours: number;
  minutes: number;
} {
  const d = new Date(iso);
  return { hours: d.getHours(), minutes: d.getMinutes() };
}

export function applyClockToDate(
  day: Date,
  hours: number,
  minutes: number,
): Date {
  const next = new Date(day);
  next.setHours(hours, minutes, 0, 0);
  return next;
}

export function firstWeekdayOnOrAfter(
  from: Date,
  weekday: WeekdayIndex,
): Date {
  const cursor = new Date(from);
  cursor.setHours(0, 0, 0, 0);
  for (let i = 0; i < 7; i++) {
    if (cursor.getDay() === weekday) return cursor;
    cursor.setDate(cursor.getDate() + 1);
  }
  return cursor;
}

export type WeeklyOccurrence = Pick<StoreEvent, "startAt" | "endAt">;

export function expandWeeklyOccurrences(input: {
  anchorStartAt: string;
  anchorEndAt: string;
  weekday: WeekdayIndex;
  until: Date;
  skipDates?: string[];
  /** Prefer explicit HH:mm (store local) over clock from anchor ISO. */
  startTime?: string;
  endTime?: string;
  /** Shop zone for those clock times. Without it, the server's own zone is used. */
  timeZone?: string;
}): WeeklyOccurrence[] {
  if (input.timeZone && input.startTime && input.endTime) {
    return expandWeeklyInZone(input.timeZone, { ...input, startTime: input.startTime, endTime: input.endTime });
  }
  const startClock = input.startTime
    ? parseHm(input.startTime)
    : clockParts(input.anchorStartAt);
  const endClock = input.endTime
    ? parseHm(input.endTime)
    : clockParts(input.anchorEndAt);
  const skip = new Set(
    (input.skipDates ?? []).map((d) => d.slice(0, 10)),
  );

  const first = firstWeekdayOnOrAfter(new Date(input.anchorStartAt), input.weekday);
  const occurrences: WeeklyOccurrence[] = [];

  for (
    let cursor = new Date(first);
    cursor.getTime() <= input.until.getTime();
    cursor.setDate(cursor.getDate() + 7)
  ) {
    const dayKey = cursor.toISOString().slice(0, 10);
    if (skip.has(dayKey)) continue;

    const start = applyClockToDate(cursor, startClock.hours, startClock.minutes);
    const end = applyClockToDate(cursor, endClock.hours, endClock.minutes);
    if (end.getTime() <= start.getTime()) {
      end.setDate(end.getDate() + 1);
    }

    occurrences.push({
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    });
  }

  return occurrences;
}

function shopDay(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function addShopDays(day: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  const next = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return next.toISOString().slice(0, 10);
}

/** Walk shop calendar days so 7:00 PM in Chicago stays 7:00 PM on every Friday, including on a UTC server. */
function expandWeeklyInZone(
  timeZone: string,
  input: {
    anchorStartAt: string;
    weekday: WeekdayIndex;
    until: Date;
    skipDates?: string[];
    startTime: string;
    endTime: string;
  },
): WeeklyOccurrence[] {
  const skip = new Set((input.skipDates ?? []).map((day) => day.slice(0, 10)));
  let day = shopDay(input.anchorStartAt, timeZone);
  const untilDay = shopDay(input.until.toISOString(), timeZone);
  for (let i = 0; i < 7 && new Date(`${day}T12:00:00Z`).getUTCDay() !== input.weekday; i += 1) {
    day = addShopDays(day, 1);
  }
  const rollsToNextDay = input.endTime <= input.startTime;
  const occurrences: WeeklyOccurrence[] = [];
  for (let i = 0; day <= untilDay && i < 60; i += 1, day = addShopDays(day, 7)) {
    if (skip.has(day)) continue;
    const endDay = rollsToNextDay ? addShopDays(day, 1) : day;
    occurrences.push({
      startAt: localWallTimeToIso(`${day} ${input.startTime}`, timeZone),
      endAt: localWallTimeToIso(`${endDay} ${input.endTime}`, timeZone),
    });
  }
  return occurrences;
}

function parseHm(hm: string): { hours: number; minutes: number } {
  const [h, m] = hm.split(":").map(Number);
  return { hours: h ?? 0, minutes: m ?? 0 };
}

export function parseWeekday(raw: unknown): WeekdayIndex | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 0 && n <= 6) return n as WeekdayIndex;
  return null;
}

export function weekdayFromDate(iso: string): WeekdayIndex {
  return new Date(iso).getDay() as WeekdayIndex;
}
