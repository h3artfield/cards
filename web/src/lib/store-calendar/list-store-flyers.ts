import { groupStoreEvents, type GroupStoreEventsOptions } from "./event-list-groups";
import { getFlyerFromEvents, type FlyerOrientation } from "./flyer-orientation";
import type { DisplayGalleryFlyer, DisplayGalleryMediaType, StoreEvent } from "./types";

export type FlyerDisplaySource = "event" | "gallery";

export type StoreFlyerDisplayItem = {
  id: string;
  source: FlyerDisplaySource;
  eventId?: string;
  title: string;
  imageUrl: string;
  mediaType?: DisplayGalleryMediaType;
  scheduleLabel: string;
  updatedAt: string;
  orientation: FlyerOrientation;
};

/** Event flyers + manual gallery items for in-store digital signage. */
export function listStoreFlyersForDisplay(
  events: StoreEvent[],
  options?: GroupStoreEventsOptions & {
    orientation?: FlyerOrientation;
    gallery?: DisplayGalleryFlyer[];
  },
): StoreFlyerDisplayItem[] {
  const orientation = options?.orientation ?? "portrait";
  const groups = groupStoreEvents(events, options);

  const byId = new Map(events.map((event) => [event.id, event]));
  const fromEvents = groups
    .map((g) => {
      const members = g.eventIds.map((id) => byId.get(id)).filter((event): event is StoreEvent => Boolean(event));
      const found = getFlyerFromEvents(members.length ? members : [g.representativeEvent], orientation);
      if (!found) return null;
      return {
        id: found.event.id,
        source: "event" as const,
        eventId: found.event.id,
        title: g.title,
        imageUrl: found.flyer.imageUrl,
        mediaType: "image" as const,
        scheduleLabel: g.scheduleLabel,
        updatedAt: found.flyer.updatedAt,
        orientation,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const fromGallery = (options?.gallery ?? [])
    .filter((flyer) => flyer.orientation === orientation)
    .map((flyer) => ({
      id: flyer.id,
      source: "gallery" as const,
      title: flyer.title,
      imageUrl: flyer.imageUrl,
      mediaType: (flyer.mediaType ?? "image") as DisplayGalleryMediaType,
      scheduleLabel: flyer.caption?.trim() || "Custom media",
      updatedAt: flyer.updatedAt,
      orientation,
    }));

  return [...fromEvents, ...fromGallery].sort(
    (a, b) =>
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}
