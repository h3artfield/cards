"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { EventTournament } from "./professor/TopDeckEntry";
import { topdeckEvent } from "@/lib/professor-deck-editor/topdeck-export";
import type { CalendarSettings, StoreEventPublic } from "@/lib/store-calendar/types";
import { useCustomer } from "@/context/CustomerContext";
import {
  addMonths,
  calendarGridDays,
  calendarToday,
  eventOverlapsDay,
  formatEventTimeRange,
  formatMonthYear,
  monthKey,
  startOfMonth,
} from "@/lib/store-calendar/date-utils";
import {
  STORE_EVENT_CATEGORIES,
  categoryMeta,
  eventBlockColor,
  resolveStoreEventCategories,
  type StoreEventCategoryMeta,
} from "@/lib/store-calendar/categories";
import { DEFAULT_CALENDAR_SETTINGS } from "@/lib/store-calendar/types";
import { EventDeckPickerV1 } from "@/components/calendar/EventDeckPickerV1";
import { isStoreClosure } from "@/lib/store-calendar/signup-utils";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { eventRequiredBracketV1 } from "@/lib/store-calendar/event-required-bracket-v1";
import { eventWantsDeckRegistrationV1 } from "@/lib/store-calendar/event-wants-deck-registration-v1";
import { formatEventCostV1 } from "@/lib/store-calendar/format-event-cost-v1";
import type { StoreEventSignupDeck } from "@/lib/store-calendar/types";
import {
  authButton,
  authButtonSecondary,
  authError,
  authInput,
  authLabel,
  authLink,
  authSubtext,
} from "@/lib/customer-auth-ui";

