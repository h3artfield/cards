const formatters = new Map<string, Intl.DateTimeFormat>();

function wallClock(timeZone: string) {
  const known = formatters.get(timeZone);
  if (known) return known;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  formatters.set(timeZone, formatter);
  return formatter;
}

/** Wall-clock value for a datetime-local field in the shop's time zone. */
export function calendarLocalInput(instant: Date, timeZone: string) {
  const parts = wallClock(timeZone).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)!.value;
  return (
    value("year") + "-" + value("month") + "-" + value("day") + "T" + value("hour") + ":" + value("minute")
  );
}

export function calendarToday(timeZone?: string) {
  const now = new Date();
  return timeZone ? new Date(calendarLocalInput(now, timeZone).slice(0, 10) + "T12:00") : now;
}

/** Wall-clock local time in `timeZone` → ISO UTC. "2026-12-04 19:00" in Chicago is 7:00 PM Friday. */
export function localWallTimeToIso(local: string, timeZone: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim());
  if (!m) throw new Error(`Bad local time: ${local}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6] ?? 0);
  let guess = Date.UTC(y, mo - 1, d, h, mi, s);
  for (let i = 0; i < 4; i += 1) {
    const parts = wallClock(timeZone).formatToParts(new Date(guess));
    const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
    const asUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    );
    const wanted = Date.UTC(y, mo - 1, d, h, mi, s);
    guess += wanted - asUtc;
  }
  return new Date(guess).toISOString();
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

export function formatEventTimeRange(
  startAt: string,
  endAt: string,
  allDay?: boolean,
  timeZone?: string,
): string {
  if (allDay) return "All day";
  const start = new Date(startAt);
  const end = new Date(endAt);
  const opts: Intl.DateTimeFormatOptions = {
    hour: "numeric",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  };
  return `${start.toLocaleTimeString(undefined, opts).toLowerCase()} - ${end.toLocaleTimeString(undefined, opts).toLowerCase()}`;
}

/** Sunday-start grid covering full weeks for the month. */
export function calendarGridDays(month: Date): Date[] {
  const first = startOfMonth(month);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());

  const days: Date[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    days.push(d);
  }
  return days;
}

export function monthQueryRange(month: Date): { from: string; to: string } {
  const from = startOfMonth(month);
  const to = addMonths(from, 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

/** `YYYY-MM` → ISO range for that calendar month. */
export function monthRangeIso(monthKey: string, timeZone?: string): { from: string; to: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const monthIndex = Number(m[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return null;
  if (timeZone) {
    const next = new Date(Date.UTC(year, monthIndex + 1, 1)).toISOString().slice(0, 10);
    return {
      from: localWallTimeToIso(monthKey.trim() + "-01T00:00", timeZone),
      to: localWallTimeToIso(next + "T00:00", timeZone),
    };
  }
  const from = new Date(year, monthIndex, 1);
  const to = new Date(year, monthIndex + 1, 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

export function monthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function eventOverlapsDay(
  event: { startAt: string; endAt: string },
  day: Date,
  timeZone?: string,
): boolean {
  if (timeZone) {
    const first = Date.parse(event.startAt),
      end = Date.parse(event.endAt);
    if (!Number.isFinite(first) || !Number.isFinite(end)) return false;
    const key = monthKey(day) + "-" + String(day.getDate()).padStart(2, "0");
    return (
      calendarLocalInput(new Date(first), timeZone).slice(0, 10) <= key &&
      calendarLocalInput(new Date(Math.max(first, end - 1)), timeZone).slice(0, 10) >= key
    );
  }
  const start = new Date(event.startAt);
  const end = new Date(event.endAt);
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  // Ending at midnight is the close of the previous day, so Friday 7:00 PM to Saturday 12:00 AM stays on Friday.
  return start < dayEnd && end > dayStart;
}
