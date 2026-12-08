import { dataStore } from "@/lib/storage/data-store";
import { persistEventFlyerImage } from "@/lib/storage/event-flyer-image";
import { resolveStoreEventCategories } from "./categories";
import { buildStoredEventFlyer, generateEventFlyerImage } from "./event-flyer";
import { seriesSiblings, withEventFlyer, type FlyerOrientation } from "./flyer-orientation";
import { DEFAULT_CALENDAR_SETTINGS, type StoreEvent } from "./types";

/** Makes the asked flyer shapes and saves them on the event and the rest of its series. */
export async function saveEventFlyers(
  storeId: string,
  event: StoreEvent,
  orientations: FlyerOrientation[],
): Promise<{ event: StoreEvent; errors: string[] }> {
  const errors: string[] = [];
  let current = event;
  for (const orientation of orientations) {
    try {
      const settings = await dataStore.getSettings(storeId);
      const allEvents = await dataStore.listStoreEvents(storeId);
      const result = await generateEventFlyerImage({
        events: allEvents.map((row) => (row.id === current.id ? current : row)),
        eventId: current.id,
        storeName: settings.storeName,
        categories: resolveStoreEventCategories(settings.calendarSettings?.customCategories),
        timeZone: settings.calendarSettings?.timezone ?? DEFAULT_CALENDAR_SETTINGS.timezone,
        orientation,
      });
      const flyer = buildStoredEventFlyer(result);
      flyer.imageUrl = await persistEventFlyerImage(storeId, current.id, flyer.imageUrl, orientation);
      const latest = (await dataStore.getStoreEvent(current.id)) ?? current;
      if (latest.storeId !== storeId) throw new Error("Event not found");
      current = await dataStore.saveStoreEvent(withEventFlyer({ ...latest, updatedAt: new Date().toISOString() }, orientation, flyer));
      const now = new Date().toISOString();
      await Promise.all(
        seriesSiblings(current, allEvents).map(async (sibling) => {
          const row = (await dataStore.getStoreEvent(sibling.id).catch(() => null)) ?? sibling;
          if (row.storeId !== storeId) return;
          await dataStore.saveStoreEvent(withEventFlyer({ ...row, updatedAt: now }, orientation, flyer));
        }),
      );
    } catch (err) {
      errors.push(`${orientation}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { event: current, errors };
}
