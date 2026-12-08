import { eventEndIso, localToIso, type EventContextSource, type EventCreator, type FlyerMaker, type FlyerOrientation } from "@/lib/shop-assistant/calendar-event";
import type { StoredCalendarEvent } from "@/lib/shop-assistant/load";
import { calendarDayOf, seriesTargets } from "@/lib/shop-assistant/tools/calendar-events";
import { resolveStoreEventCategories } from "@/lib/store-calendar/categories";
import { normalizeStoreEventInput } from "@/lib/store-calendar/normalize";
import { saveEventFlyers } from "@/lib/store-calendar/save-flyer";
import { createRecurringStoreEvents } from "@/lib/store-calendar/seed-calendar";
import { DEFAULT_CALENDAR_SETTINGS, type StoreEvent } from "@/lib/store-calendar/types";
import { dataStore } from "@/lib/storage/data-store";

/**
 * The calendar work the assistant's cards lead to. None of it is reachable by the conversation
 * model: these run from the proposal route, after the owner's PIN, or (the two readers) to check a
 * draft. `storeId` is always the signed-in session's store. A change card updates the event it
 * names, and a removal card deletes it. Neither one calls the old Shopify calendar.
 */

/** This store's events, for the calendar lookup and for checking a flyer request. Read only: it does not sync. */
export async function storeEventsFor(storeId: string): Promise<StoredCalendarEvent[]> {
  return (await dataStore.listStoreEvents(storeId)) as unknown as StoredCalendarEvent[];
}

export const calendarContextFor: EventContextSource = async (storeId) => {
  const settings = await dataStore.getSettings(storeId);
  return {
    timeZone: settings.calendarSettings?.timezone ?? DEFAULT_CALENDAR_SETTINGS.timezone,
    categories: resolveStoreEventCategories(settings.calendarSettings?.customCategories).map((category) => ({ id: category.id, label: category.label })),
  };
};

/** The store calendar lives in the app, so an approved event can always be saved. */
export async function calendarConnected(_storeId: string): Promise<boolean> {
  return true;
}

export const flyersReady = (): boolean => Boolean(process.env.OPENAI_API_KEY?.trim());

/**
 * Puts an approved event on the store calendar. A weekly draft becomes one event per week
 * through its last day. An image is made only when the draft asked for one.
 */
