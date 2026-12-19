"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CustomerDeckListEntryV1 as Deck } from "@/lib/professor-deck-editor/deck-list-v1";
import { deckCommandersV1, type EditableDeckV1 } from "@/lib/professor-deck-editor/types-v1";
import { eventRegistrationBracketV1 } from "@/lib/professor-deck-editor/event-registration-bracket-v1";
import { cautionFor } from "@/lib/professor-deck-editor/bulletins";
import { topdeckEvent, tournamentList } from "@/lib/professor-deck-editor/topdeck-export";
import {
  isEmbeddedSinglesFrame,
  postToSinglesParent,
  TGL_SINGLES_SOURCE,
  useEmbedViewport,
} from "@/lib/store-inventory/singles-embed-bridge";
import { eventRequiredBracketV1 } from "@/lib/store-calendar/event-required-bracket-v1";
import type { StoreEventPublic } from "@/lib/store-calendar/types";
import "./topdeck-entry.css";
import { Qualification } from "./BracketStamp";

function Trophy() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="21"
      height="21"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 4H3c0 5 1.4 7 5 7m10-7h3c0 5-1.4 7-5 7M12 15v4m-4 2h8m-6-2h4" />
      <path d="M6 2.8h12C18 10 16 15 12 15S6 10 6 2.8Z" fill="currentColor" fillOpacity=".14" />
      <path fill="currentColor" stroke="none" d="m12 5 1 2.2 2.1.8-2.1 1-1 2.2L11 9 9 8l2-.8z" />
    </svg>
  );
}
type EventRow = Pick<
  StoreEventPublic,
  "title" | "startAt" | "endAt" | "id" | "signupUrl" | "requiredBracket" | "description" | "topDeck"
>;
type Prepared = {
  list: string | null;
  bracket: number | null;
  problem?: string;
  verified?: boolean;
  revision?: number;
  build?: string | null;
};
const base = (slug: string) => "/api/store/" + encodeURIComponent(slug);
function monthKeys(now = new Date()) {
  return [-1, 0, 1].map((offset) => {
    const day = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    return day.getFullYear() + "-" + String(day.getMonth() + 1).padStart(2, "0");
  });
}
function stillOpenForSubmit(event: EventRow, now = Date.now()) {
  if (!topdeckEvent(event.signupUrl) || event.topDeck?.commander === false) return false;
  const start = Date.parse(event.startAt);
  const end = Date.parse(event.endAt);
  if (start > now) return true;
  if (Number.isFinite(end) && end > start + 1000 && end > now) return true;
  return Number.isFinite(start) && now - start < 12 * 3600_000;
}
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* Cross-origin store frames often block the clipboard API. */
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;left:-9999px;top:0";
  document.body.appendChild(area);
  area.focus();
  area.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}
async function read(url: string, signal: AbortSignal) {
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok)
    throw Error(
      response.status === 401
        ? "Sign in again to use your saved decks."
        : "Couldn’t load this information. Try again.",
    );
  return response.json();
}

