import type { EventContextSource, EventCreator, FlyerMaker, FlyerOrientation } from "@/lib/shop-assistant/calendar-event";
import type { StoredCalendarEvent } from "@/lib/shop-assistant/load";
import { createStoreAndCaleeEvent } from "@/lib/store-calendar/calee-sync";
import { resolveStoreEventCategories } from "@/lib/store-calendar/categories";
import { buildStoredEventFlyer, generateEventFlyerImage } from "@/lib/store-calendar/event-flyer";
import { seriesSiblings, withEventFlyer } from "@/lib/store-calendar/flyer-orientation";
import { DEFAULT_CALENDAR_SETTINGS, type StoreEvent } from "@/lib/store-calendar/types";
import { dataStore } from "@/lib/storage/data-store";
import { persistEventFlyerImage } from "@/lib/storage/event-flyer-image";

/**
 * The calendar work the assistant's cards lead to. None of it is reachable by the conversation
 * model: these run from the proposal route, after the owner's PIN, or (the two readers) to check a
 * draft. `storeId` is always the signed-in session's store. Nothing here deletes an event or calls
 * Calee's delete.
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

/** The Shopify calendar can only be written to when the store has Shopify connected. */
export async function calendarConnected(storeId: string): Promise<boolean> {
  const settings = await dataStore.getSettings(storeId);
  return Boolean(settings.shopifyIntegration?.shopDomain?.trim());
}

export const flyersReady = (): boolean => Boolean(process.env.OPENAI_API_KEY?.trim());

/** Makes one flyer and saves it on the event. Returns the event as saved, or null when the picture could not be made. */
async function makeAndSaveFlyer(storeId: string, event: StoreEvent, orientation: FlyerOrientation): Promise<StoreEvent | null> {
  try {
    const settings = await dataStore.getSettings(storeId);
    const allEvents = await dataStore.listStoreEvents(storeId);
    const result = await generateEventFlyerImage({
      events: allEvents.map((row) => (row.id === event.id ? event : row)),
      eventId: event.id,
      storeName: settings.storeName,
      categories: resolveStoreEventCategories(settings.calendarSettings?.customCategories),
      timeZone: settings.calendarSettings?.timezone ?? DEFAULT_CALENDAR_SETTINGS.timezone,
      orientation,
    });
    const flyer = buildStoredEventFlyer(result);
    flyer.imageUrl = await persistEventFlyerImage(storeId, event.id, flyer.imageUrl, orientation);
    // Read again before saving: another flyer for the same event may have been saved meanwhile.
    const latest = (await dataStore.getStoreEvent(event.id)) ?? event;
    if (latest.storeId !== storeId) return null;
    const saved = await dataStore.saveStoreEvent(withEventFlyer({ ...latest, updatedAt: new Date().toISOString() }, orientation, flyer));
    // Events list / TV display key off the series group — copy onto siblings so View is not empty.
    const now = new Date().toISOString();
    await Promise.all(
      seriesSiblings(saved, allEvents).map(async (sibling) => {
        const current = (await dataStore.getStoreEvent(sibling.id).catch(() => null)) ?? sibling;
        if (current.storeId !== storeId) return;
        await dataStore.saveStoreEvent(withEventFlyer({ ...current, updatedAt: now }, orientation, flyer));
      }),
    );
    return saved;
  } catch {
    // The reason stays in the server; the owner is told which flyer is missing.
    console.warn(`[shop-agent-calendar] ${orientation} flyer could not be made for one event`);
    return null;
  }
}

/**
 * Puts an approved event on the Shopify calendar and the Events tab with the store's Discord link,
 * then makes both flyers. The event counts as created once Calee has it; a flyer that fails is
 * reported, never retried here.
 */
export const createCalendarEvent: EventCreator = async ({ storeId, draft, startAt, endAt }) => {
  if (!(await calendarConnected(storeId))) return { outcome: "failed", code: "not_connected" };
  let event: StoreEvent;
  try {
    event = await createStoreAndCaleeEvent({ storeId, title: draft.title, startAt, endAt, category: draft.category, description: draft.description });
  } catch {
    // Calee's save does not say whether it took: the new event is found by reading the list back.
    // A failure here can mean it was refused or that it was saved and not found again.
    console.warn("[shop-agent-calendar] the calendar did not confirm a new event");
    return { outcome: "unknown", code: "calendar_no_confirm" };
  }
  await dataStore.logAdminAction({ action: "shop_agent_create_calendar_event", eventId: event.id, caleeEventId: event.caleeEventId }).catch(() => undefined);

  const flyersMissing: FlyerOrientation[] = [];
  if (!flyersReady()) return { outcome: "ok", flyersMissing: ["portrait", "landscape"] };
  for (const orientation of ["portrait", "landscape"] as const) {
    const saved = await makeAndSaveFlyer(storeId, event, orientation);
    if (saved) event = saved;
    else flyersMissing.push(orientation);
  }
  return { outcome: "ok", flyersMissing };
};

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
        const saved = await makeAndSaveFlyer(storeId, event, orientation);
        if (saved) {
          event = saved;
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
