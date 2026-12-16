/** Store-local schedule math for the Quest Board. Timestamps stay offset-aware. */
export const STORE_ZONE = "America/Chicago";

const OFFSET = /(?:Z|[+-]\d{2}:\d{2})$/i;
const dateFormatters = new Map<string, Intl.DateTimeFormat>();

export type QuestKind = "event" | "closure" | "notice";
export type QuestStatus = "scheduled" | "cancelled" | "postponed";
export type QuestPhase = "past" | "upcoming" | "today" | "live" | "started-unconfirmed" | QuestStatus;

export type QuestRaw = {
  occurrenceId: string;
  title: string;
  categoryIds: string[];
  kind: QuestKind;
  status: QuestStatus;
  startAt?: string | null;
  endAt?: string | null;
  allDay?: boolean;
  startDay?: string;
  endDayExclusive?: string;
  registrationState?: string;
  featurePriority?: number;
  descriptionPlain?: string;
  sourceEventId?: string;
};

export type QuestItem = QuestRaw & {
  firstDay: string;
  lastDay: string;
  startMs: number;
  endMs: number | null;
  phase?: QuestPhase;
};

export function instant(value: string | null | undefined): number {
  if (typeof value !== "string" || !OFFSET.test(value)) return NaN;
  return Date.parse(value);
}

