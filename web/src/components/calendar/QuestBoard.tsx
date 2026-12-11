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
import { QUEST_ART, questArt } from "./quest-art";
import "./quest-board.css";

const HIDDEN_FILTERS = new Set(["standard", "lorcana"]);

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

  function look(item: QuestItem) {
    return questArt(item.categoryIds[0] || "");
  }

  function when(item: QuestItem): string {
    const days =
      item.lastDay !== item.firstDay ? `${dateLabel(item.firstDay)} – ${dateLabel(item.lastDay)}` : dateLabel(item.firstDay);
    return `${days} · ${timeLabel(item, zone)}`;
  }

  function openButton(item: QuestItem) {
    const source = byId.get(item.occurrenceId);
    const registration = canRegister(item);
    return (
      <button
        className={registration ? "qb-control qb-cta" : "qb-control"}
        type="button"
        disabled={!source}
        onClick={() => source && onOpenEvent(source)}
        aria-label={`${registration ? "Accept quest" : "View details"}: ${item.title}`}
      >
        {registration ? "Accept quest" : "Details"} <span aria-hidden="true">›</span>
      </button>
    );
  }

  function notice(item: QuestItem) {
    const art = look(item);
    const onToday = item.firstDay <= today && item.lastDay >= today;
    const note = item.kind === "closure" ? "Store notice" : item.phase === "past" || item.phase === "cancelled" ? STATUS[item.phase] : "";
    return (
      <article key={item.occurrenceId} className="quest" style={{ ["--panel" as string]: `url(${art.paper})` }}>
        <div className="head">
          <img className="icon" src={art.icon} alt="" />
          <h3>{item.title}</h3>
        </div>
        <p className="date">
          {onToday ? <strong className="today-tag">TODAY</strong> : null}
          {onToday ? " " : null}
          {note ? `${note} · ` : null}
          {when(item)}
        </p>
        {openButton(item)}
      </article>
    );
  }

  function featured(item: QuestItem) {
    return (
      <article key={item.occurrenceId} className="feature" style={{ ["--panel" as string]: `url(${QUEST_ART}/parchment.png)` }}>
        <img src={`${QUEST_ART}/cards-dice.png`} alt="" />
        <div>
          <p className="ribbon">Featured quest</p>
          <h2>{item.title}</h2>
          <p className="date">{when(item)}</p>
          {item.descriptionPlain ? <p className="description">{item.descriptionPlain}</p> : null}
        </div>
        {openButton(item)}
        <img className="mug" src={`${QUEST_ART}/mug.png`} alt="" />
      </article>
    );
  }

  function section(name: string, rows: QuestItem[]) {
    if (rows.length === 0) return null;
    return (
      <section>
        <div className="section-title">
          <h2>{name}</h2>
        </div>
        <div className="quest-grid">{rows.map((row) => notice(row))}</div>
      </section>
    );
  }

  const calendarEvents = board
    ? board.monthItems.flatMap((item) => {
        const source = byId.get(item.occurrenceId);
        return source ? [source] : [];
      })
    : [];

  const listed = board
    ? [...board.dayEvents, ...board.upcoming].filter((item) => item.occurrenceId !== board.featured?.occurrenceId)
    : [];

  return (
    <main className="qb" aria-label="The Game Lodge events">
      <header className="lodge-header">
        <img className="window" src={`${QUEST_ART}/window-ivy.png`} alt="" />
        <img className="banners" src={`${QUEST_ART}/guild-banners.png`} alt="" />
        <div className="title-sign">
          <h1>Quest Board</h1>
        </div>
        <img className="shelf" src={`${QUEST_ART}/shelf-lantern.png`} alt="" />
      </header>
      <div className="toolbar">
        <div className="toggle" role="group" aria-label="Event view">
          <button type="button" className={view === "quest" ? "qb-control is-on" : "qb-control"} aria-pressed={view === "quest"} onClick={() => setView("quest")}>
            Quest Board
          </button>
          <button type="button" className={view === "calendar" ? "qb-control is-on" : "qb-control"} aria-pressed={view === "calendar"} onClick={() => setView("calendar")}>
            Calendar
          </button>
        </div>
        <div className="month" role="group" aria-label="Month">
          <button type="button" className="qb-control qb-step" aria-label="Previous month" onClick={() => navigate(-1)}>
            ‹
          </button>
          <strong aria-live="polite">{monthLabel(visibleMonth)}</strong>
          <button type="button" className="qb-control qb-step" aria-label="Next month" onClick={() => navigate(1)}>
            ›
          </button>
          <button type="button" className="qb-control" onClick={() => setBrowse(null)}>
            Today
          </button>
        </div>
      </div>
      <div className="filters" role="group" aria-label="Filter events">
        <button type="button" className={category === "all" ? "qb-control is-on" : "qb-control"} aria-pressed={category === "all"} onClick={() => setCategory("all")}>
          All quests
        </button>
        {categories.filter((row) => !HIDDEN_FILTERS.has(row.id)).map((row) => {
          const art = questArt(row.id);
          return (
            <button key={row.id} type="button" className={category === row.id ? "qb-control is-on" : "qb-control"} aria-pressed={category === row.id} onClick={() => setCategory(row.id)}>
              <img src={art.icon} alt="" />
              {row.label}
            </button>
          );
        })}
      </div>
      {!ready || !board ? (
        <div className="qb-message qb-paper" role="status">
          {status === "error" && month === visibleMonth ? (
            <>
              Events could not load.{" "}
              <button type="button" className="qb-control" onClick={() => onMonthChange(visibleMonth)}>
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
          {board.featured ? featured(board.featured) : null}
          {section("Upcoming quests", listed)}
          {section("Store notices", board.notices)}
          {section("Earlier events", board.history)}
          {!board.featured && listed.length + board.notices.length + board.history.length === 0 ? (
            <p className="empty">No quests on this schedule. Try another date or category.</p>
          ) : null}
          <div className="next-month">
            <button type="button" className="qb-control" onClick={() => navigate(1)}>
              Explore next month ›
            </button>
          </div>
        </>
      )}
      <footer className="lodge-footer">
        <img src={`${QUEST_ART}/wizard-barrel.png`} alt="" />
        <span>See you at the Lodge.</span>
      </footer>
    </main>
  );
}
