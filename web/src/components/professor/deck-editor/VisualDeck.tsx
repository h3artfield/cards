"use client";
import type { PracticeHand } from "@/lib/professor-deck-editor/hand-mentor";
import { HandCoach } from "./ReportWatch";

import {
  useSyncExternalStore,
  useEffect,
  useMemo,
  useRef,
  useState,
  useImperativeHandle,
  type Ref,
  type ReactNode,
} from "react";
import { jobsOf, type Piece } from "@/lib/professor-deck-editor/workshop";
import { OracleExplain, OracleHint, OracleReader } from "../OracleExplain";
import { isBasicLandNameV1 } from "@/lib/professor-deck-editor/types-v1";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { DeckEditorState } from "./useDeckEditor";
import { groupLibrary, livePieces, copies, shuffleLibrary, type Group } from "./visual-library";
import "./visual-deck.css";
import { Crest, FanTable, useFanPreview } from "./FanTable";
import { PlayTable } from "./PlayTable";
import "./fan-table.css";
import { lightControls } from "./button-rim";
import { CommanderLandscape } from "./Horizon";
import { ColorBand } from "./ColorBand";
import {CommanderHover} from "./CommanderHover";
import { Ink } from "./Ink";
import "./playmat.css";
import "./landscape.css";

import type { Arrival } from "./ThemePreview";
import type { DeckBridge, StoreTools } from "./DeckBridge";
export type DeckTools = {
  bridge?: DeckBridge;
  store?: StoreTools;
  arrival?: Arrival;
  images?: Record<string, string>;
  addSearch?: ReactNode;
  readout?: ReactNode;
  handRef?: Ref<() => Piece[]>;
  readHand?: Ref<() => PracticeHand | null>;
  planHand?: () => void;
  legalChecked?: boolean;
  inspect?: (key: string) => void;
};
type Analysis = {
  cards: Piece[];
  pins: string[];
  toggle: (name: string) => void;
  map: (name: string) => void;
  swap: (name: string) => void;
  ask: (name: string) => void;
  links: { from: string; to: string; reason: string; strength: number }[];
};
type Hand = {
  revision: number;
  held: Piece[];
  library: Piece[];
  mulligans: number;
  kept: boolean;
  bottom: number[];
};

function subscribeToView(callback: () => void) {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

function useViewSetting(key: string) {
  const [session, setSession] = useState<string>();
  const stored = useSyncExternalStore(
    subscribeToView,
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  function save(value: string) {
    setSession(value);
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Keep this session usable when storage is disabled. */
    }
  }
  return [session ?? stored, save] as const;
}

function Face({
  card,
  oracle,
  url,
  defer,
  onPrintError,
}: {
  card: Piece;
  oracle?: ReactNode;
  url?: string;
  defer?: boolean;
  onPrintError?: (url: string) => void;
}) {
  const fallback = scryfallNamedImageUrl(card.name);
  function retry(el: HTMLImageElement) {
    if (url && el.getAttribute("src") !== fallback) {
      onPrintError?.(url);
      el.src = fallback;
    } else el.hidden = true;
  }
  return (
    <span className="vd-face">
      <span>{card.name}</span>
      {oracle}
      {(!defer || url) && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          key={url || fallback}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          src={url || fallback}
          ref={(el) => {
            // Failed images may have fired their error before hydration.
            if (el?.complete && !el.hidden && el.naturalWidth === 0) retry(el);
          }}
          onError={(e) => retry(e.currentTarget)}
        />
      )}
    </span>
  );
}

