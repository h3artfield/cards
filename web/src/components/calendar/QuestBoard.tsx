"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { StoreEventCategoryMeta } from "@/lib/store-calendar/categories";
import type { StoreEventPublic } from "@/lib/store-calendar/types";
import { storeEventToQuest } from "@/lib/store-calendar/quest-events";
import {
  STORE_ZONE,
  canRegister,
  dayKey,
  normalizeOccurrences,
  selectBoard,
  shiftMonth,
  timeLabel,
  type QuestItem,
} from "@/lib/store-calendar/quest-schedule";
import { QuestSprite } from "@/components/calendar/QuestSprites";
import "./quest-board.css";

const STATUS: Record<string, string> = {
  past: "Ended",
  live: "Happening now",
  upcoming: "Upcoming",
  today: "Today",
  cancelled: "Cancelled",
  postponed: "Postponed",
  "started-unconfirmed": "Check event details",
};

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
    setBrowse({ day, explicit: true });
  }

  function card(item: QuestItem, featured = false) {
    const source = byId.get(item.occurrenceId);
    const registration = canRegister(item);
    const label = featured ? "Featured quest" : item.kind === "closure" ? "Store notice" : STATUS[item.phase ?? ""] ?? "Quest";
    return (
      <article key={item.occurrenceId} className={featured ? "qb-card qb-feature" : "qb-card"}>
        <QuestSprite categoryId={item.categoryIds[0]} className="qb-art" />
        <div className="qb-card-content">
          <div className="qb-eyebrow">{label}</div>
          <h3>{item.title}</h3>
          <p className="qb-meta">
            {dateLabel(item.firstDay)}
            {item.lastDay !== item.firstDay ? ` – ${dateLabel(item.lastDay)}` : ""} · {timeLabel(item, zone)}
          </p>
          {featured && item.descriptionPlain ? <p className="qb-description">{item.descriptionPlain}</p> : null}
          <button
            className={registration ? "qb-primary" : "qb-secondary"}
            type="button"
            disabled={!source}
            onClick={() => source && onOpenEvent(source)}
            aria-label={`${registration ? "Accept quest" : "View details"}: ${item.title}`}
          >
            {registration ? "Accept quest" : "Details"} <span aria-hidden="true">›</span>
          </button>
        </div>
      </article>
    );
  }

  function section(name: string, rows: QuestItem[]) {
    if (rows.length === 0) return null;
    return (
      <section className="qb-section">
        <h2>{name}</h2>
        <div className="qb-grid">{rows.map((row) => card(row))}</div>
      </section>
    );
  }

  const calendarEvents = board
    ? board.monthItems.flatMap((item) => {
        const source = byId.get(item.occurrenceId);
        return source ? [source] : [];
      })
    : [];

  return (
    <main className="qb" aria-label="The Game Lodge events">
      <header className="qb-header">
        <div className="qb-eyebrow">The Game Lodge</div>
        <h1>The Quest Board</h1>
        <p>Find your next adventure.</p>
      </header>
      <div className="qb-toolbar">
        <div role="group" aria-label="Event view" className="qb-switch">
          <button type="button" aria-pressed={view === "quest"} onClick={() => setView("quest")}>
            Quest Board
          </button>
          <button type="button" aria-pressed={view === "calendar"} onClick={() => setView("calendar")}>
            Calendar
          </button>
        </div>
        <div className="qb-nav">
          <button type="button" aria-label="Previous month" onClick={() => navigate(-1)}>
            ‹
          </button>
          <h2 aria-live="polite">{monthLabel(visibleMonth)}</h2>
          <button type="button" aria-label="Next month" onClick={() => navigate(1)}>
            ›
          </button>
          <button type="button" onClick={() => setBrowse(null)}>
            Today
          </button>
        </div>
      </div>
      <div className="qb-filters" role="group" aria-label="Filter events">
        <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")}>
          All quests
        </button>
        {categories.map((row) => (
          <button key={row.id} type="button" aria-pressed={category === row.id} onClick={() => setCategory(row.id)}>
            {row.label}
          </button>
        ))}
      </div>
      {!ready || !board ? (
        <div className="qb-message" role="status">
          {status === "error" && month === visibleMonth ? (
            <>
              Events could not load.{" "}
              <button type="button" onClick={() => onMonthChange(visibleMonth)}>
                Retry
              </button>
            </>
          ) : (
            "Loading quests…"
          )}
        </div>
      ) : view === "calendar" ? (
        <div className="qb-calendar">
          {renderCalendar({ selectedDay: anchor, events: calendarEvents, onSelectDay: selectDay })}
        </div>
      ) : (
        <>
          <div className="qb-daybar">
            <label htmlFor="qb-date">Browse from</label>
            <input
              id="qb-date"
              type="date"
              value={anchor}
              onChange={(event) => {
                if (event.target.value) selectDay(event.target.value);
              }}
            />
            {browse ? (
              <button type="button" onClick={() => setBrowse(null)}>
                Back to today
              </button>
            ) : null}
          </div>
          {board.featured ? card(board.featured, true) : null}
          {section(anchor === today ? "Today at the Lodge" : dateLabel(anchor), board.dayEvents)}
          {section("Upcoming quests", board.upcoming)}
          {section("Store notices & changes", board.notices)}
          {section("Earlier events", board.history)}
          {!board.featured &&
          board.dayEvents.length + board.upcoming.length + board.notices.length + board.history.length === 0 ? (
            <p className="qb-message">No quests on this schedule. Try another date or category.</p>
          ) : null}
          <div className="qb-bottom">
            <button type="button" onClick={() => navigate(1)}>
              Explore next month ›
            </button>
          </div>
        </>
      )}
    </main>
  );
}