async function prepareDeck(slug: string, entry: Deck, signal: AbortSignal): Promise<Prepared> {
  const build =
    entry.origin === "professor" ? new URL(entry.href, location.origin).searchParams.get("buildId") : null;
  const query = new URLSearchParams(
    build
      ? { buildId: build, preview: "tournament" }
      : { deckId: entry.deckId, preview: "tournament" },
  );
  const [payload, alerts] = await Promise.all([
    read(base(slug) + "/professor/deck-editor?" + query, signal),
    read(base(slug) + "/professor/updates", signal),
  ]);
  const deck: EditableDeckV1 = payload.deck;
  if (!deck || deck.deckId !== entry.deckId || deck.storeSlug !== slug || !Array.isArray(alerts.rows))
    throw Error("Couldn’t confirm this saved list and current ban notices.");
  const leaders = deckCommandersV1(deck);
  const leaderKeys = new Set(
    leaders.map((c) => (c.oracleId || c.name).trim().toLowerCase()).filter(Boolean),
  );
  const cards = [
    ...leaders.map((c) => ({
      ...c,
      isCommander: true,
      quantity: 1,
      oracleId: c.oracleId ?? "",
    })),
    ...deck.cards
      .filter(
        (c) =>
          c.board === "mainboard" &&
          !leaderKeys.has((c.oracleId || c.name).trim().toLowerCase()),
      )
      .map((c) => ({ ...c, isCommander: false, quantity: c.copies, oracleId: c.oracleId ?? "" })),
  ];
  const blocked = cards.find((c) => cautionFor(alerts.rows, c.name));
  const total = cards.reduce((n, c) => n + c.quantity, 0);
  const list = payload.legality?.commanderLegal && !blocked ? tournamentList(cards) : null;
  const problem = blocked
    ? "Check the Commander ban notice for " + blocked.name + "."
    : total !== 100
      ? "This list has " + total + " cards including commanders. Finish a 100-card list first."
      : !list
        ? "Resolve card names and Commander legality in the deck editor before copying."
        : undefined;
  return {
    list,
    problem,
    bracket: eventRegistrationBracketV1(deck).bracket,
    verified: deck.measuredBracket?.verified === true && deck.measuredBracket.atRevision === deck.revision,
    revision: deck.revision,
    build,
  };
}

