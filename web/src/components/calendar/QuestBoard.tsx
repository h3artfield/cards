"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { StoreEventCategoryMeta } from "@/lib/store-calendar/categories";
import type { StoreEventPublic } from "@/lib/store-calendar/types";
import { storeEventToQuest } from "@/lib/store-calendar/quest-events";
import {
  STORE_ZONE,
  lodgePostings,
  dayKey,
  normalizeOccurrences,
  selectBoard,
  shiftMonth,
  timeLabel,
} from "@/lib/store-calendar/quest-schedule";
import { questArt } from "./quest-art";
import { LodgeRoom } from "./LodgeRoom";
import "./quest-board.css";

const HIDDEN_FILTERS = new Set(["standard", "lorcana"]);

function dateLabel(key: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${key}T12:00:00Z`));
}

function monthLabel(key: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${key}-01T12:00:00Z`),
  );
}

export function QuestBoard({
  dialogOpen = false,
  events,
  status,
  month,
  timeZone,
  categories,
  onMonthChange,
  onOpenEvent,
  renderCalendar,
}: {
  events: StoreEventPublic[];
  dialogOpen?: boolean;
  status: "loading" | "ready" | "error";
  month: string;
  timeZone?: string;
  categories: StoreEventCategoryMeta[];
  onMonthChange: (month: string) => void;
  onOpenEvent: (event: StoreEventPublic) => void;
  renderCalendar: (input: {
    selectedDay: string;
    events: StoreEventPublic[];
    onSelectDay: (day: string) => void;
  }) => ReactNode;
}) {
  const zone = timeZone || STORE_ZONE;
  const [now, setNow] = useState(() => Date.now());
  const [browse, setBrowse] = useState<{ day: string; explicit: boolean } | null>(null);
  const [view, setView] = useState<"quest" | "calendar">("quest");
  const [page, setPage] = useState({ key: "", index: 0 });
  const [category, setCategory] = useState("all");

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 60_000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const today = dayKey(now, zone);
  const anchor = browse?.day ?? today;
  const visibleMonth = anchor.slice(0, 7);

  useEffect(() => {
    if (visibleMonth !== month) onMonthChange(visibleMonth);
  }, [visibleMonth, month, onMonthChange]);

  const ready = status === "ready" && month === visibleMonth;
  const normalized = useMemo(
    () => normalizeOccurrences(ready ? events.map((event) => storeEventToQuest(event, zone)) : [], zone),
    [ready, events, zone],
  );
  const board = useMemo(() => {
    if (!ready) return null;
    return selectBoard({
      items: normalized.items,
      month: visibleMonth,
      anchorDay: anchor,
      explicitDay: Boolean(browse?.explicit),
      categoryId: category,
      now,
      zone,
    });
  }, [ready, normalized.items, visibleMonth, anchor, browse, category, now, zone]);

  const byId = useMemo(() => new Map(events.map((event) => [event.id, event])), [events]);

  function navigate(delta: number) {
    const next = shiftMonth(visibleMonth, delta);
    setBrowse(next === today.slice(0, 7) ? null : { day: `${next}-01`, explicit: false });
  }

  function selectDay(day: string) {
    setBrowse(day === today ? null : { day, explicit: true });
    setView("quest");
  }

  const calendarEvents = board
    ? board.monthItems.flatMap((item) => {
        const source = byId.get(item.occurrenceId);
        return source ? [source] : [];
      })
    : [];

  const { nightly, notices, isEvening } = lodgePostings(board?.monthItems ?? [], anchor, zone);
  const pageKey = [anchor, category, nightly?.occurrenceId].join("/");
  const pages = Math.ceil(notices.length / 3);
  const index = page.key === pageKey && page.index < pages ? page.index : 0;
  const postings = notices.slice(index * 3, index * 3 + 3);
  const failed = status === "error" && month === visibleMonth;
  const headline = !ready
    ? failed
      ? "Retry loading events"
      : "Loading events…"
    : (nightly?.title ?? (category === "all" ? "No events scheduled" : "No matching events"));
  const label = anchor === today && isEvening ? "Tonight" : anchor === today ? "Today" : "At the Lodge";
  const detail =
    nightly?.kind === "closure"
      ? "Store closed"
      : nightly
        ? [
            timeLabel(nightly, zone).replace("end time not confirmed", "end TBC"),
            nightly.phase === "past"
              ? "Ended"
              : nightly.phase === "live"
                ? "Live now"
                : nightly.registrationState === "full"
                  ? "Full"
                  : "Details ›",
          ].join(" · ")
        : "";
  function open(id: string) {
    const event = byId.get(id);
    if (event)
      onOpenEvent({
        ...event,
        description:
          board?.monthItems.find((item) => item.occurrenceId === id)?.descriptionPlain ?? event.description,
      });
  }

  return (
    <main className="qb" aria-label="The Game Lodge events">
      <LodgeRoom
        paused={dialogOpen}
        calendar={
          view === "calendar" ? (
            ready && board ? (
              <section key={category} className="qb-calendar" aria-label={monthLabel(visibleMonth)}>
                {renderCalendar({ selectedDay: anchor, events: calendarEvents, onSelectDay: selectDay })}
              </section>
            ) : (
              <p role="status" className="qb-calendar qb-message">
                {failed ? (
                  <button type="button" className="qb-control" onClick={() => onMonthChange(visibleMonth)}>
                    Retry loading events
                  </button>
                ) : (
                  "Loading events…"
                )}
              </p>
            )
          ) : null
        }
        nightly={{
          label: label + " · " + dateLabel(anchor),
          title: headline,
          detail,
          onClick: failed
            ? () => onMonthChange(visibleMonth)
            : nightly
              ? () => open(nightly.occurrenceId)
              : undefined,
        }}
        events={postings.map((item) => ({
          title: item.title,
          time: timeLabel(item, zone).split(/ – | · /)[0],
          date: dateLabel(item.firstDay),
          action:
            item.kind === "closure"
              ? "Details ›"
              : item.status !== "scheduled"
                ? item.status
                : item.phase === "past"
                  ? "Ended"
                  : item.phase === "live"
                    ? "Live now"
                    : item.registrationState === "full"
                      ? "Full"
                      : "Details ›",
        }))}
        onSelect={(slot) => open(postings[slot].occurrenceId)}
      />
      <div className="toolbar">
        <div className="toggle" role="group" aria-label="Event view">
          <button
            type="button"
            className={view === "quest" ? "qb-control is-on" : "qb-control"}
            aria-pressed={view === "quest"}
            onClick={() => setView("quest")}
          >
            Lodge Board
          </button>
          <button
            type="button"
            className={view === "calendar" ? "qb-control is-on" : "qb-control"}
            aria-pressed={view === "calendar"}
            onClick={() => setView("calendar")}
          >
            Calendar
          </button>
        </div>
        {view === "quest" && pages > 1 && (
          <div className="toggle" role="group" aria-label="Board notices">
            <button
              type="button"
              className="qb-control qb-step"
              aria-label="Previous notices"
              onClick={() => setPage({ key: pageKey, index: (index + pages - 1) % pages })}
            >
              ‹
            </button>
            <span className="page-count" aria-live="polite">
              Notices {index + 1} / {pages}
            </span>
            <button
              type="button"
              className="qb-control qb-step"
              aria-label="Next notices"
              onClick={() => setPage({ key: pageKey, index: (index + 1) % pages })}
            >
              ›
            </button>
          </div>
        )}
        <div className="month" role="group" aria-label="Month">
          <button
            type="button"
            className="qb-control qb-step"
            aria-label="Previous month"
            onClick={() => navigate(-1)}
          >
            ‹
          </button>
          <strong aria-live="polite">{monthLabel(visibleMonth)}</strong>
          <button
            type="button"
            className="qb-control qb-step"
            aria-label="Next month"
            onClick={() => navigate(1)}
          >
            ›
          </button>
          <button
            type="button"
            className="qb-control"
            onClick={() => {
              setBrowse(null);
              setPage({ key: "", index: 0 });
            }}
          >
            Today
          </button>
          {view === "calendar" && board && board.monthItems.length > 0 && (
            <select
              className="qb-picker"
              aria-label="Find an event"
              value=""
              onChange={(event) => {
                if (event.target.value) open(event.target.value);
              }}
            >
              <option value="" disabled>
                Find an event
              </option>
              {board.monthItems.map((item) => (
                <option key={item.occurrenceId} value={item.occurrenceId}>
                  {dateLabel(item.firstDay)} · {item.title} · {timeLabel(item, zone)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="filters" role="group" aria-label="Filter events">
        <button
          type="button"
          className={category === "all" ? "qb-control is-on" : "qb-control"}
          aria-pressed={category === "all"}
          onClick={() => setCategory("all")}
        >
          All events
        </button>
        {categories
          .filter((row) => !HIDDEN_FILTERS.has(row.id))
          .map((row) => {
            const art = questArt(row.id);
            return (
              <button
                key={row.id}
                type="button"
                className={category === row.id ? "qb-control is-on" : "qb-control"}
                aria-pressed={category === row.id}
                onClick={() => setCategory(row.id)}
              >
                <img src={art.icon} alt="" />
                {row.label}
              </button>
            );
          })}
      </div>
    </main>
  );
}
