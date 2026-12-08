import { checkPostText } from "./discord-post";
import type { Redactor } from "./redact";

/**
 * A calendar event the assistant has drafted for the owner to approve.
 *
 * The model can only cause a draft to exist. Putting it on the store's public calendar happens in the
 * proposal route, after the owner has read the card, changed what they like and typed their PIN.
 * Everything here is pure: reading a draft, checking it, and turning the shop's local date and times
 * into moments.
 */

export const EVENT_TITLE_MAX_CHARS = 80;
export const EVENT_DESCRIPTION_MAX_CHARS = 600;
/** Its own count, apart from Discord posts: a week of events is entered in one sitting. */
export const CALENDAR_EVENTS_PER_DAY = 10;
export const EVENT_MAX_DAYS_AHEAD = 366;
/** Used when the person gave a start and no end. The card shows the end so they can change it. */
export const EVENT_DEFAULT_HOURS = 3;

/** All in the shop's own time zone, the way the owner said them. */
export type EventDraft = {
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM, 24-hour */
  startTime: string;
  /** HH:MM, 24-hour. Later the same day, or 00:00 when they said it runs until midnight. */
  endTime: string;
  /** A category id the store has. Left out, the calendar files it under "other". */
  category?: string;
  description?: string;
  /** The same day and time each week, from `date` through `until`. */
  weekly?: boolean;
  /** YYYY-MM-DD, the last day of a weekly series. */
  until?: string;
  /** Make portrait and landscape images when the owner approves. */
  makeFlyers?: boolean;
  /** Entry fee in dollars, when they named one. */
  cost?: number;
  /**
   * Set by the server when this card changes an event already on the calendar.
   * Never taken from the model or the browser: approval copies it off the stored proposal.
   */
  replacesId?: string;
  /** The later dates of that weekly series change too. */
  series?: boolean;
  /** Take the event off the calendar. */
  remove?: boolean;
};

export type EventCategory = { id: string; label: string };

export type EventCheckContext = {
  redactor: Redactor;
  allowedHosts: string[];
  now: Date;
  timeZone: string;
  categories: ReadonlyArray<EventCategory>;
};

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

const oneLine = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** "6pm", "6:30 PM", "18:00", "noon" → "18:00". Anything else → "". */
export function readClockTime(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim().toLowerCase().replace(/\./g, "");
  if (text === "noon") return "12:00";
  if (text === "midnight") return "00:00";
  const match = /^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?$/.exec(text);
  if (!match) return "";
  let hour = Number(match[1]);
  const minute = match[2] ?? "00";
  if (match[3]) {
    if (hour < 1 || hour > 12) return "";
    hour = (hour % 12) + (match[3] === "pm" ? 12 : 0);
  } else if (!match[2] || hour > 23) {
    // A bare "6" does not say morning or evening.
    return "";
  }
  return `${String(hour).padStart(2, "0")}:${minute}`;
}

function isRealDate(date: string): boolean {
  const match = DATE.exec(date);
  if (!match) return false;
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return parsed.getUTCFullYear() === Number(match[1]) && parsed.getUTCMonth() === Number(match[2]) - 1 && parsed.getUTCDate() === Number(match[3]);
}