export const createCalendarEvent: EventCreator = async ({ storeId, draft, startAt, endAt }) => {
  const settings = await dataStore.getSettings(storeId);
  const timeZone = settings.calendarSettings?.timezone ?? DEFAULT_CALENDAR_SETTINGS.timezone;
  if (draft.replacesId) {
    try {
      const existing = await dataStore.getStoreEvent(draft.replacesId);
      if (!existing || existing.storeId !== storeId) return { outcome: "failed", code: "missing" };
      const targets = seriesTargets(existing, await dataStore.listStoreEvents(storeId), timeZone, draft.date, Boolean(draft.series));
      if (!targets.some((event) => event.id === existing.id)) return { outcome: "failed", code: "missing" };
      if (draft.remove) {
        await dataStore.deleteStoreEvents(targets.map((event) => event.id));
        await dataStore.logAdminAction({ action: "shop_agent_remove_calendar_event", eventId: existing.id, seriesId: existing.seriesId, count: targets.length }).catch(() => undefined);
        return { outcome: "ok", flyersRequested: false, flyersMissing: [], changed: targets.length };
      }
      const updates = targets.map((event) => {
        const day = calendarDayOf(event.startAt, timeZone);
        return { event, startAt: localToIso(day, draft.startTime, timeZone), endAt: eventEndIso(day, draft.startTime, draft.endTime, timeZone) };
      });
      if (updates.some((update) => !update.startAt || !update.endAt)) return { outcome: "failed", code: "time" };
      let named = existing;
      for (const update of updates) {
        const saved = await dataStore.saveStoreEvent({
          ...update.event,
          title: draft.title,
          description: draft.description ?? update.event.description,
          category: draft.category || update.event.category,
          startAt: update.startAt!,
          endAt: update.endAt!,
          cost: draft.cost != null ? draft.cost : update.event.cost,
          updatedAt: new Date().toISOString(),
        });
        if (saved.id === existing.id) named = saved;
      }
      await dataStore.logAdminAction({ action: "shop_agent_update_calendar_event", eventId: existing.id, seriesId: existing.seriesId, count: targets.length }).catch(() => undefined);
      if (!draft.makeFlyers) return { outcome: "ok", flyersRequested: false, flyersMissing: [] };
      if (!flyersReady()) return { outcome: "ok", flyersRequested: true, flyersMissing: ["portrait", "landscape"] };
      const pictures = await saveEventFlyers(storeId, named, ["portrait", "landscape"]);
      const flyersMissing = pictures.errors.map((error) => (error.startsWith("landscape") ? "landscape" : "portrait")) as FlyerOrientation[];
      return { outcome: "ok", flyersRequested: true, flyersMissing };
    } catch {
      console.warn("[shop-agent-calendar] the event could not be changed");
      return { outcome: "failed", code: "save_failed" };
    }
  }
  const discord = settings.calendarSettings?.discordInviteUrl?.trim() || DEFAULT_CALENDAR_SETTINGS.discordInviteUrl;
  const signupUrl = discord ? (discord.startsWith("http") ? discord : `https://${discord}`) : undefined;
  const body = {
    title: draft.title,
    description: draft.description,
    category: draft.category ?? "other",
    startAt,
    endAt,
    published: true,
    signupUrl,
    ...(draft.cost != null ? { cost: draft.cost } : {}),
  };
  let event: StoreEvent;
  try {
    if (draft.weekly) {
      const made = await createRecurringStoreEvents(storeId, {
        ...body,
        repeatWeekly: true,
        repeatWeekday: utcWeekday(draft.date),
        repeatUntil: draft.until ? `${draft.until}T23:59:59.000Z` : undefined,
        repeatStartTime: draft.startTime,
        repeatEndTime: draft.endTime,
      });
      const first = made[0];
      if (!first) return { outcome: "failed", code: "no_dates" };
      event = first;
    } else {
      event = await dataStore.saveStoreEvent(normalizeStoreEventInput(body, { storeId }));
    }
  } catch {
    console.warn("[shop-agent-calendar] the event could not be saved");
    return { outcome: "failed", code: "save_failed" };
  }
  await dataStore.logAdminAction({ action: "shop_agent_create_calendar_event", eventId: event.id, seriesId: event.seriesId, weekly: Boolean(draft.weekly) }).catch(() => undefined);

  if (!draft.makeFlyers) return { outcome: "ok", flyersRequested: false, flyersMissing: [] };
  if (!flyersReady()) return { outcome: "ok", flyersRequested: true, flyersMissing: ["portrait", "landscape"] };
  const pictures = await saveEventFlyers(storeId, event, ["portrait", "landscape"]);
  const flyersMissing = pictures.errors.map((error) => (error.startsWith("landscape") ? "landscape" : "portrait")) as FlyerOrientation[];
  return { outcome: "ok", flyersRequested: true, flyersMissing };
};

function utcWeekday(date: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return 0;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)).getUTCDay();
}

/**
 * Makes and saves the approved flyers. The events are worked on side by side (there are at most a
 * few) so the card finishes inside one request; an event's own flyers are made one after the other,
 * because both are saved on the same record. An event that has gone, or belongs to another store,
 * counts as failed.
 */
export const makeEventFlyers: FlyerMaker = async ({ storeId, request }) => {
  const perEvent = await Promise.all(
    request.events.map(async (wanted) => {
      const result = { made: 0, failed: [] as Array<{ title: string; orientation: FlyerOrientation }> };
      let event = await dataStore.getStoreEvent(wanted.id).catch(() => null);
      for (const orientation of request.orientations) {
        if (!event || event.storeId !== storeId) {
          result.failed.push({ title: wanted.title, orientation });
          continue;
        }
        const saved = await saveEventFlyers(storeId, event, [orientation]);
        if (!saved.errors.length) {
          event = saved.event;
          result.made += 1;
        } else result.failed.push({ title: wanted.title, orientation });
      }
      return result;
    }),
  );
  const made = perEvent.reduce((sum, result) => sum + result.made, 0);
  const failed = perEvent.flatMap((result) => result.failed);
  await dataStore.logAdminAction({ action: "shop_agent_event_flyers", events: request.events.length, made, failed: failed.length }).catch(() => undefined);
  return { made, failed };
};