export function VisualDeck({
  editor,
  analysis,
  arrival,
  images: baseImages,
  addSearch,
  readout,
  handRef,
  readHand,
  planHand,
  legalChecked,
  inspect,
  bridge,
}: DeckTools & { editor: DeckEditorState; analysis?: Analysis }) {
  const { deck, legality } = editor.payload!;
  const images = arrival ? { ...arrival.images, ...baseImages } : baseImages;
  const incoming = arrival?.revision === deck.revision ? arrival.replaced : {};
  const cards = useMemo(() => livePieces(deck, analysis?.cards), [deck, analysis?.cards]);
  // Give the catalog batch a head start before requesting individual images by name.
  const [allowFallback, enableFallback] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => enableFallback(true), 2400);
    return () => clearTimeout(timer);
  }, []);
  const [rememberedGroup, groupBy] = useViewSetting("professor.group");
  const group: Group =
    rememberedGroup === "Mana value" || rememberedGroup === "All cards" || rememberedGroup === "Role"
      ? rememberedGroup
      : "Type";
  const fileKey = "vd-file:" + deck.deckId;
  const [filed, setFiled] = useState<Record<string, string>>({});
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(fileKey) || "{}") as Record<string, string>;
      setFiled(saved && typeof saved === "object" ? saved : {});
    } catch {
      setFiled({});
    }
  }, [fileKey]);
  function fileUnder(cardKey: string, category: string) {
    const next = { ...filed, [cardKey]: category };
    setFiled(next);
    try {
      localStorage.setItem(fileKey, JSON.stringify(next));
    } catch {
      /* The deck still shows its default category. */
    }
  }
  const [order, saveOrder] = useViewSetting("professor.sort");
  const alpha = order === "name";
  const [query, filter] = useState("");
  const [mode, present] = useViewSetting("professor.display");
  const [copyView, spread] = useViewSetting("professor.copies");
  const layout = mode === "Grid" || mode === "Stacks" ? mode : "Fans";
  const expand = copyView === "expanded";
  const [moreTools, toggleTools] = useState(false);
  const pickedPartner = useRef<string | undefined>(undefined);
  const [traced, trace] = useState("");
  const surface = useFanPreview(analysis?.links);
  const findRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function focusFind(e: KeyboardEvent) {
      if (e.defaultPrevented || e.key !== "/" || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      if (
        !(e.target instanceof HTMLElement) ||
        e.target.closest("input,textarea,select,[contenteditable],dialog") ||
        document.querySelector("dialog[open]") ||
        !findRef.current?.getClientRects().length
      )
        return;
      e.preventDefault();
      findRef.current.focus();
      findRef.current.select();
    }
    document.addEventListener("keydown", focusFind);
    return () => document.removeEventListener("keydown", focusFind);
  }, []);
  useEffect(() => {
    const workshop = surface.current?.closest(".pw");
    if (workshop) return lightControls(workshop);
  }, [surface]);

  const [key, choose] = useState(""),
    dialog = useRef<HTMLDialogElement>(null);
  const [sample, deal] = useState<Hand | null>(null);
  const hand = useMemo(() => {
    if (!sample || sample.revision !== deck.revision) return null;
    const current = new Map(cards.map((c) => [c.key, c]));
    const enrich = (c: Piece) => current.get(c.key) ?? c;
    return { ...sample, held: sample.held.map(enrich), library: sample.library.map(enrich) };
  }, [cards, deck.revision, sample]);
  const total = copies(cards),
    leaders = cards.filter((c) => c.isCommander),
    library = total - leaders.length;
  const groups = useMemo(
    () => groupLibrary(cards, group, alpha, query, jobsOf, (card) => filed[card.key]),
    [cards, group, alpha, query, filed],
  );
  const types = useMemo(() => groupLibrary(cards, "Type", false, "", jobsOf), [cards]);
  function jumpTo(label: string) {
    groupBy("Type");
    filter("");
    requestAnimationFrame(() => document.getElementById("vd-" + label)?.scrollIntoView({ block: "start" }));
  }
  const shown = copies(groups.flatMap(([, rows]) => rows));
  const sequence = groups.flatMap(([, rows]) => rows);
  const position = sequence.findIndex((c) => c.key === key);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const curve = Array<number>(8).fill(0);
  for (const c of cards)
    if (!c.land && !c.isCommander && c.mv != null && Number.isFinite(c.mv))
      curve[Math.min(7, Math.max(0, Math.floor(c.mv)))] += c.quantity;
  const curveTitle =
    "Nonland cards by mana value · " + curve.map((v, i) => (i === 7 ? "7+" : i) + " → " + v).join(" · ");
  function browse(offset: number) {
    if (position < 0 || sequence.length <= 1) return;
    open(sequence[(position + sequence.length + offset) % sequence.length]);
  }
  const active = cards.find((c) => c.key === key);
  const row = deck.cards.find((c) => c.cardKey === key);
  const ambiguous = deck.cards.filter((c) => c.cardKey === key).length > 1;
  const locked = analysis?.pins.includes(active?.name ?? "");
  const partners = new Set(
    analysis?.links.flatMap((l) =>
      l.from === active?.name ? [l.to] : l.to === active?.name ? [l.from] : [],
    ),
  );
  const names = cards.filter((c) => partners.has(c.name));
  const link = active
    ? analysis?.links
        .filter((l) => l.from === active.name || l.to === active.name)
        .sort(
          (a, b) =>
            Number(b.from === traced || b.to === traced) - Number(a.from === traced || a.to === traced) ||
            b.strength - a.strength,
        )[0]
    : undefined;
  const other = names.find((c) => c.name === (link?.from === active?.name ? link?.to : link?.from));
  const reserves = deck.cards.filter((c) => c.board !== "mainboard");
  function place(box: DOMRect) {
    const panel = dialog.current;
    if (!panel) return;
    const width = Math.min(440, window.innerWidth - 24);
    let left = box.right + 12;
    if (left + width > window.innerWidth - 12) left = Math.max(12, box.left - width - 12);
    const top = Math.max(12, Math.min(box.top, window.innerHeight - 160));
    panel.style.width = width + "px";
    panel.style.margin = "0";
    panel.style.position = "fixed";
    panel.style.left = left + "px";
    panel.style.top = top + "px";
  }
  function open(c: Piece, partner = "", box?: DOMRect) {
    trace(partner);
    choose(c.key);
    if (!dialog.current?.open) dialog.current?.showModal();
    if (box) place(box);
    else if (dialog.current) {
      dialog.current.style.position = "fixed";
      dialog.current.style.margin = "0";
      dialog.current.style.left = "max(12px, calc(50vw - 220px))";
      dialog.current.style.top = "12vh";
    }
    if (dialog.current) dialog.current.scrollTop = 0;
  }
  function close() {
    dialog.current?.close();
    choose("");
  }
  function move(cardKey: string, to: "mainboard" | "considering" | "cut") {
    const current = deck.cards.find((c) => c.cardKey === cardKey);
    if (
      current &&
      editor.applyOps([{ op: "moveCard", cardKey, board: to }], {
        undo: [{ op: "moveCard", cardKey, board: current.board }],
        message: current.name + (to === "mainboard" ? " restored." : to === "cut" ? " cut." : " benched."),
      })
    )
      close();
  }
  function quantity(n: number) {
    if (row)
      editor.applyOps([{ op: "setCopies", cardKey: key, copies: n }], {
        undo: [{ op: "setCopies", cardKey: key, copies: row.copies }],
        message: row.name + " × " + n,
      });
  }
  function shuffle(mulligans = 0) {
    const bag = shuffleLibrary(cards);
    const held = bag.splice(0, 7);
    deal({
      revision: deck.revision,
      held,
      library: bag,
      mulligans,
      kept: false,
      bottom: [],
    });
    return held;
  }
  useImperativeHandle(handRef, () => () => shuffle());
  useImperativeHandle(readHand, () => () => hand, [hand]);
  const [failedPrint, failPrint] = useState<string>();
  const modal = cards.filter((c) => c.flexLand && !c.land && !c.isCommander);
  const owe = Math.max(0, (hand?.mulligans ?? 0) - 1);
  function tile(c: Piece, i = 0, single = false, fan = false, stop = true) {
    const pinned = analysis?.pins.includes(c.name);
    const count = single ? 1 : c.quantity;
    return (
      <button
        key={c.key + ":" + i}
        className="vd-tile"
        aria-pressed={bridge?.picking ? bridge.chosen?.includes(c.key) : undefined}
        data-selected={bridge?.chosen?.includes(c.key) || undefined}
        tabIndex={stop ? 0 : -1}
        type="button"
        onPointerDown={(e) => {
          pickedPartner.current = e.currentTarget.dataset.partner;
        }}
        onClick={(e) => {
          if (bridge && (bridge.picking || e.ctrlKey || e.metaKey)) {
            bridge.toggle(c);
            pickedPartner.current = undefined;
            return;
          }
          open(
            c,
            e.currentTarget.dataset.partner ?? (e.detail ? pickedPartner.current : undefined),
            e.currentTarget.getBoundingClientRect(),
          );
          pickedPartner.current = undefined;
        }}
        title={fan || c.isCommander ? undefined : c.name}
        data-card={fan ? c.name : undefined}
        aria-label={
          (bridge?.picking ? "Select " : "Inspect ") +
          c.name +
          (count > 1 ? " × " + count : "") +
          (pinned ? ", protected" : "")
        }
      >
        <span className="vd-paper" data-pinned={pinned || undefined}>
          <Face
            card={c}
            oracle={!fan && !bridge?.picking && <OracleHint slug={deck.storeSlug} name={c.name} oracleId={c.oracleId} />}
            url={images?.[c.name]}
            defer={!!images && !allowFallback}
            onPrintError={c.name === deck.commander.name ? failPrint : undefined}
          />
          {incoming[c.name] && (
            <span className="vd-depart" aria-hidden="true">
              <Face card={{ ...c, name: incoming[c.name] }} url={images?.[incoming[c.name]]} />
            </span>
          )}
          {count > 1 && <b className="vd-count">×{count}</b>}
        </span>
        {fan && !bridge?.picking && <OracleHint slug={deck.storeSlug} name={c.name} oracleId={c.oracleId} />}
        <span className="vd-name">
          {pinned && <em>✦ </em>}
          {c.name}
          {fan && <span aria-hidden="true" className="vd-thread-label" />}
        </span>

        <span className="vd-cost">{c.land ? "Land" : c.mv == null ? "" : "MV " + c.mv}</span>
      </button>
    );
  }
  return (
    <OracleReader>
    <section ref={surface} className="vd" data-layout={layout} aria-label="Live deck">
      <div aria-hidden className="vd-sky" />
      <svg className="vd-lightpath" aria-hidden="true">
        <path />
        <path />
        <g>
          <circle r="7" />
          <path d="M0 -11 2 -2 11 0 2 2 0 11 -2 2 -11 0 -2 -2Z" />
        </g>
      </svg>
      <div className="vd-top">
        <CommanderLandscape
          key={deck.commander.name}
          name={deck.commander.name}
          printing={images?.[deck.commander.name] === failedPrint ? undefined : images?.[deck.commander.name]}
        />
        <ColorBand deck={deck} />
        <CommanderHover slug={bridge?.picking ? undefined : deck.storeSlug} leaders={leaders} images={images} inspect={c=>bridge?.picking ? bridge.toggle(c) : open(c)}>
          {leaders.map((c) => tile(c))}
        </CommanderHover>
        <div className="vd-intro">
          <small>{leaders.length === 1 ? "Commander" : "Commanders"}</small>
          <h3>{leaders.map((c) => c.name).join(" & ")}</h3>
          <div className="vd-facts">
            <strong>{total} / 100</strong> <span className="vd-library-fact">· {library} in library </span>·{" "}
            {copies(cards.filter((c) => c.land && !c.isCommander))} lands
            {modal.length > 0 && " + " + copies(modal) + " modal options"}
            {editor.saving ? (
              " · Saving…"
            ) : legalChecked && total === 100 && legality.commanderLegal ? (
              <span className="vd-legality">Commander legal</span>
            ) : null}
          </div>
          <div className="vd-tools">
            <button
              className="vd-gold"
              type="button"
              disabled={library < 7}
              onClick={() => (hand ? deal(null) : shuffle())}
            >
              <Ink name="Fans" /> {hand ? "Close hand" : "Draw seven"}
            </button>

            <button type="button" disabled={!editor.canUndo || editor.saving} onClick={editor.undo}>
              ↶ Undo
            </button>
            {editor.canRedo && (
              <button type="button" disabled={editor.saving} onClick={editor.redo}>
                Redo ↷
              </button>
            )}
          </div>
          {editor.notice && <div role="status">{editor.notice.message}</div>}
        </div>
        {readout}
        <div className="vd-tally">
          {types.map(([label, rows]) => (
            <button type="button" key={label} onClick={() => jumpTo(label)}>
              <Crest label={label} />
              <b>{copies(rows)}</b>
              {label}
            </button>
          ))}
          {curve.some(Boolean) && (
            <button
              type="button"
              className="vd-curve"
              title={curveTitle}
              aria-label={"Group by mana value. " + curveTitle}
              onClick={() => {
                groupBy("Mana value");
                filter("");
              }}
            >
              <span aria-hidden>
                {curve.map((v, i) => (
                  <i
                    key={i}
                    style={{ height: Math.max(2, (22 * v) / Math.max(...curve)), opacity: v ? 1 : 0.24 }}
                  />
                ))}
              </span>
              Mana curve
            </button>
          )}
        </div>
      </div>
      {bridge?.header}
      {bridge?.selection}
      {!editor.saving &&
        legality.violations.map((v, i) => {
          const bad = cards.find((c) => c.key === v.cardKey || c.name === v.cardName);
          return (
            <div className="vd-issue" key={i}>
              {v.message}{" "}
              {bad && (
                <button type="button" onClick={() => open(bad)}>
                  Inspect {bad.name} →
                </button>
              )}
            </div>
          );
        })}
      {reserves.length > 0 && (
        <details className="vd-reserve">
          <summary>Bench &amp; cuts · {reserves.reduce((n, c) => n + c.copies, 0)} outside the deck</summary>
          <div className="vd-tools">
            {reserves.map((c) => (
              <button
                type="button"
                key={c.cardKey}
                disabled={editor.saving || deck.cards.filter((r) => r.cardKey === c.cardKey).length > 1}
                onClick={() => move(c.cardKey, "mainboard")}
              >
                {c.board === "cut" ? "Cut" : "Bench"} · Restore {c.name} ×{c.copies}
              </button>
            ))}
          </div>
        </details>
      )}
      {hand && (
        <PlayTable
          key={hand.mulligans + ":" + (hand.kept ? "kept" : "open") + ":" + hand.held.map((card) => card.key).join("|")}
          held={hand.held}
          library={hand.library}
          commanders={leaders}
          images={images}
          onClose={() => deal(null)}
          tools={
            <>
              <span>
                {hand.held.filter((c) => c.land).length} lands
                {hand.held.some((c) => c.flexLand && !c.land) &&
                  " + " + hand.held.filter((c) => c.flexLand && !c.land).length + " modal"}
              </span>
              {!hand.kept && (
                <button
                  className="vd-gold"
                  type="button"
                  disabled={hand.bottom.length !== owe}
                  onClick={() =>
                    deal({
                      ...hand,
                      kept: true,
                      library: [...hand.library, ...hand.bottom.map((i) => hand.held[i])],
                      held: hand.held.filter((_, i) => !hand.bottom.includes(i)),
                      bottom: [],
                    })
                  }
                >
                  Keep {7 - owe}
                </button>
              )}
              {!hand.kept && owe < 7 && (
                <button type="button" onClick={() => shuffle(hand.mulligans + 1)}>
                  {hand.mulligans ? "Mulligan to " + (6 - owe) : "Free mulligan"}
                </button>
              )}
              {planHand && <button type="button" onClick={planHand}>Plan this hand</button>}
              <button type="button" onClick={() => shuffle()}>New hand</button>
            </>
          }
        />
      )}
      {hand && <HandCoach first={hand.mulligans===0} held={hand.held} owed={owe} bottom={hand.bottom} kept={hand.kept} library={hand.library}/>}
      {hand && !hand.kept && owe > 0 && (
        <div className="vd-tools">
          <span>Select {owe} to put on the bottom, last selected goes deepest.</span>
          {hand.held.map((card, i) => (
            <button
              type="button"
              key={card.key + i}
              className="vd-bottom"
              aria-pressed={hand.bottom.includes(i)}
              disabled={!hand.bottom.includes(i) && hand.bottom.length === owe}
              onClick={() =>
                deal({
                  ...hand,
                  bottom: hand.bottom.includes(i) ? hand.bottom.filter((j) => j !== i) : [...hand.bottom, i],
                })
              }
            >
              {hand.bottom.includes(i) ? "Bottom ✓ " : "Bottom "}
              {card.name}
            </button>
          ))}
        </div>
      )}

      <div className="vd-controls vd-tools" data-expanded={moreTools}>
        <select
          className="vd-jump"
          aria-label="Jump to card type"
          value=""
          onChange={(e) => jumpTo(e.target.value)}
        >
          <option disabled value="">
            Jump to type
          </option>
          {types.map(([label, rows]) => (
            <option key={label} value={label}>
              {label} · {copies(rows)}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-expanded={moreTools}
          className="vd-options"
          onClick={() => toggleTools(!moreTools)}
        >
          <Ink name="Tune" /> {moreTools ? "Hide options" : layout + " · " + group}
        </button>
        {addSearch && <div className="vd-search">{addSearch}</div>}
        <div className="vd-switch">
          {(["Fans", "Grid", "Stacks"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={layout === mode}
              onClick={() => {
                present(mode);
              }}
            >
              <Ink name={mode} /> {mode}
            </button>
          ))}
        </div>
        <select
          aria-label="Group library by"
          value={group}
          onChange={(e) => groupBy(e.target.value as Group)}
        >
          {["Type", "Mana value", "Role", "All cards"].map((g) => (
            <option key={g} value={g}>
              {g === "Role" ? "By category" : g === "All cards" ? g : "By " + g.toLowerCase()}
            </option>
          ))}
        </select>
        <select
          aria-label="Sort library by"
          value={+alpha}
          onChange={(e) => saveOrder(e.target.value === "1" ? "name" : "mana")}
        >
          <option value="0">Mana ↑</option>
          <option value="1">Name A–Z</option>
        </select>
        <label>
          <input
            type="checkbox"
            checked={expand}
            onChange={(e) => {
              spread(e.target.checked ? "expanded" : "collapsed");
            }}
          />{" "}
          Show copies
        </label>
        <input
          type="search"
          aria-label="Search library"
          placeholder="Find in deck…"
          ref={findRef}
          aria-keyshortcuts="/"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        {query && (
          <button type="button" onClick={() => filter("")}>
            Clear · {shown}/{library}
          </button>
        )}
      </div>
      {group === "Role" && (
        <p>
          Each card appears once under its category. A card with more than one job can be filed under another
          category from its preview.
        </p>
      )}
      {!groups.length && (
        <p>
          {query ? "No matches in the library. Clear the search to see all cards." : "Your library is empty."}
        </p>
      )}
      {layout === "Fans" ? (
        <FanTable groups={groups} tile={tile} expand={expand} />
      ) : (
        <div className={layout === "Stacks" ? "vd-stacks" : "vd-grid"}>
          {groups.map(([label, rows]) => (
            <section key={label} id={"vd-" + label} className="vd-pile">
              <h4>
                {label} <b>{copies(rows)}</b>
              </h4>
              <div>
                {rows.flatMap((c, index) =>
                  expand
                    ? Array.from({ length: c.quantity }, (_, i) => tile(c, index * 1000 + i, true))
                    : [tile(c, index)],
                )}
              </div>
            </section>
          ))}
        </div>
      )}
      <dialog
        className="vd-dialog"
        ref={dialog}
        aria-label="Card details"
        onKeyDown={(e) => {
          if (
            position >= 0 &&
            !e.altKey &&
            !e.ctrlKey &&
            !e.metaKey &&
            !(e.target instanceof HTMLInputElement) &&
            !(e.target instanceof HTMLSelectElement) &&
            ["ArrowLeft", "ArrowRight"].includes(e.key)
          ) {
            e.preventDefault();
            browse(e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
        onTouchStart={(e) => {
          const p = e.touches[0];
          swipe.current =
            p && e.touches.length === 1 && !(e.target as Element).closest("button,a,input,select")
              ? { x: p.clientX, y: p.clientY }
              : null;
        }}
        onTouchCancel={() => {
          swipe.current = null;
        }}
        onTouchEnd={(e) => {
          const p = e.changedTouches[0],
            start = swipe.current;
          swipe.current = null;
          if (!p || !start || e.touches.length) return;
          const dx = p.clientX - start.x;
          if (Math.abs(dx) > 55 && Math.abs(dx) > 2 * Math.abs(p.clientY - start.y)) browse(dx < 0 ? 1 : -1);
        }}
        onClose={() => choose("")}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        {active && position >= 0 && sequence.length > 1 && (
          <div className="vd-reader">
            <button type="button" aria-label="Previous card" onClick={() => browse(-1)}>
              ‹ Previous
            </button>
            <span aria-live="polite" aria-label={active.name}>
              {position + 1} / {sequence.length}
            </span>
            <button type="button" aria-label="Next card" onClick={() => browse(1)}>
              Next ›
            </button>
            <button type="button" className="vd-close" aria-label="Close card details" onClick={close}>
              ×
            </button>
          </div>
        )}
        {active && (
          <div className="vd-detail">
            {(position < 0 || sequence.length <= 1) && (
              <button type="button" className="vd-close" aria-label="Close card details" onClick={close}>
                ×
              </button>
            )}
            <Face card={active} url={images?.[active.name]} oracle={
              <OracleExplain slug={deck.storeSlug} name={active.name} oracleId={active.oracleId} image />
            } />
            <div>
              <small>
                {active.isCommander ? "Command zone" : "Library"} · {active.quantity}× {active.manaCost}
              </small>
              <h3>{active.name}</h3>
              <strong>{active.typeLine}</strong>
              {bridge?.detail(active)}
              <OracleExplain slug={deck.storeSlug} name={active.name} oracleId={active.oracleId} text={active.oracleText} />
              {link && other && (
                <div className="vd-linkpick">
                  <small>Possible interaction</small>
                  <strong>
                    {link.from} → {link.to}
                  </strong>
                  <p>{link.reason}</p>
                  <button type="button" onClick={() => open(other, active.name)}>
                    Inspect {other.name} ↗
                  </button>
                </div>
              )}
              {jobsOf(active).length > 0 && <p>{jobsOf(active).join(" · ")}</p>}
              {jobsOf(active).length > 1 && (
                <label>
                  Category
                  <select
                    value={filed[active.key] || jobsOf(active)[0]}
                    onChange={(event) => fileUnder(active.key, event.target.value)}
                  >
                    {jobsOf(active).map((category) => (
                      <option key={category} value={category}>{category}</option>
                    ))}
                  </select>
                </label>
              )}
              {row?.professor?.whyInThisDeck && <p>{row.professor.whyInThisDeck}</p>}
              {locked && <p>Protected from suggested cuts. You can still bench or cut this card yourself.</p>}
              {row?.markerIds.includes("build-around") && <small>Saved build-around</small>}
              {ambiguous && (
                <p role="alert">
                  Duplicate entries share an edit key. Combine the rows before editing this card.
                </p>
              )}
              {row && !ambiguous && !active.isCommander && (
                <div className="vd-tools">
                  {analysis && total === 100 && active.quantity === 1 && !locked && (
                    <button
                      type="button"
                      className="vd-gold"
                      onClick={() => {
                        close();
                        analysis.swap(active.name);
                      }}
                    >
                      Find swaps
                    </button>
                  )}
                  {analysis && (
                    <button type="button" aria-pressed={locked} onClick={() => analysis.toggle(active.name)}>
                      {locked ? "Unpin" : "Protect"} from suggested cuts
                    </button>
                  )}
                  {inspect && (
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        inspect(key);
                      }}
                    >
                      Printing &amp; more
                    </button>
                  )}
                  {(row.isBasicLand || isBasicLandNameV1(row.name)) && (
                    <>
                      <button
                        type="button"
                        disabled={editor.saving || row.copies <= 1}
                        onClick={() => quantity(row.copies - 1)}
                      >
                        − 1 copy
                      </button>
                      <button
                        type="button"
                        disabled={editor.saving || row.copies >= 99}
                        onClick={() => quantity(row.copies + 1)}
                      >
                        ＋ 1 copy
                      </button>
                    </>
                  )}
                  <button type="button" disabled={editor.saving} onClick={() => move(key, "considering")}>
                    Bench{row.copies > 1 ? " all " + row.copies : ""}
                  </button>
                  <button type="button" disabled={editor.saving} onClick={() => move(key, "cut")}>
                    Cut{row.copies > 1 ? " all " + row.copies : ""}
                  </button>
                </div>
              )}
              {analysis && (
                <div className="vd-tools">
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      analysis.map(active.name);
                    }}
                  >
                    See on map ↗
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      analysis.ask(active.name);
                    }}
                  >
                    Ask about deck fit
                  </button>
                </div>
              )}
              {names.length > 0 && (
                <>
                  <small>Explore linked cards · {names.length}</small>
                  <div className="vd-tools">
                    {names.map((c) => (
                      <button type="button" key={c.key} onClick={() => open(c, active.name)}>
                        {c.name}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </dialog>
    </section>
    </OracleReader>
  );
}