type Props = {
  slug: string;
  embed?: boolean;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function calendarTime(event: StoreEventPublic, timeZone?: string) {
  if (event.topDeck?.startOnly) return new Date(event.startAt).toLocaleTimeString("en-US", {
    hour:"numeric", minute:"2-digit", timeZone:timeZone || "America/Chicago"
  });
  return formatEventTimeRange(event.startAt,event.endAt,event.allDay,timeZone);
}

export function StoreCalendarView({ slug, embed = false }: Props) {
  const { customer } = useCustomer();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [events, setEvents] = useState<StoreEventPublic[]>([]);
  const [calendarSettings, setCalendarSettings] = useState<CalendarSettings>(
    DEFAULT_CALENDAR_SETTINGS,
  );
  const [storeName, setStoreName] = useState("");
  const [sourceStatus, setSourceStatus] = useState<string>();
  const [published, setPublished] = useState(true);
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [categories, setCategories] = useState<StoreEventCategoryMeta[]>(
    STORE_EVENT_CATEGORIES,
  );
  const [selected, setSelected] = useState<StoreEventPublic | null>(null);
  const [loadedMonth, setLoadedMonth] = useState<string | null>(null);
  const loading = loadedMonth !== monthKey(month);
  const request = useRef(0);
  const returnEvent=useRef<string|null>(null);
  useEffect(()=>{
    const query=new URLSearchParams(window.location.search);
    returnEvent.current=query.get("event");
    const date=query.get("month")?.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
    if(returnEvent.current && date)setMonth(new Date(Number(date[1]),Number(date[2])-1,1));
  },[]);

  const loadEvents = useCallback(() => {
    const ticket = ++request.current;
    const key = monthKey(month);

    return fetch(`/api/store/${encodeURIComponent(slug)}/events?month=${key}${embed ? "&embed=1" : ""}`)
      .then(async (res) => {
        const data = await res.json();
        if (ticket !== request.current) return;
        if (!res.ok) throw new Error(data.error ?? "Could not load calendar");
        setEvents(data.events ?? []);
        setSourceStatus(data.topDeckStatus);
        if(returnEvent.current){
          const match=data.events?.find((row:StoreEventPublic)=>row.id===returnEvent.current || (row.topDeck && "topdeck-"+row.topDeck.url.split("/").pop()===returnEvent.current));
          if(match){setSelected(match);returnEvent.current=null}
        }
        setError(null);
        setCalendarSettings(data.calendarSettings ?? DEFAULT_CALENDAR_SETTINGS);
        setCategories(
          data.categories ??
            resolveStoreEventCategories(
              data.calendarSettings?.customCategories ?? DEFAULT_CALENDAR_SETTINGS.customCategories,
            ),
        );
        setPublished(data.published !== false);
        setStoreName(data.storeName ?? "");
      })
      .catch((e: unknown) => {
        if (ticket !== request.current) return;
        setEvents([]);
        setError(e instanceof Error ? e.message : "Could not load calendar");
      })
      .finally(() => {
        if (ticket === request.current) setLoadedMonth(key);
      });
  }, [slug, month, embed]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const filteredEvents = useMemo(() => {
    if (categoryFilter === "all") return events;
    return events.filter((e) => e.category === categoryFilter);
  }, [events, categoryFilter]);

  function goToMonth(next: Date) {
    setPicked(null);
    setMonth(next);
  }

  const gridDays = useMemo(() => calendarGridDays(month), [month]);
  const headline =
    calendarSettings.headline?.trim() ||
    DEFAULT_CALENDAR_SETTINGS.headline!;

  const pageClass = embed
    ? `storefront-theme min-h-screen bg-[var(--ink-850)] p-3 text-[var(--text)] sm:p-4`
    : `storefront-theme min-h-screen bg-[var(--ink-850)] text-[var(--text)]`;

  if (!published && !loading) {
    return (
      <div className={pageClass}>
        <div className={embed ? "" : "mx-auto max-w-6xl px-4 pt-3 pb-8"}>
          {!embed ? (
            <CustomerStoreNavV1
              slug={slug}
              active="events"
              loggedIn={Boolean(customer)}
            />
          ) : null}
          <p className={`mt-10 text-center ${authSubtext}`}>
            This store&apos;s event calendar is not published yet.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={pageClass}>
      <div className={embed ? "" : "mx-auto max-w-7xl px-4 pt-3 pb-8"}>
        {!embed ? (
          <div className="mb-4">
            <CustomerStoreNavV1
              slug={slug}
              active="events"
              loggedIn={Boolean(customer)}
            />
            {storeName ? (
              <p className={`mt-3 text-center font-medium ${authSubtext}`}>{storeName}</p>
            ) : null}
          </div>
        ) : null}

        {sourceStatus && <p className="mb-3 text-sm text-[var(--text-lo)]">
          {sourceStatus==="current"?"Tournament data from ":"Live tournament lookup unavailable. Check "}
          <a className="underline" href="https://topdeck.gg/thegamelodge" target="_blank" rel="noopener noreferrer">TopDeck.gg ↗</a>
        </p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text-hi)] sm:text-2xl">
            {formatMonthYear(month)}
          </h1>
          <p className="order-last w-full text-sm text-[var(--text-lo)] sm:order-none sm:w-auto">
            {headline === DEFAULT_CALENDAR_SETTINGS.headline ? "Select an event for details and signup." : headline}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => goToMonth(startOfMonth(calendarToday(calendarSettings.timezone)))}
              className="rounded-md border border-[var(--line)] bg-[var(--ink-750)] px-3 py-1.5 text-sm font-medium text-[var(--text-hi)] hover:border-[var(--line-strong)]"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => goToMonth(addMonths(month, -1))}
              className="rounded-md border border-[var(--line)] bg-[var(--ink-750)] px-2.5 py-1.5 text-sm text-[var(--text-hi)] hover:border-[var(--line-strong)]"
              aria-label="Previous month"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => goToMonth(addMonths(month, 1))}
              className="rounded-md border border-[var(--line)] bg-[var(--ink-750)] px-2.5 py-1.5 text-sm text-[var(--text-hi)] hover:border-[var(--line-strong)]"
              aria-label="Next month"
            >
              ›
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          <FilterChip
            active={categoryFilter === "all"}
            label="All"
            onClick={() => setCategoryFilter("all")}
          />
          {categories.map((category) => (
            <FilterChip
              key={category.id}
              active={categoryFilter === category.id}
              label={category.label}
              color={category.color}
              onClick={() => setCategoryFilter(category.id)}
            />
          ))}
        </div>

        {!loading && error ? (
          <p className={`mt-6 text-center ${authError}`}>{error}</p>
        ) : null}

        <CalendarGrid
          picked={picked}
          setPicked={setPicked}
          days={gridDays}
          month={month}
          events={loadedMonth === monthKey(month) ? filteredEvents : []}
          categories={categories}
          timeZone={calendarSettings.timezone}
          onOpen={setSelected}
        />

        {loading ? (
          <p className={`mt-4 text-center text-xs ${authSubtext}`}>Loading events…</p>
        ) : null}

        {!error && !loading && filteredEvents.length === 0 ? (
          <p className={`mt-4 text-center ${authSubtext}`}>
            No events scheduled this month.
          </p>
        ) : null}
      </div>

      {selected ? (
        <EventModal
          key={selected.id}
          month={monthKey(month)}
          slug={slug}
          event={selected}
          categories={categories}
          timeZone={calendarSettings.timezone}
          onClose={() => setSelected(null)}
          onSignedUp={() => void loadEvents()}
        />
      ) : null}
    </div>
  );
}

