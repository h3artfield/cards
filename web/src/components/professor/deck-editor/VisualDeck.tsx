"use client";
import type { PracticeHand } from "@/lib/professor-deck-editor/hand-mentor";

import {
  useCallback,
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
import { OracleExplain, OracleReader } from "../OracleExplain";
import {
  isAllowedSinglesParentOrigin,
  isEmbeddedSinglesFrame,
  postToSinglesParent,
  TGL_SINGLES_SOURCE,
  type TglSinglesInboundMessage,
} from "@/lib/store-inventory/singles-embed-bridge";
import { deckMarkerIdV1, isBasicLandNameV1 } from "@/lib/professor-deck-editor/types-v1";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { DeckEditorState } from "./useDeckEditor";
import {
  groupLibrary,
  livePieces,
  copies,
  shuffleLibrary,
  fullDeckList,
  cardTypes,
  cardSubtypes,
  type LibrarySort,
} from "./visual-library";
import { registerVisualExtraPile, registerVisualFileGroup, registerVisualUnfileGroup } from "./visual-file-group";
import { MarkerChips, MarkerLegendV1 } from "./MarkerChips";
import { CardMarkerMenu } from "./CardMarkerMenu";
import { usePrintingArtists } from "./usePrintingArtists";
import { UNKNOWN_ARTIST } from "@/lib/deck-builder/artist-credit";
import { PrintingPicker } from "./PrintingPicker";
import { DeckChangeLogV1 } from "./DeckChangeLogV1";
import { DeckTokensStrip } from "./DeckTokensStrip";
import { useDeckCardChrome } from "./deck-spotlight-v1";
import { usePlayerWorkspace } from "@/hooks/usePlayerWorkspace";
import type { DeckArrangement } from "@/lib/professor-deck-editor/arrangement";
import { inOrder, pileId, readArrangement, reposition } from "./pile-order";
import { CardGrabProviderV1, useCardGrabV1 } from "./card-grab-v1";
import { useDeckSynergy } from "./useDeckSynergy";
import { planMarkerCreateV1 } from "./marker-create-v1";
import type { DeckEditorCard } from "./types";
import type { DeckMarkerV1 } from "@/lib/professor-deck-editor/types-v1";
import type { DeckTokensV1 } from "@/lib/deck-tokens/deck-tokens-v1";
import type { SynergyKindV1 } from "@/lib/professor-deck-editor/synergy-v1";
import type { ComponentProps, MouseEvent as ReactMouseEvent } from "react";
import "./visual-deck.css";
import { Crest, FanTable, useFanPreview } from "./FanTable";
import { PlayTable } from "./PlayTable";
import "./fan-table.css";
import { lightControls } from "./button-rim";
import { CommanderLandscape } from "./Horizon";
import { ManaTuning } from "./ManaTuning";
import { ColorBand } from "./ColorBand";
import {CommanderHover} from "./CommanderHover";
import { Ink } from "./Ink";
import "./playmat.css";
import "./landscape.css";
import "./deck-arrange.css";

import type { Arrival } from "./ThemePreview";
import type { DeckBridge, StoreTools } from "./DeckBridge";
export type DeckTools = {
  bridge?: DeckBridge;
  store?: StoreTools;
  arrival?: Arrival;
  images?: Record<string, string>;
  addSearch?: ReactNode;
  readout?: ReactNode;
  fitSummary?: import("@/lib/professor-deck-editor/deck-fit").DeckFit|null;
  onFit?:()=>void;
  ask?: ReactNode;
  handRef?: Ref<() => Piece[]>;
  readHand?: Ref<() => PracticeHand | null>;
  legalChecked?: boolean;
  inspect?: (key: string) => void;
  onRegrade?: () => void;
};

const SYNERGY_COPY: Record<SynergyKindV1, string> = {
  combo: "Combos with",
  package: "Built to work with",
  role: "Does a similar job to",
};
type Analysis = {
  cards: Piece[];
  pins: string[];
  toggle: (name: string) => void;
  map: (name: string) => void;
  swap: (name: string) => void;
  ask: (name: string) => void;
  manaFix?:import("@/lib/professor-deck-editor/workshop").Plan;
  reviewMana?:()=>void;
  askMana?: (question:string)=>void;
  links: { from: string; to: string; reason: string; strength: number }[];
};
type Hand = {
  dealId: number;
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
  return [stored] as const;
}

function useLegacyPiles<T>(key: string) {
  const [raw] = useViewSetting(key);
  const value = useMemo<Record<string, T>>(() => {
    try {
      const data = JSON.parse(raw || "{}");
      if (data && typeof data === "object" && !Array.isArray(data)) return data;
    } catch { /* Ignore invalid saved placements. */ }
    return {};
  }, [raw]);
  return value;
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

function DeckBinderDrawer({
  mobileActions,
  header,
  tokens,
  slug,
  deckId,
  error,
}: {
  mobileActions: ReactNode;
  header?: ReactNode;
  tokens?: DeckTokensV1 | null;
  slug: string;
  deckId: string;
  error?: ReactNode;
}) {
  const [binderOpen, setBinderOpen] = useState(false);
  const [tokensOpen, setTokensOpen] = useState(false);
  const [errorOpen, setErrorOpen] = useState(false);
  const hasTokens = Boolean(tokens && (tokens.tokens.length > 0 || tokens.emblems.length > 0));
  if (!header && !hasTokens && !error) return <div className="vd-mobile-only vd-binder-strip">{mobileActions}</div>;
  return (
    <div className="vd-binder">
      <div className="vd-binder-strip">
        {mobileActions}
        {header ? (
          <button
            type="button"
            className="vd-binder-tab"
            aria-expanded={binderOpen}
            onClick={() => setBinderOpen((current) => !current)}
          >
            Binder <span aria-hidden="true">{binderOpen ? "▴" : "▾"}</span>
          </button>
        ) : null}
        {hasTokens ? (
          <button
            type="button"
            className="vd-binder-tab"
            aria-expanded={tokensOpen}
            onClick={() => setTokensOpen((current) => !current)}
          >
            Add token <span aria-hidden="true">{tokensOpen ? "▴" : "▾"}</span>
          </button>
        ) : null}
        {error ? (
          <button
            type="button"
            className="vd-binder-tab vd-binder-tab--error"
            aria-expanded={errorOpen}
            onClick={() => setErrorOpen((current) => !current)}
          >
            Error <span aria-hidden="true">{errorOpen ? "▴" : "▾"}</span>
          </button>
        ) : null}
      </div>
      <div className="vd-binder-drawer" data-open={binderOpen || undefined} inert={!binderOpen || undefined}>
        <div>{header}</div>
      </div>
      {hasTokens && tokens ? (
        <div className="vd-binder-drawer" data-open={tokensOpen || undefined} inert={!tokensOpen || undefined}>
          <div className="vd-tokens">
            <DeckTokensStrip tokens={tokens} slug={slug} deckId={deckId} binder listOnly />
          </div>
        </div>
      ) : null}
      {error ? (
        <div className="vd-binder-drawer" data-open={errorOpen || undefined} inert={!errorOpen || undefined}>
          <div>{error}</div>
        </div>
      ) : null}
    </div>
  );
}

export function VisualDeck({
  editor,
  analysis,
  arrival,
  images: baseImages,
  addSearch,
  readout,fitSummary,onFit,
  ask,
  handRef,
  readHand,
  legalChecked,
  bridge,
  store,
  onRegrade,
}: DeckTools & { editor: DeckEditorState; analysis?: Analysis }) {
  const payload = editor.payload!;
  const { deck, legality } = payload;
  const handBuilt = deck.buildId == null;
  const rowsByKey = useMemo(() => new Map(deck.cards.map((card) => [card.cardKey, card])), [deck.cards]);
  const grab = useCardGrabV1();
  const synergy = useDeckSynergy({
    slug: deck.storeSlug,
    buildId: deck.buildId ?? undefined,
    deckId: deck.deckId,
    revision: deck.revision,
  });
  const images = arrival ? { ...arrival.images, ...baseImages } : baseImages;
  const incoming = arrival?.revision === deck.revision ? arrival.replaced : {};
  const cards = useMemo(() => livePieces(deck, analysis?.cards), [deck, analysis?.cards]);
  // Give the catalog batch a head start before requesting individual images by name.
  const [allowFallback, enableFallback] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => enableFallback(true), 2400);
    return () => clearTimeout(timer);
  }, []);
  const {values:views,put:saveView}=usePlayerWorkspace(deck.storeSlug,undefined,deck.customerId);
  const rememberedGroup=views.group;
  const defaultGroup: DeckArrangement["group"] =
    rememberedGroup === "Mana value" ||
    rememberedGroup === "All cards" ||
    rememberedGroup === "Type and Tag" ||
    rememberedGroup === "Artist" ||
    rememberedGroup === "Subtype" ||
    rememberedGroup === "Role"
      ? rememberedGroup === "Role"
        ? "Type and Tag"
        : rememberedGroup
      : "Type";
  const legacyFiled = useLegacyPiles<string>("vd-file:" + deck.deckId);
  const legacyTypes = useLegacyPiles<string[]>("vd-types:" + deck.deckId);
  const filed = deck.arrangement?.filed ?? legacyFiled;
  const extraTypes = deck.arrangement?.extraTypes ?? legacyTypes;
  function setExtraTypes(next: Record<string, string[]>) {
    saveLayout({extraTypes: next});
  }
  const [tagDraft, setTagDraft] = useState("");
  const [tagOpen, setTagOpen] = useState(false);
  const [tagPick, setTagPick] = useState<"copy" | "move" | null>(null);
  function fileUnder(cardKey: string, category: string) {
    const next = { ...filed, [cardKey]: category };
    saveLayout({filed: next});
  }
  const order=views.sort;
  const legacyKey = "vd-order:" + JSON.stringify([deck.storeSlug, deck.customerId, deck.deckId]);
  const [legacyRaw] = useViewSetting(legacyKey);
  const legacy = useMemo(() => readArrangement(legacyRaw), [legacyRaw]);
  const arrangement = deck.arrangement ?? legacy;
  const group = deck.arrangement?.group ?? defaultGroup;
  const sort: LibrarySort = deck.arrangement?.base ?? (legacy?.active ? legacy.base :
    order === "name" || order === "1" ? "name" : order === "type" || order === "color" || order === "artist" ? order : "mana");
  const layoutForSave = useMemo<DeckArrangement>(() => ({
    version: (deck.arrangement?.version ?? 0) + 1, active: arrangement?.active ?? false,
    base: sort, group, piles: arrangement?.piles ?? {}, extraTypes, filed,
  }), [deck.arrangement, arrangement, sort, group, extraTypes, filed]);
  function saveLayout(change: Partial<Omit<DeckArrangement, "version">>) {
    return editor.applyOps([{op: "setArrangement", layout: {...layoutForSave, ...change}}]);
  }
  function groupBy(next: DeckArrangement["group"]) {
    if (next === group) return;
    if (arrangement) saveLayout({group: next});
    else saveView("group",next);
  }
  // Import the old account-scoped preference once, only for a deck without a server layout.
  const attemptedImport = useRef<string | null>(null);
  const apply = editor.applyOps;
  useEffect(() => {
    if ((!legacy && !Object.keys(legacyFiled).length && !Object.keys(legacyTypes).length) ||
        deck.arrangement || attemptedImport.current === legacyKey) return;
    attemptedImport.current = legacyKey;
    apply([{op: "setArrangement", layout: layoutForSave}]);
  }, [legacy, legacyKey, legacyFiled, legacyTypes, deck.arrangement, layoutForSave, apply]);
  const alpha = sort === "name";
  const [query, filter] = useState("");
  const mode=views.display,copyView=views.copies;
  const layout = mode === "Grid" || mode === "Stacks" || mode === "List" ? mode : "Fans";
  const [facets, setFacets] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const logRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(logOpen)logRef.current?.focus()},[logOpen]);
  const [copied, setCopied] = useState("");
  const [listDraft, setListDraft] = useState("");
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [confirmRevert, setConfirmRevert] = useState(false);
  const [printingOpen, setPrintingOpen] = useState(false);
  const expand = copyView === "expanded";
  const [showMana,setShowMana]=useState(false);
  const [editing, setEditing] = useState(false);
  const [moved, setMoved] = useState<Set<string>>(new Set());
  const placement = useCallback((card: DeckEditorCard) =>
    JSON.stringify([card.board, card.markerIds ?? [], extraTypes[card.cardKey] ?? []]), [extraTypes]);
  const [initial, setInitial] = useState(new Map<string, string>());
  const toggleEditing = useCallback(() => {
    setMoved(new Set());
    setInitial(editing ? new Map() : new Map(deck.cards.map(card => [card.cardKey, placement(card)])));
    setEditing(!editing);
  }, [deck.cards, editing, placement]);
  function changed(card?: DeckEditorCard) {
    return editing && !!card && (moved.has(card.cardKey) ||
      (initial.has(card.cardKey) && initial.get(card.cardKey) !== placement(card)));
  }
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
        !surface.current?.getClientRects().length
      )
        return;
      e.preventDefault();
      if (!editing && !findRef.current?.getClientRects().length) toggleEditing();
      requestAnimationFrame(()=>{findRef.current?.focus();findRef.current?.select()});
    }
    document.addEventListener("keydown", focusFind);
    return () => document.removeEventListener("keydown", focusFind);
  }, [editing, surface, toggleEditing]);
  useEffect(() => {
    const workshop = surface.current?.closest(".pw");
    if (workshop) return lightControls(workshop);
  }, [surface]);

  const [key, choose] = useState(""),
    dialog = useRef<HTMLDialogElement>(null);
  const [sample, deal] = useState<Hand | null>(null);
  const dealNumber=useRef(0);
  const hand = useMemo(() => {
    if (!sample || sample.revision !== deck.revision) return null;
    const current = new Map(cards.map((c) => [c.key, c]));
    const enrich = (c: Piece) => current.get(c.key) ?? c;
    return { ...sample, held: sample.held.map(enrich), library: sample.library.map(enrich) };
  }, [cards, deck.revision, sample]);
  const total = copies(cards),
    leaders = cards.filter((c) => c.isCommander),
    library = total - leaders.length;
  const visible = useMemo(() => {
    if (!facets.length) return cards;
    return cards.filter((card) => {
      if (card.isCommander) return true;
      const row = rowsByKey.get(card.key);
      if (!row) return false;
      const ids = new Set([...(row.derivedMarkers ?? []).map((marker) => marker.id), ...(row.markerIds ?? [])]);
      return facets.some((facet) => ids.has(facet));
    });
  }, [cards, facets, rowsByKey]);
  const markerLabels = useMemo(
    () => new Map((deck.markers ?? []).map((marker) => [marker.id, marker.label])),
    [deck.markers],
  );
  const tagsOf = useCallback((card: Piece) => {
    const row = rowsByKey.get(card.key);
    return (row?.markerIds ?? []).map((id) => markerLabels.get(id)).filter((label): label is string => Boolean(label));
  }, [rowsByKey, markerLabels]);
  const credits = usePrintingArtists(deck, images);
  const extras = useMemo(() => ({
    artists: credits.artists,
    tagsOf,
    extraTypes: (card: Piece) => extraTypes[card.key] ?? [],
    tagOrder: (deck.markers ?? []).map((marker) => marker.label),
  }), [credits.artists, tagsOf, extraTypes, deck.markers]);
  const sortedGroups = useMemo(
    () => groupLibrary(visible, group, alpha, query, jobsOf, (card) => filed[card.key], sort, extras),
    [visible, group, alpha, query, filed, sort, extras],
  );
  const groups = useMemo(() => arrangement?.active
    ? sortedGroups.map(([label, rows]): [string, Piece[]] =>
        [label, inOrder(rows, arrangement.piles[pileId(group, label)])])
    : sortedGroups, [sortedGroups, group, arrangement]);
  function reorder(label: string, source: string, target: string) {
    const id = pileId(group, label);
    const shown = groups.find(([name]) => name === label)?.[1] ?? [];
    const full = !query && !facets.length ? shown :
      inOrder(groupLibrary(cards, group, alpha, "", jobsOf, card => filed[card.key], sort, extras)
        .find(([name]) => name === label)?.[1] ?? [], arrangement?.active ? arrangement.piles[id] : undefined);
    const keys = reposition(full.map(c => c.key), shown.map(c => c.key), source, target);
    if (!keys) return;
    if (!saveLayout({ active: true, piles: { ...arrangement?.piles, [id]: keys } })) return;
    setMoved(previous => new Set(previous).add(source));
  }
  const types = useMemo(
    () => groupLibrary(cards, "Type", false, "", jobsOf, undefined, undefined, extras),
    [cards, extras],
  );
  function jumpTo(label: string) {
    groupBy("Type");
    filter("");
    requestAnimationFrame(() => document.getElementById("vd-" + label)?.scrollIntoView({ block: "start" }));
  }
  const shownCards = [...new Map(groups.flatMap(([, rows]) => rows).map((card) => [card.key, card])).values()];
  const shown = copies(shownCards);
  const sequence = shownCards;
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
  const bench = reserves.filter((c) => c.board === "considering");
  const cutCards = reserves.filter((c) => c.board === "cut");
  const markerFacets = payload.markerFacets ?? [];
  const synergyLinks = key ? (synergy.synergy?.linksByCardKey[key] ?? null) : null;
  const embedSlice = useRef<{ top: number; height: number } | null>(null);
  function centerCard() {
    const panel = dialog.current;
    if (!panel) return;
    const slice = embedSlice.current;
    const viewport = window.visualViewport;
    const frameWidth = viewport?.width ?? window.innerWidth;
    const frameTop = slice ? slice.top : (viewport?.offsetTop ?? 0);
    const frameLeft = slice ? 0 : (viewport?.offsetLeft ?? 0);
    const frameHeight = slice ? slice.height : (viewport?.height ?? window.innerHeight);
    const width = Math.min(940, Math.max(280, frameWidth - 24));
    // A card's rules text, stock and links can change after the image loads.
    // Keep the navigation anchored to the viewport, independent of that content.
    const height = Math.min(984, Math.max(240, frameHeight - 24));
    panel.style.position = "fixed";
    panel.style.margin = "0";
    panel.style.width = width + "px";
    panel.style.maxWidth = width + "px";
    panel.style.height = height + "px";
    panel.style.maxHeight = height + "px";
    panel.style.left = frameLeft + Math.max(12, (frameWidth - width) / 2) + "px";
    panel.style.top = frameTop + Math.max(12, (frameHeight - height) / 2) + "px";
  }
  function open(c: Piece, partner = "") {
    trace(partner);
    choose(c.key);
    if (!dialog.current?.open) dialog.current?.showModal();
    centerCard();
    if (dialog.current) {
      dialog.current.scrollTop = 0;
      dialog.current.querySelector(".vd-detail")?.scrollTo(0, 0);
    }
    setPrintingOpen(false);
    synergy.enable();
  }
  function inspectPartner(event: ReactMouseEvent<HTMLButtonElement>) {
    const partner = cards.find(card => card.key === event.currentTarget.value);
    if (partner && active) open(partner, active.name);
  }
  function close() {
    dialog.current?.close();
    choose("");
  }
  useEffect(() => {
    const viewport = window.visualViewport;
    const resize = () => { if (dialog.current?.open) centerCard(); };
    window.addEventListener("resize", resize);
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    return () => {
      window.removeEventListener("resize", resize);
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
    };
  }, []);
  useEffect(() => {
    if (!isEmbeddedSinglesFrame()) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !isAllowedSinglesParentOrigin(event.origin)) return;
      const message = event.data as TglSinglesInboundMessage | null;
      if (!message || message.source !== TGL_SINGLES_SOURCE || message.type !== "viewport") return;
      if (!Number.isFinite(message.top) || !Number.isFinite(message.height) || message.height < 120) return;
      embedSlice.current = { top: message.top, height: message.height };
      if (surface.current) {
        surface.current.dataset.viewTop = String(message.top);
        surface.current.dataset.viewHeight = String(message.height);
        // The report shares this workshop with the deck. The store scrolls
        // outside the iframe, so fixed dialogs need the visible slice too.
        const workshop = surface.current.closest<HTMLElement>(".pw");
        workshop?.style.setProperty("--deck-view-top", Math.max(0, message.top) + "px");
        workshop?.style.setProperty("--deck-view-height", message.height + "px");
      }
      if (dialog.current?.open) centerCard();
    };
    window.addEventListener("message", onMessage);
    postToSinglesParent({ source: TGL_SINGLES_SOURCE, type: "ready" });
    return () => window.removeEventListener("message", onMessage);
  }, [surface]);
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
  async function copyList() {
    const text = fullDeckList(deck);
    try {
      await navigator.clipboard.writeText(text);
      setListDraft("");
      setCopied("Copied");
    } catch {
      setListDraft(text);
      setCopied("Select and copy");
    }
    window.setTimeout(() => setCopied(""), 2400);
  }
  function toggleMarker(card: DeckEditorCard, markerId: string, assign: boolean) {
    editor.applyOps(
      [
        assign
          ? { op: "assignMarker", cardKey: card.cardKey, markerId }
          : { op: "unassignMarker", cardKey: card.cardKey, markerId },
      ],
      {
        undo: [
          assign
            ? { op: "unassignMarker", cardKey: card.cardKey, markerId }
            : { op: "assignMarker", cardKey: card.cardKey, markerId },
        ],
      },
    );
  }
  function createAndAssign(card: DeckEditorCard, label: string, scope: "deck" | "global", matchAcrossScopes = false) {
    const plan = planMarkerCreateV1({
      label,
      scope,
      cardKey: card.cardKey,
      cardMarkerIds: card.markerIds ?? [],
      matchAcrossScopes,
      markers: deck.markers ?? [],
    });
    if (!plan.ops.length) return;
    editor.applyOps(plan.ops, { undo: plan.undo, message: card.name + " tagged “" + plan.label + "”." });
  }
  function addTag(label: string) {
    const name = label.trim();
    if (!name) return;
    const existing = (deck.markers ?? []).find((marker) => marker.label.toLowerCase() === name.toLowerCase());
    if (existing) {
      setTagDraft("");
      setTagOpen(false);
      return;
    }
    editor.applyOps([{ op: "createMarker", label: name, scope: "deck" }], {
      undo: [{ op: "deleteMarker", markerId: deckMarkerIdV1(name, "deck") }],
      message: "Tag “" + name + "” added.",
    });
    setTagDraft("");
    setTagOpen(false);
  }
  function printedPiles(piece: Piece) {
    if (group === "Subtype") return cardSubtypes(piece).length ? cardSubtypes(piece) : cardTypes(piece);
    return cardTypes(piece);
  }
  function isExtraPile(card: DeckEditorCard, label: string) {
    const marker = (deck.markers ?? []).find((item) => item.label === label);
    if (marker && group === "Type and Tag" && (card.markerIds ?? []).includes(marker.id)) return true;
    const extras = extraTypes[card.cardKey] ?? [];
    if (!extras.includes(label)) return false;
    const piece = cards.find((item) => item.key === card.cardKey);
    return !piece || !printedPiles(piece).includes(label);
  }
  function unfileFromPile(card: DeckEditorCard, label: string) {
    const marker = (deck.markers ?? []).find((item) => item.label === label);
    if (marker && group === "Type and Tag" && (card.markerIds ?? []).includes(marker.id)) {
      toggleMarker(card, marker.id, false);
      return true;
    }
    if (!isExtraPile(card, label)) return false;
    const nextLabels = (extraTypes[card.cardKey] ?? []).filter((item) => item !== label);
    const next = { ...extraTypes, [card.cardKey]: nextLabels };
    if (!nextLabels.length) delete next[card.cardKey];
    setExtraTypes(next);
    return true;
  }
  function fileOntoGroup(card: DeckEditorCard, label: string) {
    const marker = (deck.markers ?? []).find((item) => item.label === label);
    if (marker) {
      if (!(card.markerIds ?? []).includes(marker.id)) toggleMarker(card, marker.id, true);
      return;
    }
    if (group !== "Type" && group !== "Type and Tag" && group !== "Subtype") return;
    const piece = cards.find((item) => item.key === card.cardKey);
    if (piece && printedPiles(piece).includes(label)) {
      if ((extraTypes[card.cardKey] ?? []).length) {
        const next = { ...extraTypes };
        delete next[card.cardKey];
        setExtraTypes(next);
      }
      return;
    }
    const next = { ...extraTypes, [card.cardKey]: [...new Set([...(extraTypes[card.cardKey] ?? []), label])] };
    setExtraTypes(next);
  }
  function copyToTag(card: DeckEditorCard, markerId: string) {
    if (!(card.markerIds ?? []).includes(markerId)) toggleMarker(card, markerId, true);
    setTagPick(null);
  }
  function moveToTag(card: DeckEditorCard, markerId: string) {
    const ops = [
      ...(card.markerIds ?? [])
        .filter((id) => id !== markerId)
        .map((id) => ({ op: "unassignMarker" as const, cardKey: card.cardKey, markerId: id })),
      ...((card.markerIds ?? []).includes(markerId)
        ? []
        : [{ op: "assignMarker" as const, cardKey: card.cardKey, markerId }]),
    ];
    if (ops.length) {
      editor.applyOps(ops, {
        undo: [
          ...(card.markerIds ?? []).map((id) => ({ op: "assignMarker" as const, cardKey: card.cardKey, markerId: id })),
          ...((card.markerIds ?? []).includes(markerId)
            ? []
            : [{ op: "unassignMarker" as const, cardKey: card.cardKey, markerId }]),
        ],
        message: card.name + " moved to tag.",
      });
    }
    setTagPick(null);
  }
  useEffect(() => {
    registerVisualFileGroup(fileOntoGroup);
    registerVisualUnfileGroup(unfileFromPile);
    registerVisualExtraPile(isExtraPile);
    return () => {
      registerVisualFileGroup(null);
      registerVisualUnfileGroup(null);
      registerVisualExtraPile(null);
    };
  });
  function makeCommander(card: DeckEditorCard) {
    if (!card.oracleId) return;
    editor.applyOps(
      [
        {
          op: "setCommander",
          oracleId: card.oracleId,
          name: card.name,
          colorIdentity: [...(card.display?.colorIdentity ?? [])],
        },
      ],
      {
        undo: [
          {
            op: "setCommander",
            oracleId: deck.commander.oracleId,
            name: deck.commander.name,
            colorIdentity: [...(deck.commander.colorIdentity ?? [])],
          },
        ],
        message: card.name + " is now the commander — " + deck.commander.name + " moved into the deck.",
      },
    );
    close();
  }
  function removeAdded(card: DeckEditorCard) {
    editor.applyOps([{ op: "removeCard", cardKey: card.cardKey }], {
      undo: [
        {
          op: "addCard",
          oracleId: card.oracleId,
          name: card.name,
          board: card.board,
          copies: card.copies,
          isLand: card.isLand,
        },
      ],
      message: card.name + " removed.",
    });
    close();
  }
  useEffect(() => {
    if (!confirmRevert) return;
    const timer = window.setTimeout(() => setConfirmRevert(false), 5000);
    return () => window.clearTimeout(timer);
  }, [confirmRevert]);
  function shuffle(mulligans = 0) {
    const bag = shuffleLibrary(cards);
    dealNumber.current++;
    const held = bag.splice(0, 7);
    deal({
      dealId:dealNumber.current,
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

  const [failedPrint, failPrint] = useState<string>();
  const modal = cards.filter((c) => c.flexLand && !c.land && !c.isCommander);

  function tile(c: Piece, i = 0, single = false, fan = false, stop = true, pile?: string) {
    const rowCard = rowsByKey.get(c.key);
    return (
      <VisualTile
        key={c.key + ":" + i + ":" + (pile ?? "")}
        card={c}
        alsoHere={Boolean(pile && rowCard && isExtraPile(rowCard, pile))}
        index={i}
        single={single}
        fan={fan}
        stop={stop}
        row={rowCard}
        markers={deck.markers ?? []}
        handBuilt={handBuilt}
        pinned={!!analysis?.pins.includes(c.name)}
        picking={!!bridge?.picking}
        selected={!!bridge?.chosen?.includes(c.key)}
        moved={changed(rowCard)}
        reorder={editing && pile ? reorder : undefined}
        image={images?.[c.name]}
        incoming={incoming[c.name]}
        incomingImage={incoming[c.name] ? images?.[incoming[c.name]] : undefined}
        defer={!!images && !allowFallback}
        commander={c.name === deck.commander.name}
        onPrintError={failPrint}
        onPointerPartner={(partner) => {
          pickedPartner.current = partner;
        }}
        onOpen={(partner, detail) => {
          open(c, partner ?? (detail ? pickedPartner.current : undefined));
          pickedPartner.current = undefined;
        }}
        onPick={(event) => {
          if (bridge && (bridge.picking || event.ctrlKey || event.metaKey)) {
            bridge.toggle(c);
            pickedPartner.current = undefined;
            return true;
          }
          return false;
        }}
      />
    );
  }
  const view = (
    <OracleReader>
    <section ref={surface} className="vd" data-editing={editing} data-layout={layout} aria-label="Live deck">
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
        <ColorBand deck={deck} cards={cards} expanded={showMana} toggle={()=>setShowMana(v=>!v)} />
        <CommanderHover leaders={leaders} images={images} inspect={c=>bridge?.picking ? bridge.toggle(c) : open(c)}>
          {leaders.map((c) => tile(c))}
        </CommanderHover>
        <div className="vd-intro">
          <span className="sr-only">{leaders.length === 1 ? "Commander" : "Commanders"}</span>
          <div className="vd-mobile-only vd-deck-title">{deck.deckName || "Untitled deck"}</div>
          <h3>{leaders.map((c) => c.name).join(" & ")}</h3>
          <label className="vd-rename">
            <span>Deck name</span>
            <input
              value={nameDraft ?? deck.deckName}
              maxLength={120}
              placeholder="Name this deck…"
              onChange={(event) => setNameDraft(event.target.value)}
              onBlur={() => {
                const next = (nameDraft ?? "").trim();
                setNameDraft(null);
                if (next && next !== deck.deckName) editor.applyOps([{ op: "renameDeck", deckName: next }]);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") {
                  setNameDraft(null);
                  event.currentTarget.blur();
                }
              }}
            />
          </label>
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
            <button type="button" className="vd-edit-wide" aria-expanded={editing}
              onClick={toggleEditing}>{editing?"Done":query||facets.length?"Edit · filtered":"Edit deck"}</button>
            {fitSummary&&<button type="button" className="vd-fit" onClick={onFit} disabled={!onFit}
              title={fitSummary.label==="Play to win"?"Theme scoring is off":fitSummary.score==null?"Choose a theme in the report":fitSummary.label+" · "+fitSummary.direct+" of "+fitSummary.total+" direct matches"}>
              Fit Check <strong>{fitSummary.label==="Play to win"?"Off":fitSummary.score==null?(fitSummary.confirmed?"—":""):"· "+fitSummary.score+"/100"}</strong>{onFit&&<span aria-hidden> ↗</span>}
            </button>}

            <button type="button" onClick={() => void copyList()}>
              {copied || "Copy list"}
            </button>
            {(editor.canUndo || editor.canRedo) && <><button
              className="vd-history"
              type="button"
              disabled={!editor.canUndo || editor.saving}
              onClick={editor.undo}
            >
              Undo
            </button>
            <button
              className="vd-history"
              type="button"
              disabled={!editor.canRedo || editor.saving}
              onClick={editor.redo}
            >
              Redo
            </button></>}
            <button type="button" aria-pressed={logOpen} onClick={() => setLogOpen(!logOpen)}>
              Change log
            </button>
          </div>
          {editor.notice && <div role="status">{editor.notice.message}</div>}
          {listDraft && (
            <label className="vd-copyfall">
              Select and copy the list
              <textarea readOnly value={listDraft} rows={8} onFocus={(event) => event.currentTarget.select()} />
            </label>
          )}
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
      <DeckBinderDrawer
        mobileActions={<>
          <button type="button" className="vd-mobile-only vd-quick-draw" disabled={library<7}
            onClick={()=>{setEditing(false); if (hand) deal(null); else shuffle();}}>{hand?"Close hand":"Draw seven"}</button>
          <button type="button" className="vd-mobile-only" aria-expanded={editing}
            onClick={toggleEditing}>{editing?"Done":query||facets.length?"Edit · filtered":"Edit deck"}</button>
        </>}
        header={bridge?.header}
        tokens={payload.tokens}
        slug={deck.storeSlug}
        deckId={deck.deckId}
        error={
          legality.violations.some((v) => v.severity === "illegal") ? (
            <div className="vd-status vd-status--drawer">
              {legality.violations.filter((v) => v.severity === "illegal").map((v) => {
                const bad = cards.find((c) => c.key === v.cardKey || c.name === v.cardName);
                return (
                  <p key={v.kind + (v.cardKey ?? v.message)}>
                    {v.message}{" "}
                    {bad && (
                      <button type="button" onClick={() => open(bad)}>
                        Inspect {bad.name} →
                      </button>
                    )}
                  </p>
                );
              })}
            </div>
          ) : undefined
        }
      />
      {showMana&&<ManaTuning cards={cards} close={()=>setShowMana(false)} inspect={c=>open(c)} ask={analysis?.askMana} repair={analysis?.manaFix} review={analysis?.reviewMana}/>}
      {(deck.baselineCards ?? []).length > 0 && deck.buildId && !legality.professorEndorsed && (
        <div className="vd-status vd-grade-note">
          <span>The cards in this deck changed, so the Professor’s grade describes the original list.</span>
          <div className="vd-tools">
            {onRegrade && (
              <button type="button" onClick={onRegrade}>
                Regrade deck
              </button>
            )}
            <button
              type="button"
              disabled={editor.saving}
              onClick={() => {
                if (!confirmRevert) {
                  setConfirmRevert(true);
                  return;
                }
                setConfirmRevert(false);
                editor.applyOps([{ op: "revertToBaseline" }]);
              }}
            >
              {confirmRevert ? "Confirm — this discards your edits" : "Restore the Professor’s deck"}
            </button>
          </div>
        </div>
      )}
      {bridge?.selection}
      {bench.length > 0 && (
        <section className="vd-bench">
          <h4>
            Bench <b>{bench.reduce((n, c) => n + c.copies, 0)}</b>
          </h4>
          <p>Not in the 100. Restore a card when you want it back in the deck.</p>
          <div className="vd-tools">
            {bench.map((c) => (
              <button
                type="button"
                key={c.cardKey}
                disabled={editor.saving || deck.cards.filter((r) => r.cardKey === c.cardKey).length > 1}
                onClick={() => move(c.cardKey, "mainboard")}
              >
                Restore {c.name} ×{c.copies}
              </button>
            ))}
          </div>
        </section>
      )}
      {cutCards.length > 0 && (
        <details className="vd-reserve">
          <summary>Cuts · {cutCards.reduce((n, c) => n + c.copies, 0)} set aside</summary>
          <div className="vd-tools">
            {cutCards.map((c) => (
              <button
                type="button"
                key={c.cardKey}
                disabled={editor.saving || deck.cards.filter((r) => r.cardKey === c.cardKey).length > 1}
                onClick={() => move(c.cardKey, "mainboard")}
              >
                Restore {c.name} ×{c.copies}
              </button>
            ))}
          </div>
        </details>
      )}
      {hand && (
        <PlayTable
          key={hand.dealId}
          opening={hand}
          readHand={readHand}
          commanders={leaders}
          images={images}
          onClose={() => deal(null)}
          redeal={shuffle}
          selectBottom={bottom=>deal({...hand,bottom})}
        />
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

        {markerFacets.length > 0 && (
          <button
            type="button"
            aria-pressed={filtersOpen || facets.length > 0}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            Filters{facets.length ? " · " + facets.length : ""}
          </button>
        )}
        {addSearch && <div className="vd-search">{addSearch}</div>}
        <div className="vd-switch">
          {(["Fans", "Grid", "Stacks", "List"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={layout === mode}
              onClick={() => {
                saveView("display",mode);
              }}
            >
              <Ink name={mode} /> {mode}
            </button>
          ))}
        </div>
        <select
          aria-label="Group library by"
          value={group}
          onChange={(e) => groupBy(e.target.value as DeckArrangement["group"])}
        >
          {(["Type", "Type and Tag", "Mana value", "Subtype", "Artist", "All cards"] as const).map((g) => (
            <option key={g} value={g}>
              {g === "Artist" ? "By artist" : g === "All cards"
                ? g
                : g === "Type and Tag"
                  ? "By Type and Tag"
                  : g === "Mana value"
                    ? "By mana"
                    : g === "Subtype"
                      ? "By Subtype"
                      : "By type"}
            </option>
          ))}
        </select>
        <select
          aria-label="Sort library by"
          value={arrangement?.active ? "custom" : sort}
          onChange={(e) => {
            const custom = e.target.value === "custom";
            if (arrangement) saveLayout({active: custom, base: custom ? sort : e.target.value as LibrarySort});
            else saveView("sort",e.target.value);
          }}
        >
          {arrangement && (arrangement.active || Object.keys(arrangement.piles).length > 0) && <option value="custom">Custom order</option>}
          <option value="mana">Mana ↑</option>
          <option value="name">Name A–Z</option>
          <option value="type">Type</option>
          <option value="color">Color</option>
          <option value="artist">Artist A–Z</option>
        </select>
        <label>
          <input
            type="checkbox"
            checked={expand}
            onChange={(e) => {
              saveView("copies",e.target.checked ? "expanded" : "collapsed");
            }}
          />{" "}
          Show copies
        </label>
        <input
          type="search"
          aria-label="Search library"
          placeholder="Find card or artist…"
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
      {(sort==="artist" || group==="Artist") && (
        credits.loading ? <p role="status">Finding artists for these printings…</p> :
        credits.failed ? <p role="status">Some artist credits couldn’t load. <button type="button" onClick={credits.retry}>Retry</button></p> : null
      )}
      {logOpen && (
        <div className="vd-log" tabIndex={-1} ref={logRef} aria-label="Change log" role="region">
          <DeckChangeLogV1
            entries={deck.changeLog ?? []}
            disabled={editor.saving}
            onReplay={(ops) => {
              editor.applyOps(ops, { message: "Saved." });
            }}
          />
        </div>
      )}
      {filtersOpen && markerFacets.length > 0 && (
        <div className="vd-facets">
          {markerFacets.slice(0, 12).map((facet) => {
            const on = facets.includes(facet.id);
            return (
              <button
                key={facet.id}
                type="button"
                aria-pressed={on}
                onClick={() => setFacets((current) => (on ? current.filter((id) => id !== facet.id) : [...current, facet.id]))}
              >
                {facet.label} {facet.count}
              </button>
            );
          })}
          {facets.length > 0 && (
            <button type="button" onClick={() => setFacets([])}>
              Clear
            </button>
          )}
        </div>
      )}
      <div className="vd-legend">
        <MarkerLegendV1 handBuilt={handBuilt} />
      </div>
      {ask}
      <div className="vd-tags">
        {editing && <span className="vd-arrange-hint">Drag to reorder or tag · Gold edges show changes</span>}
        <button type="button" className="vd-gold" onClick={() => setTagOpen(!tagOpen)}>
          Add tag
        </button>
      {(group === "Type" || group === "Type and Tag" || group === "Subtype") && (
        <details className="vd-tag-help">
          <summary>How tags work</summary>
          <p>Drag onto another card in the same pile to reorder it. Your order saves with this deck. Shift + ← or → moves the focused card. Drop on a tag or another pile to show it in both places. Your deck count stays the same. Drop it back on its printed type to clear the extra placement.</p>
        </details>
      )}
        {tagOpen && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              addTag(tagDraft);
            }}
          >
            <input
              value={tagDraft}
              onChange={(event) => setTagDraft(event.target.value)}
              placeholder="Tag name"
              aria-label="New tag name"
            />
            <button type="submit">Save tag</button>
          </form>
        )}
        {(deck.markers ?? []).map((marker) => {
          const count = deck.cards.filter(
            (card) => card.board === "mainboard" && (card.markerIds ?? []).includes(marker.id),
          ).length;
          return (
            <button
              type="button"
              key={marker.id}
              data-grab-bucket={"marker:" + marker.id}
              onClick={() => {
                groupBy("Type and Tag");
                requestAnimationFrame(() =>
                  document.getElementById("vd-" + marker.label)?.scrollIntoView({ block: "start" }),
                );
              }}
            >
              {marker.label} {count}
            </button>
          );
        })}
      </div>

      {!groups.length && (
        <p>
          {query ? "No matches in the library. Clear the search to see all cards." : "Your library is empty."}
        </p>
      )}
      {layout === "Fans" ? (
        <FanTable groups={groups} tile={tile} expand={expand} />
      ) : layout === "List" ? (
        <div className="vd-list">
          {groups.map(([label, rows]) => (
            <section key={label} id={"vd-" + label} className="vd-pile" data-grab-bucket={"group:" + label}>
              <h4>
                {label} <b>{copies(rows)}</b>
              </h4>
              <ul>
                {rows.map((c) => {
                  const row = rowsByKey.get(c.key);
                  return (
                    <li key={c.key}>
                      <GrabButton row={row} reorder={editing && !bridge?.picking ? reorder : undefined}
                        data-moved={changed(row) || undefined} type="button" onClick={() => open(c)}>
                        <b>{c.quantity}</b>
                        <span>{c.name}
                          {sort==="artist" && group!=="Artist" && <small className="block">{credits.artists.get(c.name) || UNKNOWN_ARTIST}</small>}
                        </span>
                        {row && <MarkerChips card={row} markers={deck.markers ?? []} showOrigin={!handBuilt} />}
                        <small>{c.land ? "Land" : c.mv == null ? "" : "MV " + c.mv}</small>
                      </GrabButton>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className={layout === "Stacks" ? "vd-stacks" : "vd-grid"}>
          {groups.map(([label, rows]) => (
            <section key={label} id={"vd-" + label} className="vd-pile" data-grab-bucket={"group:" + label}>
              <h4>
                {label} <b>{copies(rows)}</b>
              </h4>
              <div>
                {rows.flatMap((c, index) =>
                  expand
                    ? Array.from({ length: c.quantity }, (_, i) => tile(c, index * 1000 + i, true, false, true, label))
                    : [tile(c, index, false, false, true, label)],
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
              {credits.artists.has(active.name) && (
                <small className="block">Art by {credits.artists.get(active.name)}</small>
              )}
              {row && (
                <div className="vd-cardmarks">
                  <MarkerChips card={row} markers={deck.markers ?? []} full showOrigin={!handBuilt} />
                  <CardMarkerMenu
                    card={row}
                    markers={deck.markers ?? []}
                    onToggle={(markerId, assign) => toggleMarker(row, markerId, assign)}
                    onCreateAndAssign={(label, scope) => createAndAssign(row, label, scope)}
                    onDeleteMarker={(markerId) => editor.applyOps([{ op: "deleteMarker", markerId }])}
                  />
                </div>
              )}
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
                  Job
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
              {row?.professor?.whyInThisDeck && (
                <div className="vd-why">
                  <small>Why this card</small>
                  <p>{row.professor.whyInThisDeck}</p>
                </div>
              )}
              <div className="vd-synergy">
                <small>Synergy</small>
                {synergy.loading ? (
                  <p>Working out the connections…</p>
                ) : synergy.error ? (
                  <p>{synergy.error}</p>
                ) : !synergyLinks || synergyLinks.length === 0 ? (
                  <p>No verified combo, shared package, or shared role connects this card to the rest of the deck.</p>
                ) : (
                  (["combo", "package", "role"] as const)
                    .filter((kind) => synergyLinks.some((link) => link.kind === kind))
                    .map((kind) => (
                      <div key={kind}>
                        <em>{SYNERGY_COPY[kind]}</em>
                        <div className="vd-tools">
                          {synergyLinks
                            .filter((link) => link.kind === kind)
                            .map((link) => {
                              return (
                                <button
                                  type="button"
                                  key={kind + link.cardKey}
                                  title={link.detail}
                                  value={link.cardKey}
                                  onClick={inspectPartner}
                                >
                                  {link.name}
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    ))
                )}
              </div>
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
                  <button type="button" aria-pressed={printingOpen} onClick={() => setPrintingOpen(!printingOpen)}>
                    {printingOpen ? "Hide printings" : "Change printing"}
                  </button>
                  {row.canBeCommander && row.oracleId && (
                    <button type="button" disabled={editor.saving} onClick={() => makeCommander(row)}>
                      Make commander
                    </button>
                  )}
                  {row.origin === "user" && (
                    <button type="button" disabled={editor.saving} onClick={() => removeAdded(row)}>
                      Remove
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
                  <div className="vd-card-actions">
                    <button type="button" disabled={editor.saving} onClick={() => move(key, "considering")}>
                      Bench{row.copies > 1 ? " all " + row.copies : ""}
                    </button>
                    <button type="button" disabled={editor.saving} onClick={() => move(key, "cut")}>
                      Cut from deck{row.copies > 1 ? " · all " + row.copies : ""}
                    </button>
                    {(extraTypes[key] ?? []).length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...extraTypes };
                          delete next[key];
                          setExtraTypes(next);
                        }}
                      >
                        Show only printed piles
                      </button>
                    )}
                    <button type="button" disabled={editor.saving} onClick={() => setTagPick(tagPick === "copy" ? null : "copy")}>
                      Copy to tag
                    </button>
                    <button type="button" disabled={editor.saving} onClick={() => setTagPick(tagPick === "move" ? null : "move")}>
                      Move to tag
                    </button>
                  </div>
                  {tagPick && (
                    <div className="vd-card-actions vd-tag-pick">
                      {(deck.markers ?? []).length === 0 && <span>Add a tag first.</span>}
                      {(deck.markers ?? []).map((marker) => (
                        <button
                          type="button"
                          key={marker.id}
                          onClick={() => (tagPick === "copy" ? copyToTag(row, marker.id) : moveToTag(row, marker.id))}
                        >
                          {marker.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {row && printingOpen && (
                <div className="vd-prints">
                  <PrintingPicker
                    slug={deck.storeSlug}
                    cardName={row.name}
                    shelfCopies={store?.inventoryByName[row.name]?.shelfCopies ?? []}
                    selectedId={row.printing?.scryfallId}
                    onSelect={(printing) =>
                      editor.applyOps([{ op: "setPrinting", cardKey: row.cardKey, printing }], {
                        undo: [{ op: "setPrinting", cardKey: row.cardKey, printing: row.printing ?? null }],
                      })
                    }
                    onClear={() =>
                      editor.applyOps([{ op: "setPrinting", cardKey: row.cardKey, printing: null }], {
                        undo: [{ op: "setPrinting", cardKey: row.cardKey, printing: row.printing ?? null }],
                      })
                    }
                  />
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
  // Standalone workshops do not have the editor panel's cart and commander actions.
  if (grab) return view;
  return (
    <CardGrabProviderV1 imageUrls={images ?? {}} markers={deck.markers ?? []}
      cartEligible={() => false} onCart={() => {}}
      onMove={(card, board) => move(card.cardKey, board)}
      onToggleMarker={toggleMarker} onCreateTag={(card, label) => createAndAssign(card, label, "deck", true)}
      onFileGroup={fileOntoGroup} onUnfileGroup={unfileFromPile} isExtraPile={isExtraPile}>
      {view}
    </CardGrabProviderV1>
  );
}

type Reorder = (pile: string, source: string, target: string) => void;
function GrabButton({ row, reorder, ...props }: ComponentProps<"button"> & {
  row?: DeckEditorCard;
  reorder?: Reorder;
}) {
  const grab = useCardGrabV1();
  return <button {...props}
    data-arrange-key={reorder && row?.cardKey}
    data-held={(row && grab?.heldKey === row.cardKey) || undefined}
    onDragStart={event => event.preventDefault()}
    onContextMenu={event => { if (reorder && grab?.heldKey) event.preventDefault(); }}
    onPointerDown={event => {
      props.onPointerDown?.(event);
      if (row && !event.ctrlKey && !event.metaKey) grab?.beginPress(row, event, reorder);
    }}
    onKeyDown={event => {
      if (!row || !reorder || !event.shiftKey || !["ArrowLeft","ArrowRight"].includes(event.key)) return;
      const pile = event.currentTarget.closest<HTMLElement>("[data-grab-bucket^='group:']");
      if (!pile) return;
      event.preventDefault();
      event.stopPropagation();
      const buttons = () => Array.from(pile.querySelectorAll<HTMLButtonElement>("[data-arrange-key]"));
      const keys = [...new Set(buttons().map(button => button.dataset.arrangeKey!))];
      const target = keys[keys.indexOf(row.cardKey) + (event.key === "ArrowLeft" ? -1 : 1)];
      if (!target) return;
      reorder(pile.dataset.grabBucket!.slice(6), row.cardKey, target);
      requestAnimationFrame(() => buttons().find(button => button.dataset.arrangeKey === row.cardKey)?.focus());
    }}
  />;
}

function VisualTile({
  card,
  alsoHere,
  single,
  fan,
  stop,
  row,
  markers,
  handBuilt,
  pinned,
  picking,
  selected,
  moved,
  image,
  incoming,
  incomingImage,
  defer,
  commander,
  onPrintError,
  onPointerPartner,
  reorder,
  onOpen,
  onPick,
}: {
  card: Piece;
  alsoHere?: boolean;
  index: number;
  single: boolean;
  fan: boolean;
  stop: boolean;
  row?: DeckEditorCard;
  markers: readonly DeckMarkerV1[];
  handBuilt: boolean;
  pinned: boolean;
  picking: boolean;
  selected: boolean;
  moved: boolean;
  image?: string;
  incoming?: string;
  incomingImage?: string;
  defer: boolean;
  commander: boolean;
  onPrintError: (url: string) => void;
  onPointerPartner: (partner?: string) => void;
  reorder?: Reorder;
  onOpen: (partner?: string, detail?: number) => void;
  onPick: (event: ReactMouseEvent<HTMLButtonElement>) => boolean;
}) {
  const chrome = useDeckCardChrome(card.key);
  const count = single ? 1 : card.quantity;
  return (
    <GrabButton row={picking ? undefined : row} reorder={picking ? undefined : reorder}
      className={"vd-tile " + chrome.outlineClass + " " + chrome.spotClass}
      aria-pressed={picking ? selected : undefined}
      data-selected={selected || undefined}
      data-moved={moved || undefined}
      data-deck-fly={chrome.fly ? card.name : undefined}
      tabIndex={stop ? 0 : -1}
      type="button"
      onPointerDown={(event) => {
        onPointerPartner(event.currentTarget.dataset.partner);
      }}
      onClick={(event) => {
        if (onPick(event)) return;
        onOpen(event.currentTarget.dataset.partner, event.detail);
      }}
      title={fan || card.isCommander ? undefined : card.name}
      data-card={fan ? card.name : undefined}
      aria-label={
        (picking ? "Select " : "Inspect ") +
        card.name +
        (count > 1 ? " × " + count : "") +
        (pinned ? ", protected" : "")
      }
    >
      <span className="vd-paper" data-pinned={pinned || undefined}>
        <Face
          card={card}
          url={image}
          defer={defer}
          onPrintError={commander ? onPrintError : undefined}
        />
        {incoming && (
          <span className="vd-depart" aria-hidden="true">
            <Face card={{ ...card, name: incoming }} url={incomingImage} />
          </span>
        )}
        {count > 1 && <b className="vd-count">×{count}</b>}
        {alsoHere && <b className="vd-also">also here</b>}
      </span>
      <span className="vd-name">
        {pinned && <em>✦ </em>}
        {card.name}
        {fan && <span aria-hidden="true" className="vd-thread-label" />}
      </span>
      {row && (
        <span className="vd-marks" data-grab-ignore>
          <MarkerChips card={row} markers={markers} showOrigin={!handBuilt} spellOut={fan} />
        </span>
      )}
      <span className="vd-cost">{card.land ? "Land" : card.mv == null ? "" : "MV " + card.mv}</span>
    </GrabButton>
  );
}