export function dayKey(value: number | string | Date, zone = STORE_ZONE): string {
  const d = new Date(value);
  if (!dateFormatters.has(zone)) {
    dateFormatters.set(
      zone,
      new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }),
    );
  }
  const parts = Object.fromEntries(dateFormatters.get(zone)!.formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function shiftDay(key: string, days: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function shiftMonth(month: string, delta: number): string {
  const d = new Date(`${month}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
}

export function monthBounds(month: string): [string, string] {
  return [`${month}-01`, `${shiftMonth(month, 1)}-01`];
}

export function timeLabel(event: QuestRaw, zone = STORE_ZONE): string {
  if (event.kind === "closure") return "Store closed";
  if (event.allDay) return "All day";
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const start = instant(event.startAt);
  const end = instant(event.endAt);
  if (!Number.isFinite(start)) return "Time to be confirmed";
  return Number.isFinite(end) && end > start
    ? `${fmt.format(start)} – ${fmt.format(end)}`
    : `${fmt.format(start)} · end time not confirmed`;
}

export function normalizeOccurrences(
  raw: QuestRaw[],
  zone = STORE_ZONE,
): { items: QuestItem[]; issues: Array<{ id?: string; reason: string }> } {
  const items: QuestItem[] = [];
  const issues: Array<{ id?: string; reason: string }> = [];
  const seen = new Set<string>();
  for (const e of raw) {
    if (
      !e?.occurrenceId ||
      !e.title ||
      !Array.isArray(e.categoryIds) ||
      !["event", "closure", "notice"].includes(e.kind) ||
      !["scheduled", "cancelled", "postponed"].includes(e.status)
    ) {
      issues.push({ id: e?.occurrenceId, reason: "invalid shape" });
      continue;
    }
    if (seen.has(e.occurrenceId)) {
      issues.push({ id: e.occurrenceId, reason: "duplicate occurrence ID" });
      continue;
    }
    seen.add(e.occurrenceId);
    const start = instant(e.startAt);
    const end = instant(e.endAt);
    const validEnd = Number.isFinite(end) && end > start;
    let first: string;
    let last: string;
    if (e.allDay) {
      const validDay = (x: unknown) =>
        typeof x === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(x) &&
        Number.isFinite(Date.parse(`${x}T12:00:00Z`)) &&
        new Date(`${x}T12:00:00Z`).toISOString().slice(0, 10) === x;
      if (!validDay(e.startDay) || !validDay(e.endDayExclusive) || e.endDayExclusive! <= e.startDay!) {
        issues.push({ id: e.occurrenceId, reason: "invalid all-day date range" });
        continue;
      }
      first = e.startDay!;
      last = shiftDay(e.endDayExclusive!, -1);
    } else {
      if (!Number.isFinite(start)) {
        issues.push({ id: e.occurrenceId, reason: "invalid start timestamp" });
        continue;
      }
      first = dayKey(start, zone);
      last = validEnd ? dayKey(end - 1, zone) : first;
      if (!validEnd) issues.push({ id: e.occurrenceId, reason: "unknown or invalid end; do not infer duration" });
    }
    items.push({ ...e, firstDay: first, lastDay: last, startMs: start, endMs: validEnd ? end : null });
  }
  return { items, issues };
}

export function eventPhase(e: QuestItem, now: number, today: string): QuestPhase {
  if (e.status !== "scheduled") return e.status;
  if (e.lastDay < today) return "past";
  if (e.firstDay > today) return "upcoming";
  if (e.allDay) return "today";
  if (e.startMs > now) return "upcoming";
  if (e.endMs !== null) return e.endMs <= now ? "past" : "live";
  return "started-unconfirmed";
}

export function canRegister(e: { kind?: string; status?: string; phase?: string; registrationState?: string }): boolean {
  return (
    e.kind === "event" &&
    e.status === "scheduled" &&
    ["live", "upcoming", "today", "started-unconfirmed"].includes(e.phase ?? "") &&
    e.registrationState === "open" &&
    e.phase !== "started-unconfirmed"
  );
}

export function selectBoard(input: {
  items: QuestItem[];
  month: string;
  anchorDay: string;
  explicitDay?: boolean;
  categoryId?: string;
  now?: number;
  zone?: string;
}): {
  today: string;
  featured: QuestItem | null;
  dayEvents: QuestItem[];
  upcoming: QuestItem[];
  notices: QuestItem[];
  history: QuestItem[];
  monthItems: QuestItem[];
} {
  const zone = input.zone ?? STORE_ZONE;
  const now = input.now ?? Date.now();
  const categoryId = input.categoryId ?? "all";
  const today = dayKey(now, zone);
  const [first, next] = monthBounds(input.month);
  const last = shiftDay(next, -1);
  if (input.anchorDay < first || input.anchorDay > last) throw new Error("anchorDay must be in visible month");
  const filter = (e: QuestItem) => e.kind !== "event" || categoryId === "all" || e.categoryIds.includes(categoryId);
  const order = (a: QuestItem, b: QuestItem) =>
    a.firstDay.localeCompare(b.firstDay) ||
    (Number.isFinite(a.startMs) ? a.startMs : -Infinity) - (Number.isFinite(b.startMs) ? b.startMs : -Infinity) ||
    a.occurrenceId.localeCompare(b.occurrenceId);
  const monthItems = input.items
    .filter((e) => e.firstDay <= last && e.lastDay >= first && filter(e))
    .map((e) => ({ ...e, phase: eventPhase(e, now, today) }))
    .sort(order);
  const fromAnchor = monthItems.filter((e) => e.lastDay >= input.anchorDay);
  const isHistory = input.anchorDay < today;
  const windowEnd = input.explicitDay ? input.anchorDay : [shiftDay(input.anchorDay, 6), last].sort()[0]!;
  const featurePool = fromAnchor.filter(
    (e) => e.kind === "event" && e.status === "scheduled" && e.phase !== "past" && e.firstDay <= windowEnd && e.lastDay >= input.anchorDay,
  );
  const priority = (e: QuestItem) => (Number.isFinite(e.featurePriority) ? e.featurePriority! : 0);
  const featured = isHistory ? null : (featurePool.sort((a, b) => priority(b) - priority(a) || order(a, b))[0] ?? null);
  const remaining = fromAnchor.filter((e) => e.occurrenceId !== featured?.occurrenceId);
  return {
    today,
    featured,
    dayEvents: remaining.filter((e) => e.firstDay <= input.anchorDay && e.lastDay >= input.anchorDay),
    upcoming: remaining.filter((e) => e.kind === "event" && e.status === "scheduled" && e.phase !== "past" && e.firstDay > input.anchorDay),
    notices: remaining.filter((e) => (e.kind !== "event" || e.status !== "scheduled") && e.firstDay > input.anchorDay),
    history: remaining.filter((e) => e.kind === "event" && e.phase === "past" && e.firstDay > input.anchorDay),
    monthItems,
  };
}

// Keep the selected night's event separate from the three pageable notices.
export function lodgePostings(items: QuestItem[], day: string, zone = STORE_ZONE) {
  const hours = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" });
  const evening = (item: QuestItem) => !item.allDay && Number(hours.format(item.startMs)) >= 17;
  const onDay = items.filter(
    (item) =>
      item.firstDay <= day && item.lastDay >= day && item.kind === "event" && item.status === "scheduled",
  );
  const nightly =
    items.find((item) => item.kind === "closure" && item.status === "scheduled" && item.firstDay <= day && day <= item.lastDay) ??
    onDay.find((item) => item.phase === "live") ??
    onDay.find((item) => evening(item) && item.phase !== "past") ??
    onDay.find((item) => item.phase !== "past") ??
    onDay.at(-1);
  const remaining = items.filter((item) => item !== nightly);
  const notices = [
    ...remaining.filter((item) => item.lastDay >= day && item.phase !== "past"),
    ...remaining.filter((item) => item.lastDay >= day && item.phase === "past"),
    ...remaining.filter((item) => item.lastDay < day).reverse(),
  ];
  return { nightly, notices, isEvening: Boolean(nightly?.kind === "event" && evening(nightly)) };
}