function CalendarGrid({
  picked,
  setPicked,
  days,
  month,
  events,
  categories,
  timeZone,
  onOpen,
}: {
  picked: number | null;
  setPicked: (day: number) => void;
  days: Date[];
  month: Date;
  events: StoreEventPublic[];
  categories: StoreEventCategoryMeta[];
  timeZone?: string;
  onOpen: (event: StoreEventPublic) => void;
}) {
  const today = calendarToday(timeZone);
  // Drop trailing weeks outside the month, keeping the final Saturday.
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const visibleDays = days.slice(0, 7 * Math.ceil((month.getDay() + lastDay.getDate()) / 7));
  const entries = visibleDays.map((day) => ({
    day,
    inMonth: day.getMonth() === month.getMonth(),
    dayEvents:
      day.getMonth() === month.getMonth() ? events.filter((event) => eventOverlapsDay(event, day, timeZone)) : [],
  }));
  const busy = entries.filter((entry) => entry.dayEvents.length);
  const firstDay =
    busy.find(({ day }) => day.toDateString() === today.toDateString() || day > today) ?? busy[0];
  const selectedDay = busy.find(({ day }) => picked === day.getDate()) ?? firstDay;
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-[var(--line-subtle)]">
      <div className="bg-[var(--ink-900)] md:max-[1200px]:grid md:max-[1200px]:grid-cols-[3fr_2fr]">
        <div className="grid grid-cols-7 border-b border-[var(--line-subtle)] bg-[var(--ink-800)]">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="border-r border-[var(--line-subtle)] px-2 py-2 text-center text-xs font-semibold uppercase tracking-wide text-[var(--text-lo)] last:border-r-0"
            >
              {day}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5 p-1 min-[1200px]:hidden">
          {entries.map(({ day, inMonth, dayEvents }) => (
            <button
              key={day.toISOString()}
              type="button"
              disabled={!dayEvents.length}
              aria-pressed={selectedDay?.day === day}
              aria-label={
                day.toLocaleDateString(undefined, { month: "long", day: "numeric" }) +
                ", " +
                dayEvents.length +
                (dayEvents.length === 1 ? " event" : " events")
              }
              onClick={() => setPicked(day.getDate())}
              className="flex h-10 flex-col items-center justify-center gap-1 rounded-lg text-sm font-medium disabled:opacity-40 aria-pressed:bg-[var(--accent)] aria-pressed:text-[var(--ink-900)]"
            >
              {inMonth && day.getDate()}
              <span className="flex h-1 gap-1" aria-hidden>
                {dayEvents.slice(0, 3).map((event) => (
                  <span
                    key={event.id}
                    className="size-1 rounded-full"
                    style={{ backgroundColor: eventBlockColor(event.category, event.color, categories) }}
                  />
                ))}
              </span>
            </button>
          ))}
        </div>
        <div className="md:max-[1200px]:col-start-2 md:max-[1200px]:row-start-1 md:max-[1200px]:row-span-2 md:max-[1200px]:border-l border-[var(--line-subtle)] min-[1200px]:grid min-[1200px]:grid-cols-7">
          {entries.map(({ day, inMonth, dayEvents }) => {
            const current = day.toDateString() === today.toDateString();
            const date = day.toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
            });
            return (
              <div
                key={day.toISOString()}
                className={`${day === selectedDay?.day ? "border-t min-[1200px]:border-t-0" : "hidden min-[1200px]:block"} border-b border-[var(--line-subtle)] p-3 min-[1200px]:min-h-24 min-[1200px]:border-r min-[1200px]:p-1 min-[1200px]:[&:nth-child(7n)]:border-r-0 ${current ? "bg-[var(--accent)]/5" : inMonth ? "bg-[var(--ink-900)]" : "bg-[var(--ink-850)]"}`}
              >
                <div className="mb-0.5 flex items-center text-xs font-semibold">
                  <span className="min-[1200px]:hidden">{date}</span>
                  <span
                    className={`hidden size-5 items-center justify-center rounded-full min-[1200px]:flex ${current ? "bg-[var(--accent)] text-[var(--ink-900)]" : inMonth ? "text-[var(--text)]" : "text-[var(--text-lo)] opacity-60"}`}
                  >
                    {day.getDate()}
                  </span>
                  {current && <span className="ml-1.5 text-[var(--accent)]">Today</span>}
                </div>
                <div className="space-y-1">
                  {dayEvents.map((event) => (
                    <button
                      key={`${event.id}-${day.toISOString()}`}
                      type="button"
                      onClick={() => onOpen(event)}
                      aria-label={`${date} · ${event.title} · ${isStoreClosure(event) ? "Store closed" : calendarTime(event, timeZone)}`}
                      className="block w-full rounded-md border-l-[3px] bg-[var(--ink-750)] px-2 py-1.5 text-left text-sm leading-snug transition hover:brightness-125 focus-visible:outline-[var(--accent)] min-[1200px]:px-1.5 min-[1200px]:py-0.5 min-[1200px]:text-xs min-[1200px]:leading-tight"
                      style={{ borderLeftColor: eventBlockColor(event.category, event.color, categories) }}
                    >
                      <span className="block font-semibold text-[var(--text-hi)] [overflow-wrap:anywhere]">
                        {event.title}{event.topDeck && " · TopDeck.gg"}
                      </span>
                      <span className="mt-0.5 block min-[1200px]:mt-0 text-xs min-[1200px]:leading-tight text-[var(--text)] min-[1200px]:text-[11px]">
                        {isStoreClosure(event)
                          ? "Store closed"
                          : calendarTime(event, timeZone)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function FilterChip({
  label,
  active,
  color,
  onClick,
}: {
  label: string;
  active: boolean;
  color?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold transition ${
        active
          ? "bg-[var(--accent)] text-[var(--ink-900)]"
          : "border border-[var(--line-subtle)] bg-[var(--ink-750)] text-[var(--text)] hover:border-[var(--line-strong)] hover:text-[var(--text-hi)]"
      }`}
    >
      {color ? (
        <span
          className="h-2 w-2 rounded-full ring-1 ring-white/20"
          style={{ backgroundColor: color }}
          aria-hidden
        />
      ) : null}
      {label}
    </button>
  );
}

function EventModal({
  month,
  slug,
  event,
  categories,
  timeZone,
  onClose,
  onSignedUp,
}: {
  slug: string;
  month: string;
  event: StoreEventPublic;
  categories: StoreEventCategoryMeta[];
  timeZone?: string;
  onClose: () => void;
  onSignedUp: () => void;
}) {
  const { customer } = useCustomer();
  const meta = categoryMeta(event.category, categories);
  const closure = isStoreClosure(event);
  const topdeck=topdeckEvent(event.signupUrl);
  const wantsDeck = eventWantsDeckRegistrationV1(event);
  const requiredBracket = eventRequiredBracketV1(event);
  const [firstNameInput, setFirstName] = useState<string>();
  const firstName = firstNameInput ?? customer?.firstName ?? "";
  const [lastNameInput, setLastName] = useState<string>();
  const lastName = lastNameInput ?? customer?.lastName ?? "";
  const [emailInput, setEmail] = useState<string>();
  const email = emailInput ?? customer?.email ?? "";
  const [phoneInput, setPhone] = useState<string>();
  const phone = phoneInput ?? customer?.phone ?? "";
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  /** The deck being registered, for Commander events. */
  const [deckId, setDeckId] = useState<string | null>(null);
  const [registeredDeck, setRegisteredDeck] = useState<StoreEventSignupDeck | null>(null);
  const [addingDeck, setAddingDeck] = useState(false);

  useEffect(() => {
    if (closure || topdeck || !customer) return;
    let cancelled = false;
    void fetch(
      `/api/store/${encodeURIComponent(slug)}/events/${encodeURIComponent(event.id)}/signup`,
      { credentials: "include" },
    )
      .then(async (res) => (res.ok ? await res.json() : null))
      .then((data: { signup?: { deck?: StoreEventSignupDeck | null } | null } | null) => {
        if (cancelled || !data?.signup) return;
        setSuccess(true);
        const deck = data.signup.deck ?? null;
        setRegisteredDeck(deck);
        if (deck) setDeckId(deck.deckId);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [customer, slug, event.id, closure, topdeck]);

  const isFull = event.spotsRemaining === 0;

  async function submitSignup(e: FormEvent) {
    e.preventDefault();
    if (wantsDeck && (!customer || !deckId)) {
      setError("Choose the Commander deck you are bringing before signing up");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/store/${encodeURIComponent(slug)}/events/${encodeURIComponent(event.id)}/signup`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ firstName, lastName, email, phone, deckId }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not sign up");
      setRegisteredDeck((data.signup?.deck as StoreEventSignupDeck | undefined) ?? null);
      setSuccess(true);
      onSignedUp();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign up");
    } finally {
      setSubmitting(false);
    }
  }

  async function saveDeckForSignup() {
    if (!deckId) return;
    setAddingDeck(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/store/${encodeURIComponent(slug)}/events/${encodeURIComponent(event.id)}/signup`,
        {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deckId }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save your deck");
      const saved = (data.signup?.deck as StoreEventSignupDeck | undefined) ?? null;
      setRegisteredDeck(saved);
      if (saved) setDeckId(saved.deckId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your deck");
    } finally {
      setAddingDeck(false);
    }
  }

  const selectedDeckId = deckId ?? registeredDeck?.deckId ?? null;
  const deckChanged =
    registeredDeck != null && selectedDeckId != null && selectedDeckId !== registeredDeck.deckId;
  const canSaveDeck = selectedDeckId != null && (registeredDeck == null || deckChanged);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain w-full max-w-md rounded-xl border border-[var(--line-subtle)] bg-[var(--ink-850)] p-4 sm:p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-modal-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-lo)]">
              {closure ? "Store closure" : meta.label}
            </p>
            <h3 id="event-modal-title" className="mt-1 text-lg font-bold text-[var(--text-hi)]">
              {event.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-[var(--text-lo)] hover:bg-[var(--ink-750)] hover:text-[var(--text-hi)]"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <p className="mt-3 text-sm text-[var(--text)]">
          {closure
            ? new Date(event.startAt).toLocaleDateString("en-US", { dateStyle: "full", timeZone: timeZone || "America/Chicago" })
            : <>{new Date(event.startAt).toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric",year:"numeric",timeZone})} · {calendarTime(event,timeZone)}</>}
        </p>

        {requiredBracket != null ? (
          <p className="mt-2 text-sm font-semibold text-[var(--accent-hi)]">
            Bracket {requiredBracket} event — only B{requiredBracket} decks can register.
          </p>
        ) : null}

        {formatEventCostV1(event.cost) ? (
          <p className="mt-2 text-sm font-semibold text-[var(--text-hi)]">
            Entry: {formatEventCostV1(event.cost)}
          </p>
        ) : null}

        {event.capacity != null ? (
          <p className="mt-2 text-xs text-[var(--text-lo)]">
            {isFull
              ? "This event is full."
              : event.spotsRemaining != null
                ? `${event.spotsRemaining} spot${event.spotsRemaining === 1 ? "" : "s"} remaining (${event.signupCount} / ${event.capacity})`
                : null}
          </p>
        ) : null}

        {event.description ? (
          <p className={`mt-3 whitespace-pre-wrap ${authSubtext}`}>
            {event.description}
          </p>
        ) : null}

        {event.topDeck&&!event.topDeck.externalOnly&&<details open className="my-3">
          <summary className="cursor-pointer font-semibold">Tournament registration on TopDeck.gg</summary>
          {event.topDeck.commander?<EventTournament slug={slug} month={month} event={{...event,signupUrl:event.topDeck.url}} signedIn={!!customer}/>:
          <a href={event.topDeck.url} target="_blank" rel="noopener noreferrer">View on TopDeck.gg ↗</a>}
          <p>The shop’s signup below is separate from TopDeck.gg registration.</p>
        </details>}
        {closure ? null : topdeck && event.topDeck && !event.topDeck.commander ? (
          <a className={authButton} target="_blank" rel="noopener noreferrer" href={topdeck}>View {event.topDeck.format} on TopDeck.gg ↗</a>
        ) : topdeck ? (
          <EventTournament key={customer?.id??"guest"} slug={slug} month={month} event={event} signedIn={!!customer}/>
        ) : success ? (
          <div className="mt-5 space-y-3">
            <p className="rounded-lg border border-[var(--ok-line)] bg-[var(--ok-wash)] px-3 py-2 text-sm text-[var(--ok)]">
              You&apos;re signed up! A confirmation email is on its way.
            </p>
            {wantsDeck && customer ? (
              <div
                className={`space-y-2 rounded-lg border px-3 py-3 ${
                  registeredDeck
                    ? "border-[var(--line-subtle)] bg-[var(--ink-800)]"
                    : "border-[var(--warn)]/40 bg-[var(--accent-wash)]"
                }`}
              >
                {registeredDeck ? (
                  <p className="text-sm text-[var(--text-hi)]">
                    Registered deck:{" "}
                    <span className="font-semibold">{registeredDeck.commanderName}</span> · bracket{" "}
                    {registeredDeck.bracket}
                  </p>
                ) : (
                  <p className="text-sm text-[var(--accent-hi)]">
                    You did not register a deck yet. The shop uses this to seat balanced pods.
                  </p>
                )}
                <EventDeckPickerV1
                  slug={slug}
                  requiredBracket={requiredBracket}
                  value={selectedDeckId}
                  onChange={setDeckId}
                />
                {error ? <p className={authError}>{error}</p> : null}
                {canSaveDeck ? (
                  <button
                    type="button"
                    disabled={addingDeck}
                    onClick={() => void saveDeckForSignup()}
                    className={authButton}
                  >
                    {addingDeck
                      ? "Saving…"
                      : registeredDeck
                        ? "Update deck for this event"
                        : "Save deck for this event"}
                  </button>
                ) : null}
              </div>
            ) : wantsDeck && !customer ? (
              <p className={authSubtext}>
                <Link
                  href={`/sign-in?store=${encodeURIComponent(slug)}&return=${encodeURIComponent(`/s/${slug}/calendar`)}`}
                  className={authLink}
                >
                  Sign in
                </Link>{" "}
                to register which deck you are bringing.
              </p>
            ) : null}
          </div>
        ) : isFull ? null : (
          <form onSubmit={submitSignup} className="mt-5 space-y-3">
            <p className={authLabel}>Sign up</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={authLabel}>First name</span>
                <input
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className={authInput}
                />
              </label>
              <label className="block">
                <span className={authLabel}>Last name</span>
                <input
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className={authInput}
                />
              </label>
            </div>
            <label className="block">
              <span className={authLabel}>Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={authInput}
              />
            </label>
            <label className="block">
              <span className={authLabel}>Phone (optional)</span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={authInput}
              />
            </label>
            {wantsDeck && !customer ? (
              <p className={`rounded-md border border-[var(--line-subtle)] bg-[var(--ink-800)] px-3 py-2 ${authSubtext}`}>
                <Link
                  href={`/sign-in?store=${encodeURIComponent(slug)}&return=${encodeURIComponent(`/s/${slug}/calendar`)}`}
                  className={authLink}
                >
                  Sign in
                </Link>{" "}
                to choose the Commander deck you are bringing. Signup stays closed until that deck is selected.
              </p>
            ) : null}
            {wantsDeck && customer ? (
              <EventDeckPickerV1
                slug={slug}
                requiredBracket={requiredBracket}
                value={deckId}
                onChange={setDeckId}
              />
            ) : null}
            {error ? <p className={authError}>{error}</p> : null}
            <button
              type="submit"
              disabled={submitting || (wantsDeck && (!customer || !deckId))}
              className={authButton}
            >
              {submitting ? "Signing up…" : "Sign up"}
            </button>
          </form>
        )}

        {!closure && !topdeck && event.signupUrl ? (
          <a
            href={event.signupUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${success || isFull ? "mt-3" : "mt-2"} ${authButtonSecondary} no-underline`}
          >
            External signup
          </a>
        ) : null}

        {!closure && !success && !event.signupUrl && isFull ? (
          <p className={`mt-5 ${authSubtext}`}>
            Contact the store to join the waitlist.
          </p>
        ) : null}
      </div>
    </div>
  );
}

export { STORE_EVENT_CATEGORIES };
