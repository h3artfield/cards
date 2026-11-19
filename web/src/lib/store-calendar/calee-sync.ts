import { dataStore } from "@/lib/storage/data-store";
import { categoryMeta, slugifyCategoryId } from "./categories";
import {
  createCaleeEvent,
  expandCaleeEventsForSync,
  fetchCaleeFrontEvents,
  type CaleeEvent,
  type CaleeTag,
} from "./calee-client";
import { DEFAULT_CALENDAR_SETTINGS, type StoreEvent } from "./types";

/** Wall-clock local time in `timeZone` → ISO UTC. */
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
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((p) => p.type === type)?.value);
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    const wanted = Date.UTC(y, mo - 1, d, h, mi, s);
    guess += wanted - asUtc;
  }
  return new Date(guess).toISOString();
}

export function isoToLocalParts(iso: string, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

function categoryFromCalee(event: CaleeEvent, tags: CaleeTag[]): string {
  const tag = tags.find((t) => t.id === event.tag_id);
  if (tag?.tag_name) {
    const slug = slugifyCategoryId(tag.tag_name);
    if (slug === "pokemon") return "pokemon";
    if (slug === "set-release") return "set_release";
    if (slug === "prerelease") return "prerelease";
    if (slug === "standard") return "standard";
    if (slug === "commander") return "commander";
    return slug || "other";
  }
  const title = event.event_title.toLowerCase();
  if (/\bpokemon|pokémon\b/.test(title)) return "pokemon";
  if (/\bcommander|cedh\b/.test(title)) return "commander";
  if (/\bprerelease|pre-release\b/.test(title)) return "prerelease";
  if (/\briftbound\b/.test(title)) return "riftbound";
  if (/\blorcana\b/.test(title)) return "lorcana";
  if (/\bwarhammer\b/.test(title)) return "warhammer";
  if (/\bmagic|mtg|pauper|standard|modern|pioneer\b/.test(title)) return "magic";
  return "other";
}

function externalSignupUrl(event: CaleeEvent): string | undefined {
  const raw = event.external_url?.trim();
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://${raw}`;
}

export function caleeEventToStoreEvent(
  storeId: string,
  event: CaleeEvent,
  tags: CaleeTag[],
  timeZone: string,
  existing?: StoreEvent,
): StoreEvent {
  const now = new Date().toISOString();
  const category = categoryFromCalee(event, tags);
  const color = event.event_color?.trim() || categoryMeta(category).color;
  const capacityRaw = event.register_max_count;
  const capacity =
    capacityRaw != null && String(capacityRaw).trim() !== "" && Number(capacityRaw) > 0
      ? Math.trunc(Number(capacityRaw))
      : undefined;
  const occurrenceDate = event.occurrenceDate?.trim();
  const id = occurrenceDate
    ? `calee-${event.event_id}-${occurrenceDate}`
    : existing?.id ?? `calee-${event.event_id}`;
  return {
    id,
    storeId,
    title: event.event_title.trim() || "Untitled event",
    description: event.event_details?.trim() || undefined,
    category,
    color,
    startAt: localWallTimeToIso(event.start_date_time, event.iana_timezone?.trim() || timeZone),
    endAt: localWallTimeToIso(event.end_date_time, event.iana_timezone?.trim() || timeZone),
    capacity: capacity ?? existing?.capacity,
    cost: existing?.cost,
    requiredBracket: existing?.requiredBracket,
    signupUrl: externalSignupUrl(event) ?? existing?.signupUrl,
    published: true,
    seriesId: Number(event.is_recurring) === 1 ? `calee-series-${event.event_id}` : existing?.seriesId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    flyer: existing?.flyer,
    flyers: existing?.flyers,
    caleeEventId: event.event_id,
    caleeSyncedAt: now,
  };
}

export type CaleeSyncResult = {
  upserted: number;
  removed: number;
  /** Published app-only rows cleared so the tab matches Shopify (seed leftovers, etc.). */
  removedAppOnly: number;
  totalFromCalee: number;
  /** Rows after expanding weekly series (what Shopify's month view shows). */
  totalOccurrences: number;
  timeZone: string;
};

function storeIdForCaleeOccurrence(event: CaleeEvent): string {
  return event.occurrenceDate
    ? `calee-${event.event_id}-${event.occurrenceDate}`
    : `calee-${event.event_id}`;
}

/**
 * Copies every published Calee event into the app calendar, expanding weekly
 * series the same way Shopify's calendar UI does. Rows from Calee that are gone
 * (or old unexpanded anchors) are deleted. Published app-only leftovers are
 * removed too so the Events tab matches Shopify; unpublished drafts are kept.
 */
export async function syncCaleeEventsIntoStore(storeId: string): Promise<CaleeSyncResult> {
  const settings = await dataStore.getSettings(storeId);
  const shopDomain = settings.shopifyIntegration?.shopDomain?.trim();
  if (!shopDomain) throw new Error("Connect Shopify before syncing the Calee calendar.");

  const calendar =
    settings.calendarSettings?.caleeCalendarId?.trim() ||
    DEFAULT_CALENDAR_SETTINGS.caleeCalendarId ||
    "1";
  const { events, tags, timeZone } = await fetchCaleeFrontEvents({ shopDomain, calendarId: calendar });
  const occurrences = expandCaleeEventsForSync(events);

  const existing = await dataStore.listStoreEvents(storeId);
  const byId = new Map(existing.map((row) => [row.id, row]));
  // Prefer a same-day occurrence when migrating flyers off an old unexpanded row.
  const byCaleeDay = new Map<string, StoreEvent>();
  for (const row of existing) {
    if (!row.caleeEventId) continue;
    const day = row.startAt.slice(0, 10);
    byCaleeDay.set(`${row.caleeEventId}:${day}`, row);
  }

  const keepIds = new Set<string>();
  let upserted = 0;
  for (const remote of occurrences) {
    const id = storeIdForCaleeOccurrence(remote);
    keepIds.add(id);
    const day = remote.occurrenceDate ?? remote.start_date_time.slice(0, 10);
    const existingRow =
      byId.get(id) ??
      byCaleeDay.get(`${remote.event_id}:${day}`) ??
      byId.get(`calee-${remote.event_id}`);
    const next = caleeEventToStoreEvent(storeId, remote, tags, timeZone, existingRow);
    await dataStore.saveStoreEvent(next);
    upserted += 1;
  }

  let removed = 0;
  let removedAppOnly = 0;
  for (const row of existing) {
    if (row.caleeEventId) {
      if (keepIds.has(row.id)) continue;
      await dataStore.deleteStoreEvent(row.id);
      removed += 1;
      continue;
    }
    // Published rows with no Calee id are almost always old seed/manual copies.
    // Leaving them makes the tab look wrong next to Shopify.
    if (row.published) {
      await dataStore.deleteStoreEvent(row.id);
      removedAppOnly += 1;
    }
  }

  return {
    upserted,
    removed,
    removedAppOnly,
    totalFromCalee: events.length,
    totalOccurrences: occurrences.length,
    timeZone,
  };
}

export type CreateStoreAndCaleeEventInput = {
  storeId: string;
  title: string;
  startAt: string;
  endAt: string;
  category?: string;
  description?: string;
  color?: string;
  /** Defaults to the store calendar Discord invite. */
  discordUrl?: string;
  location?: string;
};

/**
 * Creates the event on Calee (Shopify calendar) and mirrors it in the app.
 * Flyer generation is separate so the caller can request portrait/landscape.
 */
export async function createStoreAndCaleeEvent(input: CreateStoreAndCaleeEventInput): Promise<StoreEvent> {
  const settings = await dataStore.getSettings(input.storeId);
  const shopDomain = settings.shopifyIntegration?.shopDomain?.trim();
  if (!shopDomain) throw new Error("Connect Shopify before posting to the Calee calendar.");

  const timeZone = settings.calendarSettings?.timezone ?? DEFAULT_CALENDAR_SETTINGS.timezone;
  const calendarId =
    settings.calendarSettings?.caleeCalendarId?.trim() ||
    DEFAULT_CALENDAR_SETTINGS.caleeCalendarId ||
    "1";
  const discord =
    input.discordUrl?.trim() ||
    settings.calendarSettings?.discordInviteUrl?.trim() ||
    DEFAULT_CALENDAR_SETTINGS.discordInviteUrl ||
    "https://discord.gg/mxWCCqkrxH";

  const start = isoToLocalParts(input.startAt, timeZone);
  const end = isoToLocalParts(input.endAt, timeZone);
  const category = input.category?.trim() || "other";
  const color = input.color?.trim() || categoryMeta(category).color;

  const { eventId } = await createCaleeEvent({
    shopDomain,
    calendarId,
    title: input.title.trim(),
    startDate: start.date,
    endDate: end.date,
    startTime: start.time,
    endTime: end.time,
    location: input.location?.trim() || "The Game Lodge",
    details: input.description?.trim() || "",
    externalUrl: discord,
    externalUrlBtnText: "Click here to join our Discord!",
    color,
  });

  const now = new Date().toISOString();
  const event: StoreEvent = {
    id: `calee-${eventId}`,
    storeId: input.storeId,
    title: input.title.trim(),
    description: input.description?.trim() || undefined,
    category,
    color,
    startAt: input.startAt,
    endAt: input.endAt,
    signupUrl: discord.startsWith("http") ? discord : `https://${discord}`,
    published: true,
    createdAt: now,
    updatedAt: now,
    caleeEventId: eventId,
    caleeSyncedAt: now,
  };
  return dataStore.saveStoreEvent(event);
}