function DeckList({ prepared, event, href }: { prepared: Prepared; event?: EventRow; href?: string }) {
  const [message, note] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const [expanded, expand] = useState(false);
  const showList = expanded || !!topdeckEvent(event?.signupUrl);
  const required = event && eventRequiredBracketV1(event);
  const { list, bracket } = prepared;
  const mismatch = required != null && bracket !== required;
  const problem =
    prepared.problem ||
    (mismatch
      ? "Bracket " +
        required +
        " required. " +
        (bracket ? "This deck measures at bracket " + bracket + "." : "Check this deck’s bracket first.")
      : "");
  const eventUrl = topdeckEvent(event?.signupUrl);
  useEffect(() => {
    if (!list || problem || !eventUrl) return;
    void copyText(list).then((copied) => {
      if (copied)
        note("This deck is copied. Open TopDeck.gg, press Submit Decklist, paste the list, and confirm.");
    });
  }, [list, eventUrl, problem]);
  if (problem || !list)
    return (
      <p className="td-warning">
        {problem || "Save a complete, legal Commander list and check any active ban notices."}{" "}
        {href && <a href={href}>Review deck ↗</a>}
      </p>
    );
  async function copy(openEvent = false) {
    const text = list!;
    expand(true);
    const copied = await copyText(text);
    if (openEvent && eventUrl) window.open(eventUrl, "_blank", "noopener,noreferrer");
    if (copied) {
      note(
        openEvent
          ? "This deck is copied. Register on TopDeck.gg if needed, then press Submit Decklist, paste this list, and confirm."
          : "100 cards copied. On TopDeck.gg press Submit Decklist, paste this list, and confirm.",
      );
    } else {
      note("Select and copy the list below, then paste it into Submit Decklist.");
      requestAnimationFrame(() => {
        field.current?.focus();
        field.current?.select();
      });
    }
  }
  return (
    <div className="td-list">
      {prepared.revision == null && required != null && required === bracket && (
        <p className="td-match">✓ Matches this event’s bracket requirement</p>
      )}
      <div className="td-row">
        <span>✓ 100 cards{bracket ? " · Bracket " + bracket : ""}</span>
        {!eventUrl && (
          <button type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {expanded ? "Hide list" : "Review list"} {expanded ? "⌃" : "⌄"}
          </button>
        )}
      </div>
      {showList && (
        <textarea
          ref={field}
          readOnly
          rows={8}
          aria-label="TopDeck Commander decklist"
          value={list}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      {eventUrl && (
        <>
          <ol className="td-steps">
            <li>Register on the event page if you are not already in.</li>
            <li>Press Submit Decklist. Registration alone leaves the roster on No decklist.</li>
            <li>Paste this list, check the parsed cards, and confirm.</li>
          </ol>
          <button type="button" className="td-visit td-handoff" onClick={() => void copy(true)}>
            Copy list &amp; open Submit Decklist <span aria-hidden="true">↗</span>
          </button>
        </>
      )}
      <div className="td-tools">
        <button type="button" onClick={() => void copy()} className="td-copy">
          {eventUrl ? "Copy only" : "Copy 100 cards"}
        </button>
        <a download="commander-deck.txt" href={"data:text/plain;charset=utf-8," + encodeURIComponent(list)}>
          Download text
        </a>
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
export function VerifiedDeck({ slug, deck, event }: { slug: string; deck: Deck; event?: EventRow }) {
  const [result, set] = useState<Prepared>();
  const [failure, fail] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    void prepareDeck(slug, deck, ctl.signal)
      .then((data) => {
        if (!ctl.signal.aborted) set(data);
      })
      .catch((err) => {
        if (!ctl.signal.aborted) fail(err.message);
      });
    return () => ctl.abort();
  }, [slug, deck, attempt]);
  if (failure)
    return (
      <p className="td-warning" role="alert">
        {failure}{" "}
        <button
          type="button"
          onClick={() => {
            fail("");
            retry((a) => a + 1);
          }}
        >
          Retry
        </button>{" "}
        · <a href={deck.href}>Open deck</a>
      </p>
    );
  return result ? (
    <CheckForEvent
      key={deck.deckId + "-" + result.revision}
      slug={slug}
      deck={deck}
      event={event}
      prepared={result}
    />
  ) : (
    <p role="status">Checking the saved deck and ban notices…</p>
  );
}

function CheckForEvent({
  slug,
  deck,
  event,
  prepared,
}: {
  slug: string;
  deck: Deck;
  event?: EventRow;
  prepared: Prepared;
}) {
  const [verified, stamp] = useState<number | null>(prepared.verified ? prepared.bracket : null);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const req = useRef<AbortController | null>(null);
  useEffect(() => () => req.current?.abort(), []);
  const required = event && eventRequiredBracketV1(event);
  async function check() {
    const ctl = new AbortController();
    req.current = ctl;
    wait(true);
    warn("");
    try {
      const api = base(slug) + "/professor/deck-editor";
      if (prepared.build) {
        const actual = await read(api + "?" + new URLSearchParams({ buildId: prepared.build }), ctl.signal);
        if (actual.deck?.revision !== prepared.revision || actual.deck.deckId !== deck.deckId)
          throw Error("The saved deck changed. Reopen it and try again.");
      }
      const res = await fetch(api + "/measured-bracket?" + new URLSearchParams({ deckId: deck.deckId }), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctl.signal,
        body: JSON.stringify({ atRevision: prepared.revision }),
      });
      const data = await res.json();
      const measurement = data.measuredBracket;
      if (
        !res.ok ||
        !measurement?.verified ||
        measurement.atRevision !== prepared.revision ||
        data.revision !== prepared.revision
      )
        throw Error(data.error || "This list needs another review before it can be stamped.");
      if (!ctl.signal.aborted) {
        stamp(measurement.bracket);
        window.dispatchEvent(
          new CustomEvent("professor-stamp", {
            detail: { slug, id: deck.deckId, value: measurement.bracket },
          }),
        );
      }
    } catch (e) {
      if (!ctl.signal.aborted) warn(e instanceof Error ? e.message : "Could not check this deck.");
    } finally {
      if (!ctl.signal.aborted) wait(false);
    }
  }
  return (
    <>
      {prepared.list && !verified && (
        <div className="td-assess">
          <p>
            {required
              ? "Check this saved deck for bracket " + required + "."
              : "Check this revision to earn its bracket stamp."}
          </p>
          <button type="button" disabled={busy} onClick={check}>
            {busy ? "Checking…" : "Check bracket ✦"}
          </button>
        </div>
      )}
      {error && (
        <p className="td-warning" role="alert">
          {error} <a href={deck.href}>Open deck ↗</a>
        </p>
      )}
      {verified && prepared.list && (!required || required === verified) && (
        <Qualification value={verified} match={required === verified} />
      )}
      <DeckList
        key={event?.id + "|" + verified}
        prepared={{ ...prepared, bracket: verified ?? prepared.bracket }}
        href={deck.href}
        event={event}
      />
    </>
  );
}
function Destination({ slug, event }: { slug: string; event?: EventRow }) {
  const url = topdeckEvent(event?.signupUrl);
  const lodge = slug === "the-game-lodge";
  return (
    <>
      <a
        className="td-visit td-destination"
        target="_blank"
        rel="noopener noreferrer"
        href={url ?? (lodge ? "https://topdeck.gg/thegamelodge" : "https://topdeck.gg/")}
      >
        {url
          ? "Open event on TopDeck.gg"
          : lodge
            ? "Find Game Lodge tournaments"
            : "Find tournaments on TopDeck.gg"}{" "}
        <span aria-hidden>↗</span>
      </a>
      <p className="td-hint">
        {url
          ? "After you register, press Submit Decklist on that event and paste the copied list. Registration does not submit a deck."
          : "Sign in, register, then press Submit Decklist and paste your list."}
      </p>
    </>
  );
}
export function DeckTournament({ slug, deck, prepared }: { slug: string; deck?: Deck; prepared?: Prepared }) {
  const [events, setEvents] = useState<EventRow[]>();
  const [eventId, choose] = useState("");
  const [zone, setZone] = useState<string>();
  const [source, setSource] = useState<string>();
  const [error, fail] = useState(false);
  useEffect(() => {
    const ctl = new AbortController();
    void Promise.all(monthKeys().map((month) => read(base(slug) + "/events?month=" + month, ctl.signal)))
      .then((pages) => {
        if (ctl.signal.aborted) return;
        const data = pages[1] ?? pages[0];
        setZone(data.calendarSettings?.timezone);
        setSource(pages.find((page) => page.topDeckStatus)?.topDeckStatus ?? data.topDeckStatus);
        const seen = new Set<string>();
        const rows: EventRow[] = [];
        for (const page of pages) {
          for (const event of (page.events as EventRow[]) ?? []) {
            if (seen.has(event.id)) continue;
            seen.add(event.id);
            rows.push(event.topDeck ? { ...event, signupUrl: event.topDeck.url } : event);
          }
        }
        setEvents(rows.filter((event) => stillOpenForSubmit(event)).sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt)));
      })
      .catch(() => {
        if (!ctl.signal.aborted) fail(true);
      });
    return () => ctl.abort();
  }, [slug]);
  const event = events?.find((e) => e.id === eventId);
  useEffect(() => {
    if (!events?.length || eventId) return;
    const today = new Date().toDateString();
    const todays = events.filter((row) => new Date(row.startAt).toDateString() === today);
    if (todays.length === 1) choose(todays[0]!.id);
    else if (events.length === 1) choose(events[0]!.id);
  }, [events, eventId]);
  return (
    <section className="td-panel">
      <div className="td-brand">
        <Trophy /> TopDeck.gg <span>Commander</span>
      </div>
      {deck && (
        <>
          <h3>{deck.deckName || deck.commanderName}</h3>
          {deck.deckName !== deck.commanderName && <p>{deck.commanderName}</p>}
        </>
      )}
      {source&&<p className="td-hint">{source==="current"?"Tournament data from ":"Live events unavailable. Check "}<a target="_blank" rel="noopener noreferrer" href="https://topdeck.gg/thegamelodge">TopDeck.gg ↗</a></p>}
      {events?.length ? (
        <label>
          Upcoming tournament
          <select value={eventId} onChange={(e) => choose(e.target.value)}>
            <option value="">Choose an event…</option>
            {events.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title} · {new Date(e.startAt).toLocaleString("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:zone,timeZoneName:"short"})}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>
          {error
            ? "Couldn’t load this shop’s events."
            : events
              ? "No upcoming TopDeck.gg events on this shop’s calendar."
              : "Checking the calendar…"}
        </p>
      )}
      {event && (
        <p className="td-date">
          {event.title} ·{" "}
          {new Date(event.startAt).toLocaleString("en-US", {weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short",timeZone:zone})}
        </p>
      )}
      {deck ? (
        <VerifiedDeck slug={slug} deck={deck} event={event} />
      ) : prepared ? (
        <DeckList key={eventId} prepared={prepared} event={event} />
      ) : null}
      {event ? (
        <p className="td-warning">
          Copy the list above before you open TopDeck.gg. Registering there does not submit a decklist.
        </p>
      ) : (
        <Destination slug={slug} event={event} />
      )}
    </section>
  );
}

export function TopDeckButton({ slug, deck }: { slug: string; deck: Deck }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useEmbedViewport();
  useEffect(() => {
    if (!open) return;
    const el = dialog.current!;
    el.showModal();
    if (isEmbeddedSinglesFrame()) {
      postToSinglesParent({ source: TGL_SINGLES_SOURCE, type: "ready" });
    }
    return () => el.close();
  }, [open]);
  return (
    <>
      <button
        type="button"
        aria-label={"Prepare " + deck.deckName + " for TopDeck.gg"}
        aria-haspopup="dialog"
        className="shelf-trophy"
        onClick={() => setOpen(true)}
      >
        <Trophy />
        TopDeck.gg
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="td-dialog"
            aria-label="Prepare for TopDeck.gg"
            style={
              frame
                ? {
                    top: frame.top + frame.height / 2,
                    bottom: "auto",
                    marginBlock: 0,
                    transform: "translateY(-50%)",
                    maxHeight: Math.max(160, frame.height - 32),
                  }
                : undefined
            }
            onClose={(e) => {
              if (!e.currentTarget.open) setOpen(false);
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) dialog.current?.close();
            }}
          >
            <div>
              <button
                type="button"
                className="td-close"
                aria-label="Close tournament"
                onClick={() => dialog.current?.close()}
              >
                ×
              </button>
              <DeckTournament slug={slug} deck={deck} />
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}

export function EventTournament({
  slug,
  event,
  signedIn,
  month,
}: {
  slug: string;
  month: string;
  event: EventRow;
  signedIn: boolean;
}) {
  const [decks, load] = useState<Deck[]>();
  const [partial, warn] = useState<string>();
  const [id, choose] = useState("");
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!signedIn) return;
    const ctl = new AbortController();
    void read(base(slug) + "/decks", ctl.signal)
      .then((data) => {
        if (!Array.isArray(data.decks)) throw Error("Couldn’t load your decks.");
        if (!ctl.signal.aborted) {
          load(data.decks);
          warn(data.partialFailure);
        }
      })
      .catch((err) => {
        if (!ctl.signal.aborted) fail(err.message);
      });
    return () => ctl.abort();
  }, [slug, signedIn, attempt]);
  const selected = decks?.find((d) => d.deckId === id);
  const path = "/s/" + encodeURIComponent(slug);
  const back = path + "/calendar?" + new URLSearchParams({ event: event.id, month });
  return (
    <section className="td-panel td-inline">
      <div className="td-brand">
        <Trophy /> TopDeck.gg <span>Commander</span>
      </div>
      {!signedIn ? (
        <a
          className="td-sign"
          href={"/sign-in?" + new URLSearchParams({ store: slug, return: back })}
          target="_top"
        >
          Sign in to choose a saved deck →
        </a>
      ) : error ? (
        <p role="alert">
          {error}{" "}
          <button
            type="button"
            onClick={() => {
              fail("");
              retry((a) => a + 1);
            }}
          >
            Retry
          </button>
        </p>
      ) : !decks ? (
        <p role="status">Loading saved decks…</p>
      ) : decks.length ? (
        <label>
          Choose a saved deck
          <select value={id} onChange={(e) => choose(e.target.value)}>
            <option value="">Select your Commander deck…</option>
            {decks.map((d) => (
              <option key={d.deckId} value={d.deckId}>
                {d.deckName || d.commanderName} ·{" "}
                {d.registrationBracket && !d.registrationBracketStale
                  ? "B" + d.registrationBracket
                  : "Unchecked"}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <a href={path + "/decks"}>Create your first deck →</a>
      )}
      {partial && <p className="td-warning">{partial}</p>}
      {selected && <VerifiedDeck key={slug + "|" + id} deck={selected} slug={slug} event={event} />}
      {!selected && (
        <p className="td-warning">
          Choose a saved deck and copy the list before registering. TopDeck.gg registration does not submit a
          decklist.
        </p>
      )}
    </section>
  );
}
