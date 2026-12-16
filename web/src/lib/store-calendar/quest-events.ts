import type { StoreEventPublic } from "@/lib/store-calendar/types";
import { dayKey, shiftDay, type QuestRaw } from "@/lib/store-calendar/quest-schedule";
import { isStoreClosure } from "./signup-utils";

export function registrationStateFor(event: Pick<StoreEventPublic, "spotsRemaining">): string {
  if (event.spotsRemaining === 0) return "full";
  return "open";
}

function clockInZone(value: string, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour}:${minute}`;
}

/** Flesh and Blood nights are stored under Other. The board files them with Flesh and Blood. */
export function questCategoryId(event: { category?: string; title?: string }): string {
  const title = event.title?.toLowerCase() ?? "";
  if (event.category === "flesh-and-blood" || title.includes("flesh")) return "flesh-and-blood";
  return event.category ?? "";
}

function plainDescription(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const text = value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
  return text || undefined;
}

/** One store event becomes one quest occurrence. Recurrence is already expanded by the event list. */
export function storeEventToQuest(event: StoreEventPublic, zone: string): QuestRaw {
  const categoryId = questCategoryId(event);
  const raw: QuestRaw = {
    occurrenceId: event.id,
    sourceEventId: event.seriesId || event.id,
    title: event.title,
    descriptionPlain: plainDescription(event.description),
    categoryIds: categoryId ? [categoryId] : [],
    kind: isStoreClosure(event) ? "closure" : "event",
    status: "scheduled",
    startAt: event.startAt,
    endAt: event.endAt,
    allDay: Boolean(event.allDay),
    registrationState: isStoreClosure(event) ? "closed" : registrationStateFor(event),
  };
  if (event.allDay && event.startAt) {
    raw.startDay = dayKey(event.startAt, zone);
    const endKey = event.endAt ? dayKey(event.endAt, zone) : shiftDay(raw.startDay, 1);
    raw.endDayExclusive = event.endAt && clockInZone(event.endAt, zone) === "00:00" ? endKey : shiftDay(endKey, 1);
    if (raw.endDayExclusive <= raw.startDay) raw.endDayExclusive = shiftDay(raw.startDay, 1);
  }
  return raw;
}
