import { STORE_TIME_ZONE } from "../../reports/daily-reports";
import { readClockTime, readEventDraft, type EventDraft } from "../calendar-event";
import type { ShopAnswer, ShopCalendarArgs, ShopCalendarEvent } from "../types";

/** The longest stretch of calendar one question may read. */
export const CALENDAR_MAX_DAYS = 62;
export const CALENDAR_MAX_ROWS = 40;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isRealDay(day: string): boolean {
  if (!DAY.test(day)) return false;
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

/** The shop's calendar day a moment falls on. Empty for a time that cannot be read. */
export function calendarDayOf(iso: string, timeZone: string = STORE_TIME_ZONE): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function readCalendarArgs(raw: unknown): { ok: true; args: ShopCalendarArgs } | { ok: false; error: string } {
  const from = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const fromDay = typeof from.from === "string" ? from.from.trim() : "";
  const toDay = typeof from.to === "string" ? from.to.trim() : fromDay;
  if (!isRealDay(fromDay) || !isRealDay(toDay)) return { ok: false, error: 'from and to must be dates like "2026-11-23".' };
  if (toDay < fromDay) return { ok: false, error: "to is before from." };
  const span = (Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000 + 1;
  if (span > CALENDAR_MAX_DAYS) return { ok: false, error: `Ask for ${CALENDAR_MAX_DAYS} days or fewer at a time.` };
  const category = typeof from.category === "string" ? from.category.trim().toLowerCase().replace(/[\s-]+/g, "_").replace(/é/g, "e").slice(0, 40) : "";
  return { ok: true, args: category ? { from: fromDay, to: toDay, category } : { from: fromDay, to: toDay } };
}

/**
 * A spoken category ("magic", "pokemon") often names the game in the title while the stored
 * category is something else — e.g. "Friday Night Magic/…" filed under commander. Match either.
 */
export function eventMatchesCategory(event: Pick<ShopCalendarEvent, "category" | "title">, category: string): boolean {
  const wanted = category.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!wanted) return true;
  if (event.category === wanted) return true;
  const title = event.title.toLowerCase();
  const words = wanted.replace(/_/g, " ");
  if (words && new RegExp(`\\b${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(title)) return true;
  // Common store shorthand that is not the category id.
  if (wanted === "magic") return /\b(mtg|fnm|friday night magic)\b/i.test(title);
  if (wanted === "pokemon") return /\bpok[eé]mon\b/i.test(title);
  if (wanted === "flesh_and_blood" || wanted === "fab") return /\b(flesh and blood|\bfab\b)\b/i.test(title);
  return false;
}

/** The clock time of a moment in the shop's zone, "13:00". Empty when the moment cannot be read. */
export function clockOf(iso: string, timeZone: string = STORE_TIME_ZONE): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const hour = parts.find((part) => part.type === "hour")?.value ?? "";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "";
  const h = hour === "24" ? "00" : hour;
  return /^\d{2}$/.test(h) && /^\d{2}$/.test(minute) ? `${h}:${minute}` : "";
}

/**
 * The one event on that shop day. A start time picks among several. The model never names an id:
 * a day with two events and no start time comes back as a list to ask about.
 */
export function pickCalendarEvent(
  events: ReadonlyArray<ShopCalendarEvent>,
  input: { date: string; startTime?: string; timeZone?: string },
): { ok: true; event: ShopCalendarEvent } | { ok: false; problems: string[] } {
  const timeZone = input.timeZone ?? STORE_TIME_ZONE;
  const onDay = events.filter((event) => calendarDayOf(event.startAt, timeZone) === input.date);
  const listed = (rows: ReadonlyArray<ShopCalendarEvent>) => rows.map((event) => `${clockOf(event.startAt, timeZone)} ${event.title}`).join("; ");
  if (!onDay.length) return { ok: false, problems: [`Nothing is on the calendar on ${input.date}.`] };
  const start = input.startTime ?? "";
  const matches = start ? onDay.filter((event) => clockOf(event.startAt, timeZone) === start) : onDay;
  if (matches.length === 1) return { ok: true, event: matches[0]! };
  if (start && !matches.length) return { ok: false, problems: [`Nothing on ${input.date} starts at ${start}. On that day: ${listed(onDay)}.`] };
  return { ok: false, problems: [`More than one event is on the calendar that day. Say which start time: ${listed(matches)}.`] };
}

/**
 * A card that changes or removes an event already on the calendar. The event is found by the day
 * and, when the day has more than one, the start time. An id in the arguments is ignored.
 */
export function draftCalendarChange(
  raw: unknown,
  events: ReadonlyArray<ShopCalendarEvent>,
  timeZone: string,
  mode: "edit" | "remove",
): { ok: true; draft: EventDraft } | { ok: false; problems: string[] } {
  const from = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const date = typeof from.date === "string" ? from.date.trim() : "";
  const matchRaw = from.match_start_time ?? from.matchStartTime;
  const matchStart = readClockTime(matchRaw);
  const matchEndRaw = from.match_end_time ?? from.matchEndTime;
  const matchEnd = readClockTime(matchEndRaw);
  const titleHint = typeof from.title === "string" ? from.title : "";
  if (typeof matchRaw === "string" && matchRaw.trim() && !matchStart) {
    return { ok: false, problems: ["The start time to match isn't one the calendar can read. Use a time like 1:00 PM."] };
  }
  if (typeof matchEndRaw === "string" && matchEndRaw.trim() && !matchEnd) {
    return { ok: false, problems: ["The end time to match isn't one the calendar can read. Use a time like 6:00 PM."] };
  }
  const seriesWanted = from.scope !== "this_day";
  let event: ShopCalendarEvent | undefined;
  let seriesFrom = date;
  if (date) {
    const picked = pickCalendarEvent(events, { date, startTime: matchStart, timeZone });
    if (picked.ok && (!matchStart || clockOf(picked.event.startAt, timeZone) === matchStart)) event = picked.event;
    else if (!matchStart || !seriesWanted) return picked.ok ? { ok: false, problems: [`Nothing on ${date} starts at ${matchStart}.`] } : picked;
  }
  if (!event && matchStart && seriesWanted) {
    const found = upcomingSlot(events, { fromDay: date, startTime: matchStart, endTime: matchEnd, title: titleHint, timeZone });
    if (!found.ok) return found;
    event = found.event;
    seriesFrom = calendarDayOf(event.startAt, timeZone);
  }
  if (!event) {
    if (!date) return { ok: false, problems: ["Say which day, or the start time of the weekly event."] };
    const picked = pickCalendarEvent(events, { date, startTime: matchStart, timeZone });
    if (!picked.ok) return picked;
    event = picked.event;
  }
  const currentStart = clockOf(event.startAt, timeZone);
  const currentEnd = clockOf(event.endAt, timeZone);
  const read = readEventDraft(
    mode === "remove" ? { title: event.title, date, start_time: currentStart, end_time: currentEnd, category: event.category } : from,
  );
  const draft: EventDraft = {
    title: mode === "remove" ? event.title : read.draft.title || event.title,
    date: seriesFrom || date,
    startTime: mode === "remove" ? currentStart : read.draft.startTime || currentStart,
    endTime: mode === "remove" || read.endAssumed || !read.draft.endTime ? currentEnd : read.draft.endTime,
    replacesId: event.id,
  };
  const category = mode === "remove" ? event.category : read.draft.category || event.category;
  if (category) draft.category = category;
  if (mode === "edit" && read.draft.description) draft.description = read.draft.description;
  if (mode === "edit" && read.draft.cost != null) draft.cost = read.draft.cost;
  if (mode === "edit" && read.draft.makeFlyers) draft.makeFlyers = true;
  if (seriesWanted && seriesTargets(event, events, timeZone, seriesFrom || date, true).length > 1) draft.series = true;
  if (mode === "remove") draft.remove = true;
  return { ok: true, draft };
}

/**
 * The dates a series change covers. A shared series id counts, and so does every later date with
 * the same name, weekday and hours. Imported Fridays are often one row each, with a series id that
 * only that row has.
 */
export function seriesTargets<T extends { id: string; title: string; startAt: string; endAt: string; seriesId?: string }>(
  event: T,
  all: readonly T[],
  timeZone: string,
  fromDay: string,
  series: boolean,
): T[] {
  if (!series) return [event];
  const key = weeklySlotKey(event, timeZone);
  const pool = all.some((candidate) => candidate.id === event.id) ? all : [event, ...all];
  return pool.filter((candidate) => {
    const day = calendarDayOf(candidate.startAt, timeZone);
    if (!day || day < fromDay) return false;
    if (event.seriesId && candidate.seriesId === event.seriesId) return true;
    return weeklySlotKey(candidate, timeZone) === key;
  });
}

function looseTitle(title: string, hint: string): boolean {
  const name = title.toLowerCase();
  const wanted = hint.toLowerCase().trim();
  if (!wanted) return true;
  if (name.includes(wanted)) return true;
  if (/\b(fnm|friday night magic)\b/.test(wanted) && /\b(fnm|friday night magic)\b/.test(name)) return true;
  const words = wanted.split(/[^a-z0-9]+/).filter((word) => word.length > 3);
  return words.length > 0 && words.every((word) => name.includes(word));
}

/** The next date, on or after `fromDay`, with those hours. A missing day does not hide later Fridays. */
function upcomingSlot(
  events: ReadonlyArray<ShopCalendarEvent>,
  input: { fromDay: string; startTime: string; endTime: string; title: string; timeZone: string },
): { ok: true; event: ShopCalendarEvent } | { ok: false; problems: string[] } {
  const rows = events
    .filter((event) => {
      const day = calendarDayOf(event.startAt, input.timeZone);
      if (!day || (input.fromDay && day < input.fromDay)) return false;
      if (clockOf(event.startAt, input.timeZone) !== input.startTime) return false;
      if (input.endTime && clockOf(event.endAt, input.timeZone) !== input.endTime) return false;
      return looseTitle(event.title, input.title);
    })
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  if (!rows.length) {
    const when = input.fromDay ? ` on or after ${input.fromDay}` : "";
    const end = input.endTime ? ` and ends at ${input.endTime}` : "";
    return { ok: false, problems: [`No event${when} starts at ${input.startTime}${end}.`] };
  }
  const keys = new Set(rows.map((event) => weeklySlotKey(event, input.timeZone)));
  if (keys.size > 1) {
    const listed = rows.slice(0, 6).map((event) => `${calendarDayOf(event.startAt, input.timeZone)} ${clockOf(event.startAt, input.timeZone)} ${event.title}`).join("; ");
    return { ok: false, problems: [`More than one repeating event matches those hours. Say which: ${listed}.`] };
  }
  return { ok: true, event: rows[0]! };
}

function weeklySlotKey(event: { title: string; startAt: string; endAt: string }, timeZone: string): string {
  const day = calendarDayOf(event.startAt, timeZone);
  const weekday = day ? new Date(`${day}T12:00:00Z`).getUTCDay() : -1;
  return `${event.title.trim().toLowerCase().replace(/\s+/g, " ")}|${weekday}|${clockOf(event.startAt, timeZone)}|${clockOf(event.endAt, timeZone)}`;
}

/**
 * The published events that start on a day in the range, soonest first. The one filter both the
 * lookup and the flyer draft use, so "the Pokémon events next week" means the same events to both.
 */
export function filterCalendarEvents(events: ReadonlyArray<ShopCalendarEvent>, args: ShopCalendarArgs, timeZone: string = STORE_TIME_ZONE): ShopCalendarEvent[] {
  return events
    .filter((event) => {
      const day = calendarDayOf(event.startAt, timeZone);
      return Boolean(day) && day >= args.from && day <= args.to && (!args.category || eventMatchesCategory(event, args.category));
    })
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.title.localeCompare(b.title));
}

const dayWords = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date(iso));
const clockWords = (iso: string, timeZone: string) => new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const rangeWords = (args: ShopCalendarArgs) => {
  const words = (day: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${day}T12:00:00Z`));
  return args.from === args.to ? words(args.from) : `${words(args.from)} to ${words(args.to)}`;
};

export function flyerWords(event: Pick<ShopCalendarEvent, "hasPortraitFlyer" | "hasLandscapeFlyer">): string {
  if (event.hasPortraitFlyer && event.hasLandscapeFlyer) return "Portrait and landscape";
  if (event.hasPortraitFlyer) return "Portrait only";
  if (event.hasLandscapeFlyer) return "Landscape only";
  return "None";
}

export function calendarEventsAnswer(events: ReadonlyArray<ShopCalendarEvent>, args: ShopCalendarArgs, now: Date, timeZone: string = STORE_TIME_ZONE): ShopAnswer {
  const found = filterCalendarEvents(events, args, timeZone);
  const what = args.category ? `${args.category.replace(/_/g, " ")} events` : "events";
  const base = { title: `On the calendar: ${rangeWords(args)}`, href: "/admin/calendar", hrefLabel: "Open Events", asOf: now.toISOString() };
  const synced = events.map((event) => event.syncedAt ?? "").filter(Boolean).sort().pop();
  const syncNote = synced ? `As of ${dayWords(synced, timeZone)} at ${clockWords(synced, timeZone)}.` : "";
  if (!found.length) return { ...base, lines: [`No ${what} are on the calendar for ${rangeWords(args)}.`], ...(syncNote ? { note: syncNote } : {}) };
  const shown = found.slice(0, CALENDAR_MAX_ROWS);
  return {
    ...base,
    lines: [`${found.length} ${found.length === 1 ? what.replace(/s$/, "") : what} on the calendar for ${rangeWords(args)}.`],
    columns: ["Day", "Time", "Event", "Category", "Flyers"],
    rows: shown.map((event) => [
      dayWords(event.startAt, timeZone),
      event.allDay ? "All day" : `${clockWords(event.startAt, timeZone)} to ${clockWords(event.endAt, timeZone)}`,
      event.title,
      event.category.replace(/_/g, " "),
      flyerWords(event),
    ]),
    note: [found.length > shown.length ? `Showing the first ${shown.length} of ${found.length}.` : "", "This does not show how many people signed up.", syncNote].filter(Boolean).join(" "),
  };
}
