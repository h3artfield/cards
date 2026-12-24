"use client";

import Link from "next/link";
import { readBrief } from "@/lib/professor-deck-editor/deck-fit";
import { ColorIdentityBand } from "./deck-editor/ColorBand";
import { BracketStamp } from "./BracketStamp";
import { TopDeckButton } from "./TopDeckEntry";
import type { useShelfCart } from "./useShelfCart";
import { OwnedPrintings } from "./OwnedPrintings";
import type { DeckOwnership } from "@/lib/collection/owned-index";
import { useState, useRef, useEffect } from "react";
import { scryfallNamedArtCropUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { CustomerDeckListEntryV1 } from "@/lib/professor-deck-editor/deck-list-v1";

function formatDeckDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function eventAssignmentBannerLabel(
  assignments: NonNullable<CustomerDeckListEntryV1["eventAssignments"]>,
): string {
  if (assignments.length === 1) {
    return assignments[0].eventTitle;
  }
  const next = assignments[0];
  const eventDate = formatDeckDate(next.startAt);
  return `${assignments.length} events · next ${eventDate}`;
}

const queue = new Set<() => void>();
let active = 0;
function advance() {
  while (active < 3 && queue.size) {
    const start = queue.values().next().value!;
    queue.delete(start);
    active++;
    start();
  }
}
export type ShelfDetails = Pick<CustomerDeckListEntryV1, "roster" | "colorIdentity" | "structureScore" | "fit">;
type Notify = (deck: CustomerDeckListEntryV1, details: ShelfDetails) => void;
export function Structure({
  background = false,
  deck,
  slug,
  onDetails,
  eager,
}: {
  background?: boolean;
  deck: CustomerDeckListEntryV1;
  slug?: string;
  onDetails?: Notify;
  eager?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const result = deck.structureScore;
  const [error, failed] = useState(false);
  const [revision, retry] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if ((deck.structureScore !== undefined && deck.fit !== undefined) || (!element && !background) || !slug) return;
    const cancel = new AbortController();
    let started = false;
    const run = () => {
      started = true;
      const params = new URLSearchParams({ source: deck.origin, deckId: deck.deckId });
      const preference=deck.fitPreferenceKey?readBrief(deck.fitPreferenceKey):null;
      fetch("/api/store/" + encodeURIComponent(slug) + "/decks/structure?" + params, {
        cache: "no-store",
        headers: preference ? {"X-Deck-Fit":encodeURIComponent(JSON.stringify(preference))}:undefined,
        signal: cancel.signal,
      })
        .then(async (r) => {
          if (!r.ok) throw Error();
          const data = await r.json();
          if (!cancel.signal.aborted) {
            onDetails?.(deck, {
              fit: data.fit??null,
              structureScore:
                typeof data.score === "number" && Number.isFinite(data.score) ? data.score : null,
              roster: Array.isArray(data.roster) ? data.roster : undefined,
              colorIdentity: Array.isArray(data.colorIdentity) ? data.colorIdentity : undefined,
            });
          }
        })
        .catch(() => {
          if (!cancel.signal.aborted) failed(true);
        })
        .finally(() => {
          active--;
          advance();
        });
    };
    const observe =
      eager || typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([row]) => {
            if (started) return;
            if (!row.isIntersecting) {
              queue.delete(run);
              return;
            }
            queue.add(run);
            advance();
          });
    if (observe && element) observe.observe(element);
    else {
      queue.add(run);
      advance();
    }
    return () => {
      observe?.disconnect();
      queue.delete(run);
      cancel.abort();
    };
  }, [deck, slug, revision, onDetails, eager, background]);
  if (background && !error) return <span hidden className="shelf-color-loading" />;
  return (
    <span
      className="shelf-score"
      ref={ref}
      title="Deck structure measures early plays, mana access, category coverage and card connections."
    >
      <span>{background ? deck.deckName + " · Color unavailable" : "Structure"}</span>
      {error ? (
        <button
          type="button"
          onClick={() => {
            failed(false);
            retry((n) => n + 1);
          }}
        >
          Retry
        </button>
      ) : (
        <strong>{result === undefined && slug ? "…" : result == null ? "—" : result + " / 100"}</strong>
      )}
    </span>
  );
}
const ink: Record<string, string> = {
  "Miirym, Sentinel Wyrm": "miirym",
  "Tawnos, the Toymaker": "tawnos",
  "Thranduil, Sindarin Liege": "thranduil",
};
export function DeckMagicCardTile({
  basket,
  deck,
  slug,
  onPick,
  suppressNavigation,
  isDragging = false,
  ownership,
  onDetails,
  eager,
  onChanged,
  folders = [],
  folderName,
  onAssignFolder,
  onCreateFolder,
}: {
  basket: ReturnType<typeof useShelfCart>;
  deck: CustomerDeckListEntryV1;
  slug?: string;
  onPick?: (deck: CustomerDeckListEntryV1) => void;
  suppressNavigation?: () => boolean;
  isDragging?: boolean;
  ownership?: DeckOwnership | null;
  onDetails?: Notify;
  eager?: boolean;
  onChanged?: () => void;
  folders?: { id: string; name: string }[];
  folderName?: string;
  onAssignFolder?: (folderId: string | null) => void;
  onCreateFolder?: () => void;
}) {
  const front = deck.commanderName.split(" //")[0].split(" & ")[0].trim();
  const [manageNote, setManageNote] = useState("");
  const endpoint = slug ? "/api/store/" + encodeURIComponent(slug) + "/professor/deck-editor" : "";
  async function renameDeck() {
    const deckName = window.prompt("Deck name", deck.deckName)?.trim();
    if (!deckName || !endpoint) return;
    const res = await fetch(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deckId: deck.deckId, ops: [{ op: "renameDeck", deckName }] }),
    });
    setManageNote(res.ok ? "Renamed." : "Could not rename this deck.");
    if (res.ok) onChanged?.();
  }
  async function duplicateDeck() {
    const deckName = window.prompt("Name for the copy", deck.deckName + " copy")?.trim();
    if (!deckName || !endpoint) return;
    const res = await fetch(endpoint + "/clone?deckId=" + encodeURIComponent(deck.deckId), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deckName }),
    });
    setManageNote(res.ok ? "Duplicated." : "Could not duplicate this deck.");
    if (res.ok) onChanged?.();
  }
  async function shareDeck() {
    const link = new URL(deck.href, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(link);
      setManageNote("Link copied.");
    } catch {
      setManageNote(link);
    }
  }
  async function deleteDeck() {
    if (!endpoint || !window.confirm("Delete " + deck.deckName + "?")) return;
    const res = await fetch(endpoint + "?deckId=" + encodeURIComponent(deck.deckId), { method: "DELETE" });
    setManageNote(res.ok ? "Deleted." : "Could not delete this deck.");
    if (res.ok) onChanged?.();
  }
  const monogram = (front || deck.deckName)
    .split(",")[0]
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  const illustration = Object.hasOwn(ink, front) ? ink[front] : null;
  const [earned, setEarned] = useState<{ key: string; value: number }>();
  const stampKey = JSON.stringify([slug, deck.deckId, deck.updatedAt]);
  useEffect(() => {
    function receive(e: Event) {
      const { slug: store, id, value } = (e as CustomEvent).detail;
      if (slug === store && deck.deckId === id) setEarned({ key: stampKey, value });
    }
    window.addEventListener("professor-stamp", receive);
    return () => window.removeEventListener("professor-stamp", receive);
  }, [slug, deck.deckId, stampKey]);
  const outdated = deck.registrationBracketStale || deck.measuredBracketStale;
  const checked = earned?.key === stampKey ? earned.value : outdated ? null : deck.checkedBracket;
  const bracket = checked ?? deck.registrationBracket ?? deck.measuredBracket;
  const stale = !checked && outdated;
  const verifiedLabel =
    checked != null ? (
      <>
        <span>Bracket {checked}</span>
        <strong className="shelf-verified">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none">
            <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.4" />
            <path
              d="m4.5 8 2.4 2.4 4.6-5"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Verified
        </strong>
      </>
    ) : null;
  const [showFit,setShowFit]=useState(false);
  const events = deck.eventAssignments ?? [];
  const when = formatDeckDate(deck.updatedAt || deck.createdAt);
  const canBuy = !!deck.roster?.length && !onPick && basket.available(deck.key);
  const details = ownership && ownership.total - ownership.owned;
  const count = deck.roster?.reduce((n, r) => n + (r.copies ?? 1), 0);
  const deckLink = {
    href: deck.href,
    prefetch: false,
    draggable: false,
    onClick(event: React.MouseEvent<HTMLAnchorElement>) {
      if (suppressNavigation?.()) {
        event.preventDefault();
        return;
      }
      if (onPick) {
        event.preventDefault();
        onPick(deck);
      }
    },
  };

  return (
    <article className="shelf-cover" data-drag={isDragging}>
      <Link {...deckLink} className="shelf-open">
        <div className="shelf-print">
          <ColorIdentityBand identity={deck.colorIdentity} compact />
          <div className="shelf-etching" aria-hidden>
            <svg viewBox="-220 -95 440 190" fill="none" stroke="currentColor" strokeWidth=".7">
              {[-1, 1].map((dir) => (
                <g key={dir} transform={`scale(${dir},1)`}>
                  <path d="M0 -79 82 0 0 79 M0 -69 72 0 0 69 M30 -79 72 -36 135 -36 156 -15 225 -15 M30 79 72 36 135 36 156 15 225 15 M55 -79 110 -25 122 -25 147 0 122 25 110 25 55 79 M92 0H225 M0 -45V-96 M0 45V96" />
                  {[94, 145, 180].map((x) => (
                    <path
                      key={x}
                      transform={`translate(${x},0)`}
                      d="M0 -11 2 -2 9 0 2 2 0 11 -2 2 -9 0 -2 -2 Z"
                      fill="currentColor"
                    />
                  ))}
                </g>
              ))}
            </svg>
            <span>{monogram || "✦"}</span>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={front}
            src={
              illustration ? "/professor/ink/" + illustration + ".webp" : scryfallNamedArtCropUrl(front, true)
            }
            alt=""
            loading="lazy"
            draggable={false}
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
          {checked && <BracketStamp value={checked} reveal={earned?.key === stampKey} />}
          <span className="shelf-origin">{deck.origin === "hand" ? "Built by you" : "Professor build"}{count!=null && " · "+count+" cards"}</span>
          {events.length > 0 && (
            <span className="shelf-event">Registered · {eventAssignmentBannerLabel(events)}</span>
          )}
        </div>
        <div className="shelf-caption">
          <h3>{deck.deckName}</h3>
          <p>{deck.commanderName}{folderName ? " · " + folderName : ""}</p>
        </div>
      </Link>
      <div className="shelf-facts">
        {slug && deck.roster && !onPick ? (
          <Link
            prefetch={false}
            title={
              checked ? "View verified bracket" : stale ? "Edited since last bracket check" : "Check bracket"
            }
            href={
              "/s/" +
              encodeURIComponent(slug) +
              "/decks/check-bracket?deckId=" +
              encodeURIComponent(deck.deckId)
            }
          >
            {verifiedLabel ?? (
              <>
                <span>Bracket ↗</span>
                <strong>{stale ? "Recheck" : (bracket ?? "Check")}</strong>
              </>
            )}
          </Link>
        ) : (
          <div>
            {verifiedLabel ?? (
              <>
                <span>Bracket</span>
                <strong>{stale ? "Recheck" : (bracket ?? "—")}</strong>
              </>
            )}
          </div>
        )}
        <Structure
          onDetails={onDetails}
          eager={eager}
          key={[slug, deck.key, deck.updatedAt, deck.structureScore].join("|")}
          deck={deck}
          slug={slug}
        />
        <button type="button" className="shelf-fit" aria-expanded={showFit}
          onClick={()=>setShowFit(open=>!open)} onKeyDown={event=>{if(event.key==="Escape")setShowFit(false)}}>
          <span>Fit Check <span aria-hidden>⌄</span></span>
          <strong>{deck.fit?.label==="Play to win"?"Off":deck.fit?.score!=null?deck.fit.score+" / 100":deck.fit&&!deck.fit.confirmed?"Preview":deck.fit?.unresolved&&deck.fit.detail?.provisional!=null?deck.fit.detail.provisional+" so far":deck.fit?.unresolved?"Review":deck.fit===undefined&&slug?"…":"—"}</strong>
        </button>
        {showFit&&<div className="shelf-fit-info" role="status">
          {deck.fit?.label==="Play to win"?<span>Play to win · Theme scoring is off for this deck.</span>:deck.fit?<><b>{deck.fit.confirmed?"Theme":"Suggested theme"} · {deck.fit.label||"Choose your own"}</b>
            <span>{deck.fit.direct} of {deck.fit.total} cards match directly. {deck.fit.unresolved>0?deck.fit.unresolved+" cards need printing or artwork checks.":""}</span>
            <span>{deck.fit.confirmed&&deck.fit.detail?"For Bracket "+deck.fit.detail.bracket+" · Theme "+deck.fit.detail.theme+" · Play "+deck.fit.detail.play+" · "+deck.fit.detail.linked+" linked spells":"Set your own theme in the report to start Fit Check."}</span></>:deck.fit===undefined?"Waiting for deck analysis.":"Fit Check needs a complete, recognized 100-card list."}
        </div>}
      </div>
      <OwnedPrintings
        slug={slug}
        className="shelf-inventory"
        prints={ownership?.printings ?? []}
        summary={
          ownership
            ? ownership.owned + "/" + ownership.total + " cards owned · " + ownership.percent + "%"
            : "Binder data unavailable"
        }
      >
        <span>
          <span>Owned ⌄</span>
          <b>
            {ownership
              ? ownership.owned + " in binder"
              : count
                ? count + (count === 1 ? " card in deck" : " cards in deck")
                : "List unavailable"}
          </b>
          <strong>{ownership ? ownership.percent + "%" : "—"}</strong>
        </span>
        <span className="shelf-meter" aria-hidden>
          <i style={{ width: (ownership?.percent ?? 0) + "%" }} />
        </span>
      </OwnedPrintings>
      <footer data-buy={canBuy} data-tournament={!!slug && !onPick}>
        <div className="shelf-coverage">
          {ownership && details ? (
            <details>
              <summary>{details} missing from binder</summary>
              <ul>
                {ownership.missing.map(({ name, copies }, i) => (
                  <li key={i}>
                    {copies} × {name}
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <span>{ownership ? "All cards owned" : when}</span>
          )}
        </div>
        {slug && !onPick && (
          <details className="shelf-dots" onPointerDown={(event) => event.stopPropagation()}>
            <summary aria-label={"Menu for " + deck.deckName}>⋮</summary>
            <div className="shelf-dots-menu" role="menu">
              <button type="button" onClick={() => void shareDeck()}>Share</button>
              <button type="button" onClick={() => void renameDeck()}>Rename</button>
              <button type="button" onClick={() => void duplicateDeck()}>Duplicate</button>
              <button type="button" onClick={() => void deleteDeck()}>Delete</button>
              <span>Folder</span>
              {folders.map((folder) => (
                <button type="button" key={folder.id} onClick={() => onAssignFolder?.(folder.id)}>
                  {folder.name}
                </button>
              ))}
              <button type="button" onClick={() => onCreateFolder?.()}>New folder…</button>
              {folderName && (
                <button type="button" onClick={() => onAssignFolder?.(null)}>
                  Remove from folder
                </button>
              )}
              {manageNote && <span>{manageNote}</span>}
            </div>
          </details>
        )}
        {slug && !onPick && <TopDeckButton slug={slug} deck={deck} />}
        {canBuy && (
          <button
            type="button"
            className="shelf-buy"
            aria-label={"Buy missing cards for " + deck.deckName}
            title="Add missing cards in stock to your cart, lowest price first"
            aria-busy={basket.busy === deck.key}
            disabled={!!basket.busy}
            onClick={() => void basket.buy(deck)}
          >
            <svg
              aria-hidden="true"
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M2 4h3l3 12h11l2-8H6M13 2v8m-3-3 3 3 3-3" />
              <circle cx="10" cy="20" r="1" />
              <circle cx="18" cy="20" r="1" />
            </svg>
            {basket.busy === deck.key ? "…" : "Buy"}
          </button>
        )}
        <Link {...deckLink}>
          {onPick ? "Choose deck" : "Open deck"}
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M2 10 10 2M3 2h7v7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </Link>
      </footer>
      {basket.notice?.key === deck.key && !basket.notice.cart && (
        <p className="shelf-buy-note" role="status">
          {basket.notice.message}
        </p>
      )}
    </article>
  );
}
