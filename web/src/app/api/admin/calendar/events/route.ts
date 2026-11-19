import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { resolveStoreEventCategories } from "@/lib/store-calendar/categories";
import { createStoreAndCaleeEvent } from "@/lib/store-calendar/calee-sync";
import {
  buildStoredEventFlyer,
  generateEventFlyerImage,
} from "@/lib/store-calendar/event-flyer";
import { withEventFlyer, type FlyerOrientation } from "@/lib/store-calendar/flyer-orientation";
import { DEFAULT_CALENDAR_SETTINGS } from "@/lib/store-calendar/types";
import { persistEventFlyerImage } from "@/lib/storage/event-flyer-image";
import { dataStore } from "@/lib/storage/data-store";

/**
 * Create an event on the Shopify Calee calendar and in the app, then optionally
 * generate portrait and/or landscape flyers with the same generators as the
 * Events tab.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = requireAdminSession(request);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, request);
    if (scope instanceof Response) return scope;

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const title = String(body.title ?? "").trim();
    const startAt = String(body.startAt ?? body.start_at ?? "").trim();
    const endAt = String(body.endAt ?? body.end_at ?? startAt).trim();
    if (!title || !startAt) return jsonError("title and startAt are required", 400);

    let event = await createStoreAndCaleeEvent({
      storeId: scope.storeId,
      title,
      startAt,
      endAt,
      category: body.category != null ? String(body.category) : undefined,
      description: body.description != null ? String(body.description) : undefined,
      color: body.color != null ? String(body.color) : undefined,
      discordUrl: body.discordUrl != null ? String(body.discordUrl) : body.discord_url != null ? String(body.discord_url) : undefined,
      location: body.location != null ? String(body.location) : undefined,
    });

    const makeFlyers = body.flyers !== false && body.generateFlyers !== false;
    const orientations: FlyerOrientation[] = [];
    if (makeFlyers) {
      const requested = body.orientations ?? body.flyerOrientations;
      if (Array.isArray(requested) && requested.length) {
        for (const raw of requested) {
          const value = String(raw).toLowerCase();
          if (value === "landscape" || value === "portrait") orientations.push(value);
        }
      } else {
        orientations.push("portrait", "landscape");
      }
    }

    const flyerErrors: string[] = [];
    if (orientations.length) {
      const settings = await dataStore.getSettings(scope.storeId);
      const allEvents = await dataStore.listStoreEvents(scope.storeId);
      const categories = resolveStoreEventCategories(settings.calendarSettings?.customCategories);
      const timeZone = settings.calendarSettings?.timezone ?? DEFAULT_CALENDAR_SETTINGS.timezone;

      for (const orientation of [...new Set(orientations)]) {
        try {
          const result = await generateEventFlyerImage({
            events: allEvents.map((row) => (row.id === event.id ? event : row)),
            eventId: event.id,
            storeName: settings.storeName,
            categories,
            timeZone,
            orientation,
          });
          const flyer = buildStoredEventFlyer(result);
          flyer.imageUrl = await persistEventFlyerImage(scope.storeId, event.id, flyer.imageUrl, orientation);
          event = withEventFlyer({ ...event, updatedAt: new Date().toISOString() }, orientation, flyer);
          await dataStore.saveStoreEvent(event);
        } catch (err) {
          flyerErrors.push(`${orientation}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    await dataStore.logAdminAction({
      action: "create_calee_calendar_event",
      eventId: event.id,
      caleeEventId: event.caleeEventId,
      flyerErrors: flyerErrors.length ? flyerErrors : undefined,
    });

    return jsonOk({ event, flyerErrors }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
