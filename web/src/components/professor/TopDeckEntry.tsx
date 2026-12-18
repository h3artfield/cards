"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CustomerDeckListEntryV1 as Deck } from "@/lib/professor-deck-editor/deck-list-v1";
import { deckCommandersV1, type EditableDeckV1 } from "@/lib/professor-deck-editor/types-v1";
import { eventRegistrationBracketV1 } from "@/lib/professor-deck-editor/event-registration-bracket-v1";
import { cautionFor } from "@/lib/professor-deck-editor/bulletins";
import { topdeckEvent, tournamentList } from "@/lib/professor-deck-editor/topdeck-export";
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
  "title" | "startAt" | "id" | "signupUrl" | "requiredBracket" | "description" | "topDeck"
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
    build ? { buildId: build, preview: "tournament" } : { deckId: entry.deckId },
  );
  const [payload, alerts] = await Promise.all([
    read(base(slug) + "/professor/deck-editor?" + query, signal),
    read(base(slug) + "/professor/updates", signal),
  ]);
  const deck: EditableDeckV1 = payload.deck;
  if (!deck || deck.deckId !== entry.deckId || deck.storeSlug !== slug || !Array.isArray(alerts.rows))
    throw Error("Couldn’t confirm this saved list and current ban notices.");
  const cards = [
    ...deckCommandersV1(deck).map((c) => ({
      ...c,
      isCommander: true,
      quantity: 1,
      oracleId: c.oracleId ?? "",
    })),
    ...deck.cards
      .filter((c) => c.board === "mainboard")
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
  if (problem || !list)
    return (
      <p className="td-warning">
        {problem || "Save a complete, legal Commander list and check any active ban notices."}{" "}
        {href && <a href={href}>Review deck ↗</a>}
      </p>
    );
  const eventUrl = topdeckEvent(event?.signupUrl);
  async function copy(openEvent = false) {
    try {
      await navigator.clipboard.writeText(list!);
      note("100 cards copied. Paste your list in TopDeck.gg and confirm there.");
      if (openEvent && eventUrl) window.open(eventUrl, "_blank", "noopener,noreferrer");
    } catch {
      expand(true);
      note("Select and copy the list below manually.");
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
        <button type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {expanded ? "Hide list" : "Review list"} {expanded ? "⌃" : "⌄"}
        </button>
      </div>
      {expanded && (
        <textarea
          ref={field}
          readOnly
          rows={5}
          aria-label="TopDeck Commander decklist"
          value={list}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      {eventUrl && (
        <button type="button" className="td-visit td-handoff" onClick={() => void copy(true)}>
          Copy list &amp; open TopDeck.gg <span aria-hidden="true">↗</span>
        </button>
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
      {(!required || verified || !prepared.list) && (
        <DeckList
          key={event?.id + "|" + verified}
          prepared={{ ...prepared, bracket: verified ?? prepared.bracket }}
          href={deck.href}
          event={event}
        />
      )}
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
        Sign in and register on TopDeck.gg, then paste your list and confirm submission there.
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
    void read(base(slug) + "/events", ctl.signal)
      .then((data) => {
        if (ctl.signal.aborted) return;
        setZone(data.calendarSettings?.timezone);
        setSource(data.topDeckStatus);
        setEvents(
            (data.events as EventRow[])
              .filter(e=>e.topDeck?.commander!==false)
              .map(e=>e.topDeck?{...e,signupUrl:e.topDeck.url}:e)
              .filter((e) => topdeckEvent(e.signupUrl) && Date.parse(e.startAt) > Date.now())
              .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt)),
          );
      })
      .catch(() => {
        if (!ctl.signal.aborted) fail(true);
      });
    return () => ctl.abort();
  }, [slug]);
  const event = events?.find((e) => e.id === eventId);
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
      <Destination slug={slug} event={event} />
    </section>
  );
}

export function TopDeckButton({ slug, deck }: { slug: string; deck: Deck }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const el = dialog.current!;
    el.showModal();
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
      <Destination slug={slug} event={event} />
    </section>
  );
}
