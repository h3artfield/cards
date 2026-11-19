import { STORE_TIME_ZONE } from "../../reports/daily-reports";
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
  // The app's copy of the Shopify calendar is refreshed when someone opens the Events tab. Say how old it is.
  const synced = events.map((event) => event.syncedAt ?? "").filter(Boolean).sort().pop();
  const syncNote = synced ? `Copied from the Shopify calendar ${dayWords(synced, timeZone)} at ${clockWords(synced, timeZone)}. Open the Events tab to refresh it.` : "";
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