/** The end used when none was given: a few hours on, never past the end of the day. */
export function defaultEndTime(startTime: string): string {
  const match = TIME.exec(startTime);
  if (!match) return "";
  const minutes = Math.min(Number(match[1]) * 60 + Number(match[2]) + EVENT_DEFAULT_HOURS * 60, 23 * 60 + 59);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * Tidies what a model or a browser sent into a draft. It never fails: a field that is missing or
 * malformed comes back empty and `checkEventDraft` says what is wrong, in words for the owner.
 * `endAssumed` is true when no usable end was given and the default was filled in.
 * `untilAssumed` is true when a weekly series was given no last day, so it runs for a year.
 */
export function readEventDraft(raw: unknown): { draft: EventDraft; endAssumed: boolean; untilAssumed: boolean } {
  const from = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const date = typeof from.date === "string" ? from.date.trim() : "";
  const startTime = readClockTime(from.startTime ?? from.start_time);
  const givenEnd = readClockTime(from.endTime ?? from.end_time);
  const category = oneLine(from.category, 40).toLowerCase();
  const description = typeof from.description === "string" ? from.description.replace(/\r\n/g, "\n").trim().slice(0, EVENT_DESCRIPTION_MAX_CHARS * 2) : "";
  const weekly = from.repeat === "weekly" || from.weekly === true;
  const givenUntil = typeof (from.until ?? from.repeat_until) === "string" ? String(from.until ?? from.repeat_until).trim() : "";
  const until = weekly ? (isRealDate(givenUntil) ? givenUntil : addDays(date, 364)) : "";
  const draft: EventDraft = {
    title: oneLine(from.title, EVENT_TITLE_MAX_CHARS * 2),
    date,
    startTime,
    endTime: givenEnd || defaultEndTime(startTime),
  };
  if (category) draft.category = category;
  if (description) draft.description = description;
  if (weekly) {
    draft.weekly = true;
    if (until) draft.until = until;
  }
  if (from.makeFlyers === true || from.make_flyers === true) draft.makeFlyers = true;
  const costRaw = from.cost ?? from.entry_fee;
  if (typeof costRaw === "number" && Number.isFinite(costRaw) && costRaw >= 0 && costRaw <= 10_000) draft.cost = Math.round(costRaw * 100) / 100;
  return { draft, endAssumed: !givenEnd && Boolean(startTime), untilAssumed: weekly && !isRealDate(givenUntil) && Boolean(until) };
}

function addDays(date: string, days: number): string {
  const match = DATE.exec(date);
  if (!match || !isRealDate(date)) return "";
  const next = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return next.toISOString().slice(0, 10);
}

/** Minutes the zone is ahead of UTC at that moment (negative west of Greenwich). */
function zoneOffsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** "Until midnight" after an evening start: 00:00 is the next midnight, not the morning of the same day. */
export function endsNextMidnight(startTime: string, endTime: string): boolean {
  return endTime === "00:00" && TIME.test(startTime) && startTime > "00:00";
}

/** A date and a clock time in the shop's zone, as a moment. Null when either is malformed or the zone is unknown. */
export function localToIso(date: string, time: string, timeZone: string): string | null {
  const day = DATE.exec(date);
  const clock = TIME.exec(time);
  if (!day || !clock || !isRealDate(date)) return null;
  try {
    const wall = Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]), Number(clock[1]), Number(clock[2]));
    // Two passes: the first guess can land on the other side of a daylight-saving change.
    let moment = wall - zoneOffsetMinutes(new Date(wall), timeZone) * 60_000;
    moment = wall - zoneOffsetMinutes(new Date(moment), timeZone) * 60_000;
    return new Date(moment).toISOString();
  } catch {
    return null;
  }
}

/** When the event ends. Midnight after a later start is 00:00 on the next calendar day. */
export function eventEndIso(date: string, startTime: string, endTime: string, timeZone: string): string | null {
  const endDate = endsNextMidnight(startTime, endTime) ? addDays(date, 1) : date;
  return endDate ? localToIso(endDate, endTime, timeZone) : null;
}

