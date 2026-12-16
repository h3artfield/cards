import Image from "next/image";
import { useState } from "react";
import { eventOverlapsDay, formatEventTimeRange, formatMonthYear } from "@/lib/store-calendar/date-utils";
import { isStoreClosure } from "@/lib/store-calendar/signup-utils";
import { questCategoryId } from "@/lib/store-calendar/quest-events";
import type { StoreEventPublic } from "@/lib/store-calendar/types";
import { questArt } from "./quest-art";

export function LodgeCalendar({
  days,
  weekdays,
  month,
  events,
  timeZone,
  onOpen,
  onSelectDay,
  selectedDay,
}: {
  days: Date[];
  weekdays: readonly string[];
  month: Date;
  events: StoreEventPublic[];
  timeZone?: string;
  onOpen: (event: StoreEventPublic) => void;
  onSelectDay?: (day: string) => void;
  selectedDay?: string;
}) {
  const [preview, setPreview] = useState<StoreEventPublic | null>(null);
  const [expanded, setExpanded] = useState<Date | null>(null);
  const time = (event: StoreEventPublic) =>
    isStoreClosure(event)
      ? "Store closed"
      : formatEventTimeRange(event.startAt, event.endAt, event.allDay, timeZone);
  // Leave out trailing weeks that contain no dates from the displayed month.
  const count =
    Math.ceil((month.getDay() + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7) * 7;
  function emblem(event: StoreEventPublic, date: string, full = false) {
    const label = date + " · " + event.title + " · " + time(event);
    return (
      <button
        key={event.id}
        className="qb-event"
        type="button"
        aria-label={label}
        onPointerEnter={() => setPreview(event)}
        onPointerLeave={() => setPreview(null)}
        onFocus={() => setPreview(event)}
        onBlur={() => setPreview(null)}
        onClick={() => onOpen(event)}
      >
        <Image unoptimized width={28} height={28} src={questArt(questCategoryId(event)).icon} alt="" />
        {full && (
          <>
            <strong>{event.title}</strong>
            <small>{time(event)}</small>
          </>
        )}
      </button>
    );
  }
  const dayLabel = (day: Date) =>
    day.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  if (expanded)
    return (
      <div className="qb-cal qb-agenda">
        <h2>{dayLabel(expanded)}</h2>
        <div>
          {events
            .filter((event) => eventOverlapsDay(event, expanded))
            .map((event) => emblem(event, dayLabel(expanded), true))}
        </div>
        <button
          type="button"
          onClick={() => {
            setExpanded(null);
            setPreview(null);
          }}
        >
          ‹ Back to {formatMonthYear(month)}
        </button>
      </div>
    );
  return (
    <div className="qb-cal">
      <h2>{formatMonthYear(month)}</h2>
      <div className="qb-weekdays">
        {weekdays.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="qb-days">
        {days.slice(0, count).map((day) => {
          const key = [
            day.getFullYear(),
            String(day.getMonth() + 1).padStart(2, "0"),
            String(day.getDate()).padStart(2, "0"),
          ].join("-");
          const inMonth = day.getMonth() === month.getMonth();
          const entries = inMonth ? events.filter((event) => eventOverlapsDay(event, day)) : [];
          const date = dayLabel(day);
          return (
            <div
              key={key}
              className={"qb-day" + (inMonth ? "" : " is-out") + (key === selectedDay ? " is-selected" : "")}
            >
              <button
                className="qb-daynum"
                type="button"
                aria-label={"Show notices for " + date}
                aria-pressed={key === selectedDay}
                onClick={() => onSelectDay?.(key)}
              >
                <span>{day.getDate()}</span>
              </button>
              {entries.length > 0 && (
                <div className="qb-marks">
                  {entries.slice(0, entries.length > 3 ? 2 : 3).map((event) => emblem(event, date))}
                  {entries.length > 3 && (
                    <button
                      className="qb-event"
                      type="button"
                      aria-label={"All events for " + date}
                      onClick={() => setExpanded(day)}
                    >
                      +{entries.length - 2}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="qb-preview">
        {preview ? (
          <>
            <strong data-long={preview.title.length > 54 || undefined}>{preview.title}</strong>
            <span>{time(preview)}</span>
          </>
        ) : events.length ? (
          "Dates show notices · Emblems open events"
        ) : (
          "No matching events this month"
        )}
      </div>
    </div>
  );
}