const twelveHour = (time: string): string => {
  const match = TIME.exec(time);
  if (!match) return time;
  const hour = Number(match[1]);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${match[2]} ${hour < 12 ? "AM" : "PM"}`;
};

/** "Fri, Nov 27, 2026" for a YYYY-MM-DD, whatever zone the server is in. */
export function eventDayWords(date: string): string {
  const match = DATE.exec(date);
  if (!match || !isRealDate(date)) return date;
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(
    new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)),
  );
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function weekdayName(date: string): string {
  const match = DATE.exec(date);
  if (!match || !isRealDate(date)) return "";
  return WEEKDAYS[new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)).getUTCDay()] ?? "";
}

/** One line a person can read back: what, when, and the category if there is one. */
export function eventDraftSummary(draft: EventDraft, categories: ReadonlyArray<EventCategory> = []): string {
  const label = draft.category ? categories.find((category) => category.id === draft.category)?.label ?? draft.category : "";
  const when = draft.weekly
    ? `every ${weekdayName(draft.date)} from ${eventDayWords(draft.date)} through ${eventDayWords(draft.until ?? draft.date)}`
    : eventDayWords(draft.date);
  const image = draft.makeFlyers ? ", with an image" : "";
  const endWords = endsNextMidnight(draft.startTime, draft.endTime) ? "midnight" : twelveHour(draft.endTime);
  const fee = draft.cost != null ? `, $${draft.cost % 1 === 0 ? draft.cost.toFixed(0) : draft.cost.toFixed(2)} entry` : "";
  const line = `${draft.title}: ${when}, ${twelveHour(draft.startTime)} to ${endWords}${label ? ` (${label})` : ""}${fee}${image}`;
  if (draft.remove) return `Removes ${draft.title} on ${eventDayWords(draft.date)}${draft.series ? ", and every later date in that weekly series" : ""}.`;
  if (draft.replacesId) return `Changes the event already on the calendar${draft.series ? ", and every later date in that weekly series" : ""}: ${line}`;
  return line;
}

/**
 * Everything that would stop this draft going on the public calendar, in words for the owner. Run
 * when the assistant drafts it and again, on the fields as the owner left them, when they approve.
 */
export function checkEventDraft(draft: EventDraft, ctx: EventCheckContext): string[] {
  const problems: string[] = [];
  if (!draft.title) problems.push("It has no title.");
  else if (draft.title.length > EVENT_TITLE_MAX_CHARS) problems.push(`The title is ${draft.title.length} characters; keep it to ${EVENT_TITLE_MAX_CHARS}.`);
  if ((draft.description ?? "").length > EVENT_DESCRIPTION_MAX_CHARS) {
    problems.push(`The description is ${(draft.description ?? "").length} characters; keep it to ${EVENT_DESCRIPTION_MAX_CHARS}.`);
  }

  const startAt = localToIso(draft.date, draft.startTime, ctx.timeZone);
  const endAt = eventEndIso(draft.date, draft.startTime, draft.endTime, ctx.timeZone);
  if (!isRealDate(draft.date)) problems.push("The date isn't one the calendar can read. Use the form 2026-11-27.");
  else if (!TIME.test(draft.startTime)) problems.push("It has no start time.");
  else if (!TIME.test(draft.endTime)) problems.push("It has no end time.");
  else if (!startAt || !endAt) problems.push("The date and time could not be worked out for the store's time zone.");
  else {
    if (draft.endTime <= draft.startTime && !endsNextMidnight(draft.startTime, draft.endTime)) problems.push("It ends before it starts. An event has to end later the same day.");
    if (!draft.remove && Date.parse(startAt) <= ctx.now.getTime()) problems.push("It starts in the past.");
    if (Date.parse(startAt) > ctx.now.getTime() + EVENT_MAX_DAYS_AHEAD * 86_400_000) problems.push("It is more than a year away.");
  }

  if (draft.weekly) {
    if (!draft.until || !isRealDate(draft.until)) problems.push("A weekly event needs a last day, like 2027-11-26.");
    else if (draft.date && draft.until < draft.date) problems.push("The weekly series ends before it starts.");
    else if (draft.date && Date.parse(`${draft.until}T00:00:00Z`) - Date.parse(`${draft.date}T00:00:00Z`) > EVENT_MAX_DAYS_AHEAD * 86_400_000) {
      problems.push("A weekly series can run for up to a year.");
    }
  }

  if (draft.category && !ctx.categories.some((category) => category.id === draft.category)) {
    problems.push(`"${draft.category}" isn't one of the store's event categories.`);
  }

  // The calendar is public. The same rules as a public post: nobody named, no stray links, nothing about what the store pays.
  const words = [draft.title, draft.description ?? ""].filter(Boolean).join("\n");
  if (words) {
    for (const problem of checkPostText(words, { redactor: ctx.redactor, allowedHosts: ctx.allowedHosts })) {
      if (!/^It is [\d,]+ characters/.test(problem)) problems.push(problem.replace(/^It mentions people or roles\. Posts cannot ping anyone\.$/, "It mentions people or roles."));
    }
  }
  return [...new Set(problems)];
}

/** What putting the event on the calendar came to. Never text from the outside service. */
export type EventCreateResult =
  /** It is on the calendar. `flyersMissing` lists the flyers that could not be made. */
  | { outcome: "ok"; flyersMissing: Array<"portrait" | "landscape">; /** False when nobody asked for an image. Left out, flyers were attempted. */ flyersRequested?: boolean; /** How many dates a change or a removal touched. */ changed?: number }
  /** Nothing was created. */
  | { outcome: "failed"; code: string }
  /** No clear answer: it may or may not be on the calendar. */
  | { outcome: "unknown"; code: string };

export type EventCreator = (input: { storeId: string; draft: EventDraft; startAt: string; endAt: string }) => Promise<EventCreateResult>;

/** The time zone and categories of one store, read when a draft is checked. */
export type EventContextSource = (storeId: string) => Promise<{ timeZone: string; categories: EventCategory[] }>;

/* ---------------------------------------------------------------------------------------------
 * Flyers for events already on the calendar.
 * ------------------------------------------------------------------------------------------- */

export type FlyerOrientation = "portrait" | "landscape";
export const FLYER_ORIENTATIONS: ReadonlyArray<FlyerOrientation> = ["portrait", "landscape"];
/**
 * Each flyer is a paid picture that takes the picture service up to a minute. One approval covers at
 * most this many events (two pictures each), so the whole card finishes inside one request.
 */
export const FLYER_MAX_EVENTS = 4;
/** Approved flyer batches a day. */
export const FLYER_BATCHES_PER_DAY = 5;

/** Which events get which flyers. The events are found by the server; the model never names an id. */
export type FlyerRequest = {
  events: Array<{ id: string; title: string; startAt: string }>;
  orientations: FlyerOrientation[];
};

export function readFlyerOrientations(raw: unknown): FlyerOrientation[] {
  const asked = Array.isArray(raw) ? raw.map((value) => String(value).trim().toLowerCase()) : [];
  const picked = FLYER_ORIENTATIONS.filter((orientation) => asked.includes(orientation));
  return picked.length ? picked : [...FLYER_ORIENTATIONS];
}

const orientationWords = (orientations: ReadonlyArray<FlyerOrientation>) =>
  orientations.length === 2 ? "Portrait and landscape flyers" : `${orientations[0] === "landscape" ? "Landscape" : "Portrait"} flyers`;

export function flyerRequestSummary(request: FlyerRequest, timeZone: string): string {
  const day = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
  const count = request.events.length;
  return `${orientationWords(request.orientations)} for ${count} event${count === 1 ? "" : "s"}: ${request.events.map((event) => `${event.title} (${day(event.startAt)})`).join("; ")}`;
}

/** What is wrong with a flyer request, in words for the owner. `current` is the store's events as they are now. */
export function checkFlyerRequest(request: FlyerRequest, current: ReadonlyArray<{ id: string }>): string[] {
  const problems: string[] = [];
  if (!request.events.length) problems.push("There are no events to make flyers for.");
  if (request.events.length > FLYER_MAX_EVENTS) problems.push(`That is ${request.events.length} events. Flyers can be made for ${FLYER_MAX_EVENTS} at a time; ask for a shorter stretch.`);
  if (!request.orientations.length) problems.push("It doesn't say portrait or landscape.");
  const known = new Set(current.map((event) => event.id));
  const gone = request.events.filter((event) => !known.has(event.id));
  if (gone.length) problems.push(`${gone.length === 1 ? `"${gone[0]!.title}" is` : `${gone.length} of these events are`} no longer on the calendar. Ask again for a fresh list.`);
  return problems;
}

/** One flyer that could not be made. Never text from the picture service. */
export type FlyerFailure = { title: string; orientation: FlyerOrientation };
export type FlyerMakeResult = { made: number; failed: FlyerFailure[] };
export type FlyerMaker = (input: { storeId: string; request: FlyerRequest }) => Promise<FlyerMakeResult>;

export function flyerResultMessage(result: FlyerMakeResult): string {
  const total = result.made + result.failed.length;
  if (!result.failed.length) return `${result.made} flyer${result.made === 1 ? " was" : "s were"} made and saved on the event${total > 2 ? "s" : ""}. They are on the Events tab.`;
  const failures = result.failed.slice(0, 6).map((failure) => `${failure.title} (${failure.orientation})`).join("; ");
  return `${result.made} of ${total} flyers were made and saved; they are on the Events tab. Could not be made: ${failures}${result.failed.length > 6 ? "; and more" : ""}. Try those again from the Events tab.`;
}
