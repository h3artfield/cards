"use client";
import { usePlayerWorkspace } from "@/hooks/usePlayerWorkspace";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import "./binder-surface.css";
import { BinderCardLabel, BinderTypeFilters } from "./BinderCardTypes";
import { binderTypes, type BinderType } from "@/lib/collection/binder-card-type";
import { createPortal } from "react-dom";
import { OracleExplain } from "@/components/professor/OracleExplain";
import { CollectionCardPriceSheet, PriceSparkline } from "@/components/collection/CollectionCardPriceSheet";
import { CollectionPrintingDialog } from "@/components/collection/CollectionChangePrinting";
import { apiFetch } from "@/lib/api-client";
import { browseHidesDeckGaps, missingDeckCards } from "@/lib/collection/collection-deck-gaps";
import { binderPriceGap, COLLECTION_FINISH_LABELS } from "@/lib/collection/collection-finish";
import { buildOwnedCardIndex, normalizeCardName, rosterOwnership } from "@/lib/collection/owned-index";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { CustomerDeckListEntryV1 } from "@/lib/professor-deck-editor/deck-list-v1";
import {
  cardMatchesCollectionGame,
  collectionTypeInfo,
  filterBinderCards,
  isCollectionCommander,
  type CollectionBinderFilter,
  type CollectionBinderSort,
  type CollectionBrowseFilters,
} from "@/lib/collection/collection-binder";
import type { CollectionGame } from "@/lib/collection/collection-game";
import type { CollectionCardPricePayload } from "@/lib/collection/collection-price";
import { cardManaColors } from "@/lib/deck-synthesis/commander-color-gate-v1";
import { authInput, authSubtext } from "@/lib/customer-auth-ui";
import { useEmbedViewport } from "@/lib/store-inventory/singles-embed-bridge";
import type { CollectionCard } from "@/lib/types";

function cardSubtitle(card: CollectionCard): string {
  return [
    card.setName,
    card.cardNumber ? `#${card.cardNumber}` : null,
    card.quantity && card.quantity > 1 ? `×${card.quantity}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function hasCardFace(card: CollectionCard): boolean {
  return Boolean(card.frontImageUrl) && !card.frontImageUrl.includes("00000000-0000-0000-0000-000000000000");
}

function money(n: number): string {
  return `$${(Math.round(n * 100) / 100).toFixed(2)}`;
}

function assignDialogStyle(
  anchor: { top: number; height: number } | null,
  frame: { top: number; height: number } | null,
): CSSProperties {
  const scrollY = frame && typeof window !== "undefined" ? window.scrollY : 0;
  const viewTop = frame?.top ?? 0;
  const viewHeight = frame?.height ?? (typeof window !== "undefined" ? window.innerHeight : 800);
  const rowMid = anchor ? anchor.top + scrollY + anchor.height / 2 : viewTop + viewHeight / 2;
  const minTop = viewTop + 8;
  const maxTop = Math.max(minTop, viewTop + viewHeight - 8 - 280);
  return {
    position: "absolute",
    left: "50%",
    top: Math.max(minTop, Math.min(rowMid - 160, maxTop)),
    transform: "translateX(-50%)",
    maxHeight: Math.max(240, viewHeight - 16),
    zIndex: 10,
  };
}

function AssignPriceGraph({ slug, cardId }: { slug: string; cardId: string }) {
  const [points, setPoints] = useState<{ date: string; value: number }[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    apiFetch<CollectionCardPricePayload>(
      `/api/store/${encodeURIComponent(slug)}/collection/${encodeURIComponent(cardId)}/price`,
    )
      .then((payload) => {
        if (!active) return;
        setPoints(payload.history.series[0]?.points ?? []);
        setNote(payload.history.sourceNote ?? null);
      })
      .catch(() => {
        if (active) setNote("Could not load the price history.");
      });
    return () => {
      active = false;
    };
  }, [cardId, slug]);

  return (
    <div className="mt-3 border-t border-neutral-800 pt-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Price</p>
      {points == null && !note ? <p className="mt-2 text-[11px] text-neutral-400">Loading the price…</p> : null}
      {points == null && note ? <p className="mt-2 text-[11px] text-neutral-400">{note}</p> : null}
      {points && points.length >= 2 ? <PriceSparkline points={points} /> : null}
      {points && points.length < 2 ? (
        <p className="mt-2 text-[11px] text-neutral-400">{note || "No daily price history for this printing yet."}</p>
      ) : null}
    </div>
  );
}

function CardFacts({
  card,
  price,
  pricesReady,
}: {
  card: CollectionCard;
  price?: number;
  pricesReady: boolean;
}) {
  const gap = binderPriceGap(card);
  const known = card.detailsChosen
    ? [card.conditionEstimate, card.finish ? COLLECTION_FINISH_LABELS[card.finish] : null].filter(Boolean)
    : [];
  const priceLine = price != null ? money(price) : pricesReady && !gap ? "No listing today" : pricesReady ? null : "…";
  return (
    <>
      {known.length ? (
        <p className="mt-1 text-[11px] text-neutral-300">{known.join(" · ")}</p>
      ) : null}
      {gap ? <p className="mt-1 text-[11px] text-amber-200/90">{gap}</p> : null}
      {priceLine ? <p className="mt-1 text-[11px] text-neutral-400">{priceLine}</p> : null}
    </>
  );
}

export function CollectionBinderGallery({
  professorResults,
  slug,
  game,
  cards,
  selected,
  busy,
  onToggle,
  onToggleAll,
  onChanged,
  onAssigned,
  onBuildSelected,
  onSellSelected,
  onRemoveSelected,
  sellMode = false,
  decks = [],
  onDecksChanged,
  onRemoveIds,
  prices = null,
  onAddMissing,
  deckId,
  onDeckChange,
  onChooseDeck,
  onAddToDeck,
  onAddCardToDeck,
  onBuildDeck,
}: {
  professorResults?: Map<string,number>;
  slug: string;
  game: CollectionGame;
  cards: CollectionCard[];
  selected: Set<string>;
  busy: boolean;
  onToggle: (id: string) => void;
  onToggleAll: (ids: string[]) => void;
  onChanged: (card: CollectionCard) => void;
  onAssigned?: (cards: CollectionCard[]) => void;
  onBuildSelected: () => void;
  onSellSelected: () => void;
  onRemoveSelected: () => void;
  /** Sell is the only action: pick cards, then book a drop-off date. */
  sellMode?: boolean;
  decks?: CustomerDeckListEntryV1[];
  onDecksChanged?: () => void;
  onRemoveIds?: (ids: string[]) => void;
  /** Null while binder prices are still loading. */
  prices?: Record<string, number> | null;
  onAddMissing?: (names: string[]) => void | Promise<void>;
  /** The deck the binder is showing. Lives on the page so a trip to the deck shelf keeps it. */
  deckId: string;
  onDeckChange: (id: string) => void;
  /** Opens the deck shelf so the player can pick which deck the binder shows. */
  onChooseDeck: () => void;
  /** Opens the deck shelf so the selected cards can be added, then returns here. */
  onAddToDeck: () => void;
  onAddCardToDeck: (card: CollectionCard) => void;
  onBuildDeck: (args: { commanderName: string; includeName?: string; professor: boolean }) => void;
}) {
  const [query, setQuery] = useState("");
  const [buildCard, setBuildCard] = useState<CollectionCard | null>(null);
  const [tab, setFilter] = useState<CollectionBinderFilter>("all");
  const filter = !deckId && tab === "missing" ? "all" : tab;
  const {values:settings,put}=usePlayerWorkspace(slug);
  const [temporarySort,changeSort]=useState<CollectionBinderSort>("professor");
  const sort=professorResults?temporarySort:settings.binder??"newest";
  function setSort(next:CollectionBinderSort){
    if(professorResults)changeSort(next);
    else if(next!=="professor")put("binder",next);
  }
  const [browse, setBrowse] = useState<CollectionBrowseFilters>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [inShop, setInShop] = useState(false);
  const [stock, setStock] = useState<Record<string, number>>({});
  const [stockFor, setStockFor] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [printingFor, setPrintingFor] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notified, setNotified] = useState<Set<string>>(new Set());
  useEffect(()=>{
    const clear=()=>setNotified(new Set());
    window.addEventListener("collection-watchlist-changed",clear);
    return ()=>window.removeEventListener("collection-watchlist-changed",clear);
  },[]);
  const [gapSelected, setGapSelected] = useState<Set<string>>(new Set());
  /** Names just sent to the collection, so those tiles light up before the save returns. */
  const [claimedNames, setClaimedNames] = useState<Set<string>>(new Set());
  const [assignIds, setAssignIds] = useState<string[] | null>(null);
  const [assignAnchor, setAssignAnchor] = useState<{ top: number; height: number } | null>(null);
  const [assignBusy, setAssignBusy] = useState(false);
  const frame = useEmbedViewport();

  useEffect(() => {
    if (!assignIds) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [assignIds]);

  useEffect(() => {
    if (!menuFor) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuFor(null);
    }
    function onPointer(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-card-menu]")) return;
      setMenuFor(null);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [menuFor]);

  const [assignCondition, setAssignCondition] = useState("");
  const [assignFinish, setAssignFinish] = useState("");

  const visible = useMemo(
    () => {
      // Presentation filters must never change ownership or deck shortfalls.
      const input = professorResults ? cards.filter(c=>professorResults.has(c.id)) : cards;
      const rows = filterBinderCards(input, { game, query, filter, sort, browse });
      return professorResults && sort==="professor"
        ? rows.sort((a,b)=>professorResults.get(a.id)!-professorResults.get(b.id)!)
        : rows;
    },
    [browse, cards, filter, game, query, sort, professorResults],
  );
  const selectedDeck=decks.find(deck=>deck.deckId===deckId)??null;
  const [resolved,setResolved]=useState<{key:string;rows:CustomerDeckListEntryV1["roster"]}|null>(null);
  const unresolved=selectedDeck && (!selectedDeck.roster?.length || selectedDeck.roster.some((row) => !row.typeLine)) ? selectedDeck : null;
  const rosterKey=JSON.stringify([slug,selectedDeck?.key,selectedDeck?.updatedAt]);
  useEffect(()=>{
    if(!unresolved)return;
    const ctl=new AbortController(),params=new URLSearchParams({deckId:unresolved.deckId,source:unresolved.origin,binder:"types"});
    void fetch("/api/store/"+encodeURIComponent(slug)+"/decks/structure?"+params,{signal:ctl.signal,cache:"no-store"})
      .then(async res=>res.ok?res.json():null)
      .then(data=>{if(!ctl.signal.aborted)setResolved({key:rosterKey,rows:data?.roster})})
      .catch(()=>{if(!ctl.signal.aborted)setResolved({key:rosterKey,rows:undefined})});
    return ()=>ctl.abort();
  },[slug,unresolved,rosterKey]);
  const activeDeck=useMemo(()=>unresolved&&resolved?.key===rosterKey?{...unresolved,roster:resolved.rows ?? unresolved.roster}:selectedDeck,[selectedDeck,unresolved,resolved,rosterKey]);
  const availableTypes = useMemo(() => {
    const types = new Set<BinderType>();
    for (const card of cards) {
      if (card.status === "owned" && cardMatchesCollectionGame(card, game)) {
        for (const type of binderTypes(collectionTypeInfo(card))) types.add(type);
      }
    }
    for (const row of activeDeck?.roster ?? []) {
      for (const type of binderTypes(row)) types.add(type);
    }
    return types;
  }, [activeDeck, cards, game]);
  const rosterNames = useMemo(() => {
    const names = new Set<string>();
    for (const row of activeDeck?.roster ?? []) {
      const key = normalizeCardName(row.name);
      if (key) names.add(key);
    }
    return names;
  }, [activeDeck]);
  const stockKey = useMemo(() => {
    if (game !== "magic" || (!deckId && !inShop)) return "";
    const names = new Set<string>();
    if (inShop) {
      for (const card of cards) if (card.displayName) names.add(card.displayName);
    }
    for (const row of activeDeck?.roster ?? []) names.add(row.name);
    return [...names].sort().join("\n");
  }, [activeDeck, cards, deckId, game, inShop]);
  const ownedShown = useMemo(() => {
    let rows = visible;
    if (activeDeck) {
      const ids=new Set(activeDeck.roster?.flatMap(c=>c.oracleId?[c.oracleId]:[]));
      rows=rows.filter(card=>(!!card.oracleId&&ids.has(card.oracleId))||rosterNames.has(normalizeCardName(card.displayName)));
    }
    if (inShop && stockFor === stockKey) {
      rows = rows.filter((card) => (stock[normalizeCardName(card.displayName)] ?? 0) > 0);
    }
    if (browse.listPriceMin != null || browse.listPriceMax != null) {
      rows = rows.filter((card) => {
        if (binderPriceGap(card)) return false;
        const price = prices?.[card.id];
        if (price == null) return false;
        if (browse.listPriceMin != null && price < browse.listPriceMin) return false;
        if (browse.listPriceMax != null && price > browse.listPriceMax) return false;
        return true;
      });
    }
    return rows;
  }, [activeDeck, browse.listPriceMax, browse.listPriceMin, inShop, prices, rosterNames, stock, stockFor, stockKey, visible]);
  const ownedIndex = useMemo(() => buildOwnedCardIndex(cards.filter(c=>cardMatchesCollectionGame(c,game))), [cards,game]);
  const progress=useMemo(()=>rosterOwnership(activeDeck?.roster,ownedIndex),[activeDeck,ownedIndex]);
  const gaps = useMemo(() => {
    if (professorResults || !activeDeck || browseHidesDeckGaps(browse) || (filter !== "all" && filter !== "missing")) return [];
    return missingDeckCards({
      roster: activeDeck.roster ?? [],
      owned: ownedIndex,
      typesAny: browse.typesAny,
      sortByType: sort === "type",
      query,
    }).filter((row) => !inShop || (stockFor === stockKey && (stock[normalizeCardName(row.name)] ?? 0) > 0));
  }, [activeDeck, browse, filter, inShop, ownedIndex, query, sort, stock, stockFor, stockKey, professorResults]);



  useEffect(() => {
    if (!stockKey) return;
    let cancelled = false;
    apiFetch<{ inventoryByName?: Record<string, { quantity?: number }> }>(
      `/api/store/${encodeURIComponent(slug)}/professor/brew/inventory-match`,
      { method: "POST", body: JSON.stringify({ cardNames: stockKey.split("\n") }) },
    )
      .then((data) => {
        if (cancelled) return;
        const next: Record<string, number> = {};
        for (const [name, entry] of Object.entries(data.inventoryByName ?? {})) {
          next[normalizeCardName(name)] = entry.quantity ?? 0;
        }
        setStock(next);
        setStockFor(stockKey);
      })
      .catch(() => {
        if (!cancelled) {
          setStock({});
          setStockFor(stockKey);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug, stockKey]);

  async function editDeck(targetId: string, ops: object[]) {
    setActionError(null);
    try {
      await apiFetch(`/api/store/${encodeURIComponent(slug)}/professor/deck-editor`, {
        method: "PATCH",
        body: JSON.stringify({ deckId: targetId, ops }),
      });
      onDecksChanged?.();
      setMenuFor(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not update that deck");
    }
  }
  async function saveAssign() {
    if (!assignIds?.length || (!assignCondition && !assignFinish) || assignBusy) return;
    const ids = assignIds;
    const condition = assignCondition;
    const finish = assignFinish;
    const previous = ids
      .map((id) => cards.find((card) => card.id === id))
      .filter((card): card is CollectionCard => Boolean(card));
    const optimistic = previous.map((card) => ({
      ...card,
      conditionEstimate: (condition || card.conditionEstimate) as CollectionCard["conditionEstimate"],
      finish: (finish || card.finish) as CollectionCard["finish"],
      detailsChosen: true,
      updatedAt: new Date().toISOString(),
    }));
    setAssignBusy(true);
    setPrintingFor(null);
    setAssignIds(null);
    setActionError(null);
    if (onAssigned) onAssigned(optimistic);
    else for (const card of optimistic) onChanged(card);
    const saved: CollectionCard[] = [];
    try {
      let cursor = 0;
      async function worker() {
        while (cursor < ids.length) {
          const id = ids[cursor];
          cursor += 1;
          const body: { condition?: string; finish?: string } = {};
          if (condition) body.condition = condition;
          if (finish) body.finish = finish;
          const data = await apiFetch<{ card?: CollectionCard }>(
            `/api/store/${encodeURIComponent(slug)}/collection/${encodeURIComponent(id)}`,
            { method: "PATCH", body: JSON.stringify(body) },
          );
          if (data.card) saved.push(data.card);
        }
      }
      await Promise.all(Array.from({ length: Math.min(6, ids.length) }, () => worker()));
      if (saved.length && onAssigned) onAssigned(saved);
      else for (const card of saved) onChanged(card);
    } catch (err) {
      if (onAssigned) onAssigned(previous);
      else for (const card of previous) onChanged(card);
      setActionError(err instanceof Error ? err.message : "Could not save that");
    } finally {
      setAssignBusy(false);
    }
  }

  function addGapNames(names: string[]) {
    const keys = names.map((name) => normalizeCardName(name)).filter(Boolean);
    setClaimedNames((current) => {
      const next = new Set(current);
      for (const key of keys) next.add(key);
      return next;
    });
    setGapSelected((current) => {
      const next = new Set(current);
      for (const row of gaps) {
        if (keys.includes(normalizeCardName(row.name))) next.delete(row.cardKey);
      }
      return next;
    });
    void Promise.resolve(onAddMissing?.(names)).catch(()=>setActionError("Could not add those copies.")).finally(() => {
      setClaimedNames((current) => {
        const next = new Set(current);
        for (const key of keys) next.delete(key);
        return next;
      });
    });
  }

  const commanderCount = useMemo(
    () =>
      filterBinderCards(cards, { game, filter: "commanders" }).length,
    [cards, game],
  );
  const visibleIds = ownedShown.map((card) => card.id);
  const openGaps = gaps.filter((row) => !claimedNames.has(normalizeCardName(row.name)));
  const gapIds = openGaps.map((row) => row.cardKey);
  const allSelected =
    visibleIds.length + gapIds.length > 0 &&
    visibleIds.every((id) => selected.has(id)) &&
    gapIds.every((id) => gapSelected.has(id));
  const selectedHasCommander = cards.some(card => selected.has(card.id) && isCollectionCommander(card));
  const openCard = visible.find((card) => card.id === openId) ?? null;
  const assigning = assignIds?.length === 1 ? cards.find((card) => card.id === assignIds[0]) : null;

  return (
    <div className="binder-stage mt-4 lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start lg:gap-3">
      <aside className="lg:sticky lg:top-4">
        <button
          type="button"
          className="binder-refine mb-2 text-sm font-semibold lg:hidden"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <svg aria-hidden width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M2 5h4m4 0h8M2 15h9m4 0h3"/><circle cx="8" cy="5" r="2"/><circle cx="13" cy="15" r="2"/></svg>
          {filtersOpen ? "Hide filters" : "Filters"}
        </button>
        <div className={filtersOpen ? "block" : "hidden lg:block"}>
          <CollectionFilters
            game={game}
            filter={filter}
            commanderCount={commanderCount}
            browse={browse}
            decks={decks}
            deckId={deckId}
            missingCount={openGaps.length}
            inShop={inShop}
            onDeck={onDeckChange}
            onChooseDeck={onChooseDeck}
            onInShop={setInShop}
            onFilter={setFilter}
            onBrowse={(patch) => setBrowse((current) => ({ ...current, ...patch }))}
          />
        </div>
      </aside>
      <div className="binder-stage__sheet min-w-0 rounded-xl px-3 pb-8 pt-3">
      <div className="binder-find-row">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Search collection</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search binder"
            className={`${authInput} mt-0`}
          />
        </label>
      {game === "magic" && (
        <BinderTypeFilters
          available={availableTypes}
          selected={browse.typesAny}
          onChange={(typesAny) => setBrowse((current) => ({ ...current, typesAny }))}
        />
      )}
      </div>
      {activeDeck&&<section className="binder-deck-head">
       <div><h3>{activeDeck.deckName}</h3>
       {progress&&<><p><b>{progress.owned}/{progress.total} {progress.total === 1 ? "card" : "cards"}</b> · {progress.percent}% in binder · {progress.total-progress.owned} missing</p><div aria-hidden className="binder-rail"><i style={{width:progress.percent+"%"}}/></div></>}</div>
       <div>{progress&&progress.owned<progress.total&&<button type="button" onClick={()=>{setQuery("");setBrowse({});setInShop(false);setFilter(filter==="missing"?"all":"missing")}}>{filter==="missing"?"Show all":"Show missing"}</button>}
       <Link href={activeDeck.href} prefetch={false} onClick={()=>{try{sessionStorage.setItem("deck-question:"+slug+":"+activeDeck.deckId,"Which cards could I swap without weakening this deck?")}catch{}}}>Ask about this deck ↗</Link></div>
      </section>}
      {actionError ? <p className="mt-4 text-sm text-red-300">{actionError}</p> : null}
      {activeDeck && !(activeDeck.roster?.length) ? (
        <p className={`mt-4 ${authSubtext}`}>
          {resolved?.key!==rosterKey?"Loading deck list…":"The list is unavailable. Open the deck to review it."}
        </p>
      ) : null}
      {activeDeck && browseHidesDeckGaps(browse) ? (
        <p className={`mt-4 ${authSubtext}`}>
          Some filters require printing details. Clear them to see missing cards.
        </p>
      ) : null}

      {ownedShown.length === 0 && gaps.length === 0 ? (
        <p className={`mt-8 ${authSubtext}`}>
          {filter === "missing" && progress && progress.owned===progress.total
            ? "Every card in this deck is in your binder."
            : "Nothing matches that filter in this game."}
        </p>
      ) : (
        <>
          <BinderActionRow
            busy={busy}
            sellMode={sellMode}
            game={game}
            decks={decks}
            activeDeck={activeDeck}
            cards={cards}
            selected={selected}
            gapSelected={gapSelected}
            gaps={openGaps}
            allSelected={allSelected}
            visibleIds={visibleIds}
            gapIds={gapIds}
            ownedShownCount={openGaps.length + ownedShown.length}
            selectedHasCommander={selectedHasCommander}
            onToggleAll={onToggleAll}
            onGapSelected={setGapSelected}
            onAddMissing={addGapNames}
            onBuildSelected={onBuildSelected}
            onSellSelected={onSellSelected}
            onRemoveSelected={onRemoveSelected}
            onAddToDeck={onAddToDeck}
            assignBusy={assignBusy}
            sort={sort}
            hasProfessorResults={!!professorResults}
            onSort={setSort}
            onAssign={(rect) => {
              const first = cards.find((card) => selected.has(card.id));
              setAssignAnchor({ top: rect.top, height: rect.height });
              setAssignCondition(selected.size === 1 ? (first?.conditionEstimate ?? "") : "");
              setAssignFinish(selected.size === 1 ? (first?.finish ?? "") : "");
              setAssignIds([...selected]);
            }}
            onEditDeck={(targetId, ops) => void editDeck(targetId, ops)}
            onActionError={setActionError}
          />

          {assignIds && typeof document !== "undefined"
            ? createPortal(
                <div
                  className="z-50"
                  style={
                    frame
                      ? {
                          position: "absolute",
                          left: 0,
                          right: 0,
                          top: 0,
                          height: document.documentElement.scrollHeight,
                        }
                      : { position: "fixed", inset: 0 }
                  }
                >
                  <button
                    type="button"
                    className="absolute inset-0 bg-black/70"
                    aria-label="Close"
                    onClick={() => {
                      setPrintingFor(null);
                      setAssignIds(null);
                    }}
                  />
                  <div
                    role="dialog"
                    aria-label="Condition and finish"
                    className="flex w-[min(48rem,calc(100%-1.5rem))] flex-col gap-4 overflow-y-auto rounded-xl border border-neutral-700 bg-[#10141c] p-4 shadow-[0_24px_80px_rgba(0,0,0,0.7)] sm:flex-row sm:items-start"
                    style={assignDialogStyle(assignAnchor, frame)}
                  >
                    {assigning ? (
                      <div className="oracle-plate mx-auto w-64 max-w-full shrink-0 sm:w-72">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={hasCardFace(assigning) ? assigning.frontImageUrl : scryfallNamedImageUrl(assigning.displayName)}
                          alt=""
                          className="aspect-[63/88] w-full object-contain"
                        />
                        {game === "magic" && <OracleExplain slug={slug} name={assigning.displayName} oracleId={assigning.oracleId} image />}
                      </div>
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-semibold text-white">
                        {assignIds.length === 1
                          ? cards.find((row) => row.id === assignIds[0])?.displayName
                          : `${assignIds.length} cards`}
                      </p>
                      <p className="mt-1 text-[11px] text-neutral-400">
                        Pick a condition, a finish, or both. The printing stays until you change it.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-1">
                        {(["NM", "LP", "MP", "HP", "DMG"] as const).map((condition) => (
                          <button
                            key={condition}
                            type="button"
                            className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                              assignCondition === condition
                                ? "bg-[#f2913d] text-[#07080c]"
                                : "border border-neutral-700 text-neutral-300"
                            }`}
                            onClick={() => setAssignCondition((current) => (current === condition ? "" : condition))}
                          >
                            {condition}
                          </button>
                        ))}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {(
                          [
                            ["nonfoil", "Non-foil"],
                            ["foil", "Foil"],
                            ["etched", "Etched"],
                          ] as const
                        ).map(([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                              assignFinish === value
                                ? "bg-[#f2913d] text-[#07080c]"
                                : "border border-neutral-700 text-neutral-300"
                            }`}
                            onClick={() => setAssignFinish((current) => (current === value ? "" : value))}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {assignIds.length === 1 && assignCondition && assignFinish ? (
                        <AssignPriceGraph key={slug+assignIds[0]} slug={slug} cardId={assignIds[0]} />
                      ) : null}
                      {assignIds.length === 1 ? (
                        <button
                          type="button"
                          className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-[#ffb06a]"
                          onClick={() => setPrintingFor(assignIds[0])}
                        >
                          Change printing
                        </button>
                      ) : null}
                      <div className="mt-4 flex gap-2">
                        <button
                          type="button"
                          className={binderActionButton}
                          disabled={busy || assignBusy || (!assignCondition && !assignFinish)}
                          onClick={() => void saveAssign()}
                        >
                          {assignBusy ? "Saving…" : "OK"}
                        </button>
                        <button
                          type="button"
                          className="inline-flex h-7 items-center rounded-md border border-neutral-700 px-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-300"
                          onClick={() => {
                            setPrintingFor(null);
                            setAssignIds(null);
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                </div>,
                document.body,
              )
            : null}
          {printingFor && typeof document !== "undefined"
            ? (() => {
                const printingCard = cards.find((row) => row.id === printingFor);
                if (!printingCard) return null;
                return (
                  <CollectionPrintingDialog
                    slug={slug}
                    card={printingCard}
                    currentFinish={assignFinish}
                    onClose={() => setPrintingFor(null)}
                    onChosen={(next, finish) => {
                      onChanged(next);
                      setAssignFinish(finish);
                      setPrintingFor(null);
                    }}
                  />
                );
              })()
            : null}

          <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8">
            {openGaps.length > 0 ? (
              <li className="col-span-full" style={{ order: -2 }}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-200">
                  Missing from your binder · {openGaps.reduce((sum,row)=>sum+(row.copies??1),0)} cards
                </h3>
              </li>
            ) : progress && progress.owned===progress.total && filter === "all" && !query.trim() && !browseHidesDeckGaps(browse) ? (
              <li className="col-span-full">
                <p className="text-sm text-neutral-300">Every card in this deck is in your binder.</p>
              </li>
            ) : null}
            {activeDeck && openGaps.length > 0 && ownedShown.length > 0 ? (
              <li className="col-span-full pt-2" style={{ order: -1 }}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  In your binder
                </h3>
              </li>
            ) : null}
            {ownedShown.map((card) => {
              const commander = isCollectionCommander(card);
              return (
                <li
                  key={card.id}
                  className={`binder-card min-w-0 overflow-hidden rounded-lg border bg-[var(--ink-900)] p-2.5 ${
                    commander
                      ? "border-[var(--accent)]/70 shadow-[0_0_0_1px_var(--accent-wash)]"
                      : "border-neutral-800"
                  }`}
                >
                  <div className="binder-card-tools">
                    <label>
                    <input
                      type="checkbox"
                      checked={selected.has(card.id)}
                      onChange={() => onToggle(card.id)}
                      className="mt-1 h-4 w-4 shrink-0"
                      aria-label={`Select ${card.displayName}`}
                    />
                    </label>
                    <BinderCardLabel info={collectionTypeInfo(card)} />
                    <CardMenu
                      open={menuFor === card.id}
                      onToggle={() => setMenuFor((current) => (current === card.id ? null : card.id))}
                      label={card.displayName}
                    >
                      <MenuItem
                        onClick={() => {
                          setMenuFor(null);
                          onAddCardToDeck(card);
                        }}
                      >
                        Add to
                      </MenuItem>
                      {game === "magic" ? (
                        <MenuItem
                          onClick={() => {
                            setMenuFor(null);
                            setBuildCard(card);
                          }}
                        >
                          Build deck
                        </MenuItem>
                      ) : null}
                      {activeDeck &&
                      !activeDeck.commanderName.split(" & ").some(name=>normalizeCardName(name)===normalizeCardName(card.displayName)) ? (
                        <MenuItem
                          onClick={() => {
                            const key = (activeDeck.roster ?? []).find(
                              (row) => normalizeCardName(row.name) === normalizeCardName(card.displayName),
                            )?.cardKey;
                            if (!key) {
                              setActionError(`${card.displayName} is not in ${activeDeck.deckName}.`);
                              setMenuFor(null);
                              return;
                            }
                            void editDeck(activeDeck.deckId, [{ op: "removeCard", cardKey: key }]);
                          }}
                        >
                          Remove from this deck
                        </MenuItem>
                      ) : null}
                      <MenuItem
                        onClick={() => {
                          setMenuFor(null);
                          onRemoveIds?.([card.id]);
                        }}
                      >
                        Remove from binder
                      </MenuItem>
                      {game === "magic" && card.scryfallId ? (
                        <MenuItem
                          onClick={() => {
                            setMenuFor(null);
                            setAssignCondition(card.conditionEstimate ?? "");
                            setAssignFinish(card.finish ?? "");
                            setAssignIds([card.id]);
                            setPrintingFor(card.id);
                          }}
                        >
                          Change printing
                        </MenuItem>
                      ) : null}
                    </CardMenu>
                  </div>
                  <div className="oracle-plate">
                  <button
                    type="button"
                    className="mt-2 block w-full min-w-0 text-left"
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      setMenuFor(null);
                      setAssignAnchor({ top: rect.top, height: rect.height });
                      setAssignCondition(card.conditionEstimate ?? "");
                      setAssignFinish(card.finish ?? "");
                      setAssignIds([card.id]);
                    }}
                    aria-label={`Set condition and finish for ${card.displayName}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={hasCardFace(card) ? card.frontImageUrl : scryfallNamedImageUrl(card.displayName)}
                      alt={card.displayName}
                      loading="lazy" className="aspect-[63/88] w-full object-contain"
                    />
                    <p className="mt-2 text-sm leading-snug text-white">
                      {professorResults?.has(card.id)&&<span className="mr-1.5 font-semibold tabular-nums text-orange-400">#{professorResults.get(card.id)!+1}</span>}{card.displayName}
                    </p>
                    {game==="magic" && (sort==="artist" || (!!card.artist && (!!browse.artist || !!professorResults || !!query.trim()))) && (
                      <p className="mt-1 text-xs leading-snug text-[var(--text)]">
                        {card.artist ? "Art by " + card.artist : "Artist unavailable"}
                      </p>
                    )}
                    {cardSubtitle(card) ? (
                      <p className="mt-1 text-xs leading-snug text-neutral-500">
                        {cardSubtitle(card)}
                      </p>
                    ) : null}
                    <CardFacts card={card} price={prices ? prices[card.id] : undefined} pricesReady={prices != null} />
                  </button>
                  {game === "magic" && <div className="oracle-frame">
                    <OracleExplain slug={slug} name={card.displayName} oracleId={card.oracleId} image />
                  </div>}
                  </div>
                </li>
              );
            })}
            {gaps.map((row) => {
              const shopKnown = Boolean(stockKey) && stockFor === stockKey;
              const qty = stock[normalizeCardName(row.name)] ?? 0;
              const inStock = shopKnown && qty > 0;
              const held = claimedNames.has(normalizeCardName(row.name));
              return (
                <li
                  key={`gap-${row.cardKey}`}
                  style={{ order: -2 }}
                  className={`binder-card binder-gap min-w-0 overflow-hidden rounded-lg border p-2.5 ${
                    held ? "border-neutral-700 bg-[var(--ink-900)]" : "border-[#3a3328] bg-[#1c1915]"
                  }`}
                >
                  <div className="binder-card-tools">
                    <label>
                    <input
                      type="checkbox"
                      checked={gapSelected.has(row.cardKey)}
                      onChange={() =>
                        setGapSelected((current) => {
                          const next = new Set(current);
                          if (next.has(row.cardKey)) next.delete(row.cardKey);
                          else next.add(row.cardKey);
                          return next;
                        })
                      }
                      className="mt-1 h-4 w-4 shrink-0"
                      aria-label={`Select ${row.name}`}
                    />
                    </label>
                    <BinderCardLabel info={row} />
                    <CardMenu
                      onDark
                      open={menuFor === `gap-${row.cardKey}`}
                      onToggle={() =>
                        setMenuFor((current) => (current === `gap-${row.cardKey}` ? null : `gap-${row.cardKey}`))
                      }
                      label={row.name}
                    >
                      <MenuItem
                        onClick={() => {
                          addGapNames([row.name]);
                          setMenuFor(null);
                        }}
                      >
                        Add 1 copy to binder
                      </MenuItem>
                      {!shopKnown ? (
                        <MenuItem disabled>Checking the shop…</MenuItem>
                      ) : inStock ? (
                        <MenuItem
                          href={`/s/${encodeURIComponent(slug)}/inventory?q=${encodeURIComponent(row.name)}&game=magic&source=inventory`}
                        >
                          Buy from shop
                        </MenuItem>
                      ) : (
                        <MenuItem
                          disabled={notified.has(normalizeCardName(row.name))}
                          onClick={() => {
                            void apiFetch<{skipped:number;paused:boolean}>(`/api/store/${encodeURIComponent(slug)}/inventory/stock-notify`, {
                              method: "POST",
                              body: JSON.stringify({ cardNames: [row.name] }),
                            })
                              .then(({skipped,paused}) => {
                                window.dispatchEvent(new Event("collection-watchlist-changed"));
                                setActionError(skipped?"Alerts for this card are off. Choose Watch again in Watchlist.":paused?"Added to watchlist. Restock emails are paused.":null);
                                if(!skipped)setNotified((current) => new Set(current).add(normalizeCardName(row.name)));
                                setMenuFor(null);
                              })
                              .catch((err) => {
                                setActionError(err instanceof Error ? err.message : "Could not save that alert");
                              });
                          }}
                        >
                          {notified.has(normalizeCardName(row.name)) ? "On watchlist" : "Get notified"}
                        </MenuItem>
                      )}
                    </CardMenu>
                  </div>
                  <div className="oracle-plate">
                  <button
                    type="button"
                    className="relative mt-2 block w-full min-w-0 text-left"
                    onClick={() => {
                      if (held) return;
                      if (inStock) {
                        window.location.assign(
                          `/s/${encodeURIComponent(slug)}/inventory?q=${encodeURIComponent(row.name)}&game=magic&source=inventory`,
                        );
                        return;
                      }
                      addGapNames([row.name]);
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={scryfallNamedImageUrl(row.name)}
                      alt=""
                      loading="lazy" className={`aspect-[63/88] w-full object-contain ${held ? "" : "brightness-75"}`}
                    />

                    <p className="relative mt-2 text-sm leading-snug text-[#f4efe6]">{row.name} <b>×{row.copies??1}</b></p>
                    <p className="relative mt-1 text-[11px] text-[#d9d0c2]">
                      {held ? "Adding…" : inStock ? "In the shop · tap to buy" : "Add 1 copy to binder"}
                    </p>
                  </button>
                  {game === "magic" && <div className="oracle-frame">
                    <OracleExplain slug={slug} name={row.name} oracleId={row.oracleId} image />
                  </div>}
                  </div>
                </li>
              );
            })}
          </ul>

        </>
      )}
      </div>


      {openCard ? (
        <CollectionCardPriceSheet
          slug={slug}
          card={openCard}
          onClose={() => setOpenId(null)}
        />
      ) : null}
      {buildCard ? (
        <BuildDeckDialog
          slug={slug}
          card={buildCard}
          busy={busy}
          frame={frame}
          onClose={() => setBuildCard(null)}
          onBuild={(args) => {
            setBuildCard(null);
            onBuildDeck(args);
          }}
        />
      ) : null}
    </div>
  );
}

const COLOR_WORD: Record<string, string> = {
  W: "white",
  U: "blue",
  B: "black",
  R: "red",
  G: "green",
};

function commanderColorNote(colors: string[]): string {
  const words = colors.map((color) => COLOR_WORD[color] ?? color);
  if (!words.length) return "This card fits any commander.";
  if (words.length === 1) {
    return `The commander has to include ${words[0]}, and can include more colors.`;
  }
  const last = words[words.length - 1];
  return `The commander has to include ${words.slice(0, -1).join(", ")} and ${last}, and can include more colors.`;
}

function BuildDeckDialog({
  slug,
  card,
  busy,
  frame,
  onClose,
  onBuild,
}: {
  slug: string;
  card: CollectionCard;
  busy: boolean;
  frame: { top: number; height: number } | null;
  onClose: () => void;
  onBuild: (args: { commanderName: string; includeName?: string; professor: boolean }) => void;
}) {
  const commanderCard = isCollectionCommander(card);
  const colors = cardManaColors(card.colorIdentity ?? card.colors);
  const colorKey = colors.join(",");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Array<{ name: string; slug: string }>>([]);
  const [loaded, setLoaded] = useState<string|null>(null);
  const loading=!commanderCard && loaded!==query;
  const [chosen, setChosen] = useState(commanderCard ? card.displayName : "");
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(typed.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    if (commanderCard) return;
    let cancelled = false;

    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (colorKey) params.set("colors", colorKey);
    void fetch(`/api/store/${encodeURIComponent(slug)}/deck-builder/commanders/search?${params}`, {
      credentials: "include",
    })
      .then(async (res) => {
        const data = (await res.json()) as {
          results?: Array<{ name: string; slug: string }>;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error ?? "Could not load commanders");
        if (!cancelled) {
          setOptions(data.results ?? []);
          setLoadError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Could not load commanders");
        }
      })
      .finally(() => {
        if (!cancelled) setLoaded(query);
      });
    return () => {
      cancelled = true;
    };
  }, [colorKey, commanderCard, query, slug]);

  const listed =
    chosen && !options.some((row) => row.name === chosen)
      ? [{ name: chosen, slug: chosen }, ...options]
      : options;
  const includeName =
    commanderCard || normalizeCardName(chosen) === normalizeCardName(card.displayName)
      ? undefined
      : card.displayName;
  const scrollY = frame && typeof window !== "undefined" ? window.scrollY : 0;
  const viewTop = (frame?.top ?? 0) + scrollY;

  const start = (professor: boolean) => {
    if (!chosen.trim()) return;
    onBuild({ commanderName: chosen.trim(), includeName, professor });
  };

  return createPortal(
    <div
      className="absolute inset-x-0 z-30 bg-black/55"
      style={{ top: 0, height: typeof document !== "undefined" ? document.documentElement.scrollHeight : "100%" }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-labelledby="build-deck-title"
        className="absolute left-1/2 w-[min(24rem,calc(100%-2rem))] -translate-x-1/2 rounded-xl border border-neutral-700 bg-[var(--ink-900)] p-4 shadow-xl"
        style={{ top: viewTop + 24 }}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="build-deck-title" className="text-sm font-semibold text-white">
          Build a deck with {card.displayName}
        </h2>
        <p className={`mt-2 ${authSubtext}`}>
          {commanderCard
            ? "This card is the commander. The Professor can build the deck, or you can start it yourself."
            : commanderColorNote(colors)}
        </p>
        {commanderCard ? null : (
          <div className="mt-3 space-y-2">
            <input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder="Find a commander"
              className={`${authInput} !mt-0`}
              aria-label="Find a commander"
            />
            <select
              value={chosen}
              onChange={(event) => setChosen(event.target.value)}
              className="h-40 w-full rounded-md border border-neutral-700 bg-[var(--ink-900)] px-2 text-sm text-[var(--text)]"
              aria-label="Commander"
              size={8}
            >
              <option value="">{loading ? "Loading commanders…" : "Choose a commander"}</option>
              {listed.map((row) => (
                <option key={row.slug || row.name} value={row.name}>
                  {row.name}
                </option>
              ))}
            </select>
            {loadError ? <p className="text-xs text-amber-200">{loadError}</p> : null}
            {!loading && !loadError && listed.length === 0 ? (
              <p className={authSubtext}>No commander can play every color on this card.</p>
            ) : null}
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={binderActionButton}
            disabled={busy || !chosen.trim()}
            onClick={() => start(true)}
          >
            Professor build
          </button>
          <button
            type="button"
            className={binderActionButton}
            disabled={busy || !chosen.trim()}
            onClick={() => start(false)}
          >
            Build it myself
          </button>
          <button
            type="button"
            className="inline-flex h-7 items-center rounded-md border border-neutral-700 px-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-300"
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const PIPS = ["W", "U", "B", "R", "G", "C"] as const;
const PIP_LABEL: Record<(typeof PIPS)[number], string> = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
  C: "Colorless",
};

function togglePip(current: string[] | undefined, pip: string): string[] {
  const list = current ?? [];
  return list.includes(pip) ? list.filter((item) => item !== pip) : [...list, pip];
}

function ManaPip({
  pip,
  active,
  onClick,
}: {
  pip: (typeof PIPS)[number];
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={PIP_LABEL[pip]}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-full border ${
        active ? "border-[var(--accent)] bg-neutral-800" : "border-neutral-700 opacity-60"
      }`}
    >

      <span className="binder-pip" data-pip={pip} aria-hidden>
        {pip}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`https://svgs.scryfall.io/card-symbols/${pip}.svg`} alt="" onError={e=>{e.currentTarget.hidden=true}} />
      </span>
    </button>
  );
}

function CardMenu({
  open,
  onToggle,
  label,
  children,
  onDark = false,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  children: ReactNode;
  /** Needed-card tiles sit on a dark face, so the trigger has to stay light. */
  onDark?: boolean;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const frame = useEmbedViewport();
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const button = buttonRef.current;
      if (!button) return;
      const rect = button.getBoundingClientRect();
      const width = Math.min(208, Math.max(0, window.innerWidth - 16));
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
      const top = rect.bottom + 4;
      setBox({
        top: frame ? top + window.scrollY : top,
        left: frame ? left + window.scrollX : left,
        width,
      });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, frame]);

  return (
    <div className="relative ml-auto" data-card-menu="">
      <button
        ref={buttonRef}
        type="button"
        className={`flex h-8 w-8 items-center justify-center rounded-md text-lg leading-none hover:bg-black/10 ${
          onDark ? "text-[#f4efe6]" : "text-neutral-300"
        }`}
        aria-label={`Actions for ${label}`}
        aria-expanded={open}
        onClick={onToggle}
      >
        ⋯
      </button>
      {open && box && typeof document !== "undefined"
        ? createPortal(
            <div
              data-card-menu=""
              className="z-50 max-h-64 overflow-auto rounded-md border border-[#e0d6c4] bg-[#fffdf8] py-1 text-[#14110e] shadow-lg"
              style={{
                position: frame ? "absolute" : "fixed",
                top: box.top,
                left: box.left,
                width: box.width,
              }}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function MenuItem({
  children,
  onClick,
  href,
  disabled,
}: {
  children: string;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
}) {
  const className = `block w-full whitespace-nowrap px-3 py-2 text-left text-sm ${
    disabled ? "text-[#8a7d6d]" : "text-[#14110e] hover:bg-[#f6f1e7]"
  }`;
  if (href && !disabled) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  }
  return (
    <button type="button" className={className} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

const binderActionButton =
  "inline-flex h-7 items-center rounded-md bg-[#f2913d] px-2 text-[11px] font-semibold uppercase tracking-wide text-[#07080c] transition hover:bg-[#ffb06a] disabled:opacity-40";

function BinderActionRow({
  busy,
  sellMode,
  game,
  decks,
  activeDeck,
  cards,
  selected,
  gapSelected,
  gaps,
  allSelected,
  visibleIds,
  gapIds,
  ownedShownCount,
  selectedHasCommander,
  onToggleAll,
  onGapSelected,
  onAddMissing,
  onBuildSelected,
  onSellSelected,
  onRemoveSelected,
  onAddToDeck,
  onAssign,
  assignBusy,
  sort,
  hasProfessorResults,
  onSort,
  onEditDeck,
  onActionError,
}: {
  busy: boolean;
  sellMode: boolean;
  game: CollectionGame;
  decks: CustomerDeckListEntryV1[];
  activeDeck: CustomerDeckListEntryV1 | null;
  cards: CollectionCard[];
  selected: Set<string>;
  gapSelected: Set<string>;
  gaps: {cardKey:string;name:string;copies?:number}[];
  allSelected: boolean;
  visibleIds: string[];
  gapIds: string[];
  ownedShownCount: number;
  selectedHasCommander: boolean;
  onToggleAll: (ids: string[]) => void;
  onGapSelected: (next: Set<string>) => void;
  onAddMissing?: (names: string[]) => void;
  onBuildSelected: () => void;
  onSellSelected: () => void;
  onRemoveSelected: () => void;
  onAddToDeck: () => void;
  onAssign: (rect: { top: number; height: number }) => void;
  assignBusy: boolean;
  sort: CollectionBinderSort;
  hasProfessorResults: boolean;
  onSort: (next: CollectionBinderSort) => void;
  onEditDeck: (targetId: string, ops: object[]) => void;
  onActionError: (message: string) => void;
}) {
  const [expandTools,expand]=useState(false);
  const pickedCount=selected.size+gapSelected.size;
  if(!pickedCount && expandTools)expand(false);
  const hidden = selected.size - visibleIds.filter(id=>selected.has(id)).length;
  return (
    <div data-expanded={expandTools} data-active={pickedCount>0} className="binder-bulk mt-4 flex flex-wrap items-center gap-2 rounded-md border border-neutral-800 bg-[var(--ink-900)]/80 px-2 py-2 backdrop-blur-md">
      <label className="flex items-center gap-2 text-xs text-neutral-300">
        <input
          type="checkbox"
          checked={allSelected}
          onChange={() => {
            onToggleAll(allSelected ? [...selected].filter(id=>!visibleIds.includes(id)) : [...new Set([...selected,...visibleIds])]);
            onGapSelected(allSelected ? new Set([...gapSelected].filter(id=>!gapIds.includes(id))) : new Set([...gapSelected,...gapIds]));
          }}
          className="h-3.5 w-3.5"
        />
        Select all shown
      </label>
      {pickedCount>0&&<button type="button" className="binder-picked" aria-expanded={expandTools} onClick={()=>expand(!expandTools)}>
        {pickedCount} selected <span aria-hidden>{expandTools?"⌃":"⌄"}</span>
      </button>}
      {gaps.some(row=>gapSelected.has(row.cardKey)) ? (
        <button
          type="button"
          className={binderActionButton}
          disabled={busy}
          onClick={() => {
            const names = gaps.filter(row=>gapSelected.has(row.cardKey)).flatMap(row=>Array.from({length:row.copies??1},()=>row.name));
            onAddMissing?.(names);
            onGapSelected(new Set());
          }}
        >
          Add {gaps.reduce((n,row)=>n+(gapSelected.has(row.cardKey)?row.copies??1:0),0)} missing to binder
        </button>
      ) : null}
      {selected.size+gapSelected.size>0&&<button type="button" onClick={()=>{onGapSelected(new Set());onToggleAll([])}} className={binderActionButton}>Clear selection</button>}
      {selected.size>0 && <>
      {sellMode ? null : (
        <button
          type="button"
          className={binderActionButton}
          disabled={busy || !selectedHasCommander}
          data-action="build"
          onClick={onBuildSelected}
        >
          Build a deck
        </button>
      )}
      <button
        type="button"
        className={binderActionButton}
        disabled={busy || selected.size === 0}
        onClick={onSellSelected}
      >
        {sellMode ? "Sell" : "Sell selected"}
      </button>
      {sellMode ? null : (
        <button
          type="button"
          className={binderActionButton}
          disabled={busy || selected.size === 0}
          data-action="remove"
          onClick={onRemoveSelected}
        >
          Remove selected
        </button>
      )}
      {sellMode || !decks.length ? null : (
        <button
          type="button"
          className={binderActionButton}
          disabled={busy || selected.size === 0}
          onClick={onAddToDeck}
        >
          Add to deck
        </button>
      )}
      {sellMode ? null : (
        <button
          type="button"
          className={binderActionButton}
          disabled={busy || assignBusy || selected.size === 0}
          aria-busy={assignBusy}
          onClick={(event) => onAssign(event.currentTarget.getBoundingClientRect())}
        >
          {assignBusy ? "Saving…" : "Set condition"}
        </button>
      )}
      {sellMode || !activeDeck ? null : (
        <button
          type="button"
          className={binderActionButton}
          disabled={busy || selected.size === 0}
          onClick={() => {
            const byName = new Map<string, string>();
            for (const row of activeDeck.roster ?? []) {
              const key = normalizeCardName(row.name);
              if (key && !byName.has(key)) byName.set(key, row.cardKey);
            }
            const ops = cards
              .filter((card) => selected.has(card.id))
              .filter((card) => !activeDeck.commanderName.split(" & ").some(name=>normalizeCardName(name)===normalizeCardName(card.displayName)))
              .map((card) => byName.get(normalizeCardName(card.displayName)))
              .filter((key,i,keys): key is string => Boolean(key)&&keys.indexOf(key)===i)
              .map((cardKey) => ({ op: "removeCard", cardKey }));
            if (!ops.length) {
              onActionError("None of the selected cards are in that deck, apart from the commander.");
              return;
            }
            onEditDeck(activeDeck.deckId, ops);
          }}
        >
          Remove from deck
        </button>
      )}
      </>}
      <label className="ml-auto flex items-center gap-1.5 text-[11px] text-neutral-400">
        Sort
        <select
          value={sort}
          onChange={(event) => onSort(event.target.value as CollectionBinderSort)}
          className="h-7 rounded-md border border-neutral-700 bg-[var(--ink-900)] px-2 text-[11px] text-[var(--text)]"
        >
          {hasProfessorResults&&<option value="professor">Professor results</option>}
          <option value="newest">Newest</option>
          <option value="name">Name</option>
          {game === "magic" && <option value="type">Card type</option>}
          {game === "magic" && <option value="artist">Artist A–Z</option>}
          <option value="set">Set</option>
          <option value="quantity">Quantity</option>
          {game === "magic" ? <option value="color">Color</option> : null}
          {game === "magic" ? <option value="cmc">Mana value</option> : null}
          {game === "magic" ? <option value="rarity">Rarity</option> : null}
        </select>
      </label>
      <span data-gaps={gaps.length>0} className="binder-selection-count text-[11px] text-neutral-500" role="status">
        {ownedShownCount} shown{selected.size+gapSelected.size>0 && <> · {selected.size + gaps.filter(row=>gapSelected.has(row.cardKey)).length} selected</>}{hidden>0&&<b className="text-amber-200"> ({hidden} outside this view)</b>}
        {gaps.length ? ` · ${gaps.reduce((sum,row)=>sum+(row.copies??1),0)} cards needed` : ""}
      </span>
      {sellMode ? null : selected.size > 0 && !selectedHasCommander && game === "magic" ? (
        <span className="basis-full text-[11px] text-neutral-500">
          Include a highlighted commander in the selection to start a deck.
        </span>
      ) : null}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md border px-2 py-1 text-xs font-semibold ${
        active
          ? "border-[#f2913d] bg-[#f2913d] text-[#07080c]"
          : "border-neutral-700 text-neutral-300"
      }`}
    >
      {children}
    </button>
  );
}

function advancedFilterCount(browse: CollectionBrowseFilters): number {
  let n = 0;
  n += browse.rolesAny?.length ?? 0;
  n += browse.abilitiesAny?.length ?? 0;
  n += browse.zonesAny?.length ?? 0;
  n += browse.rarityAny?.length ?? 0;
  if (browse.commanderOnly) n += 1;
  if (browse.format?.trim()) n += 1;
  if (browse.manaCost?.trim()) n += 1;
  if (browse.cmc && browse.cmc !== "all") n += 1;
  if (browse.setName?.trim()) n += 1;
  if (browse.artist?.trim()) n += 1;
  return n;
}

function CollectionFilters({
  game,
  filter,
  commanderCount,
  browse,
  decks,
  deckId,
  missingCount,
  inShop,
  onDeck,
  onChooseDeck,
  onInShop,
  onFilter,
  onBrowse,
}: {
  game: CollectionGame;
  filter: CollectionBinderFilter;
  commanderCount: number;
  browse: CollectionBrowseFilters;
  decks: CustomerDeckListEntryV1[];
  deckId: string;
  missingCount: number;
  inShop: boolean;
  onDeck: (id: string) => void;
  onChooseDeck: () => void;
  onInShop: (next: boolean) => void;
  onFilter: (next: CollectionBinderFilter) => void;
  onBrowse: (patch: CollectionBrowseFilters) => void;
}) {
  const magic = game === "magic";
  const advancedCount = advancedFilterCount(browse);
  const [showAdvanced, setShowAdvanced] = useState(advancedCount > 0);
  return (
    <div className="binder-stage__sheet space-y-4 rounded-lg border border-neutral-800 bg-[var(--ink-900)]/85 p-3 backdrop-blur-md">
      <label className="block text-xs text-neutral-400">
        Show
        <select
          value={filter}
          onChange={(event) => onFilter(event.target.value as CollectionBinderFilter)}
          className={`${authInput} mt-1`}
        >
          <option value="all">All cards</option>
          {deckId ? <option value="missing">Missing ({missingCount})</option> : null}
          {magic ? <option value="commanders">Commanders ({commanderCount})</option> : null}
          <option value="needs_printing">Needs a printing</option>
        </select>
      </label>
      {magic && decks.length ? (
        <div className="block text-xs text-neutral-400">
          Deck
          <button
            type="button"
            onClick={onChooseDeck}
            className={`${authInput} mt-1 w-full truncate text-left`}
          >
            {decks.find((deck) => deck.deckId === deckId)?.deckName ?? "Choose a deck"}
          </button>
          {deckId ? (
            <button
              type="button"
              onClick={() => onDeck("")}
              className="mt-1 text-[11px] font-normal text-neutral-400 underline"
            >
              All cards in the binder
            </button>
          ) : null}
          <span className="mt-1 block text-[11px] font-normal text-neutral-500">
            {deckId
              ? "Cards this deck still needs are listed first."
              : "Choose a deck to see the cards it still needs."}
          </span>
        </div>
      ) : null}
      {magic ? (
        <Chip active={inShop} onClick={() => onInShop(!inShop)}>
          In the shop
        </Chip>
      ) : null}
      {magic ? (
        <>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Commander</p>
            <div className="flex flex-wrap gap-1.5">
              {PIPS.filter((pip) => pip !== "C").map((pip) => (
                <ManaPip
                  key={pip}
                  pip={pip}
                  active={(browse.commanderColors ?? []).includes(pip)}
                  onClick={() => onBrowse({ commanderColors: togglePip(browse.commanderColors, pip) })}
                />
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Color</p>
            <select
              value={browse.colorMode ?? "exact"}
              onChange={(event) => onBrowse({ colorMode: event.target.value as CollectionBrowseFilters["colorMode"] })}
              className={`${authInput} mb-1.5`}
            >
              <option value="exact">Exactly these colors</option>
              <option value="including">Including these colors</option>
              <option value="atmost">At most these colors</option>
            </select>
            <div className="flex flex-wrap gap-1.5">
              {PIPS.map((pip) => (
                <ManaPip
                  key={pip}
                  pip={pip}
                  active={(browse.colors ?? []).includes(pip)}
                  onClick={() => onBrowse({ colors: togglePip(browse.colors, pip) })}
                />
              ))}
            </div>
          </div>
        </>
      ) : null}
      <label className="block text-xs text-neutral-400">
        Finish
        <select
          value={browse.finish ?? "all"}
          onChange={(event) => onBrowse({ finish: event.target.value as CollectionBrowseFilters["finish"] })}
          className={`${authInput} mt-1`}
        >
          <option value="all">All finishes</option>
          <option value="nonfoil">Non-foil</option>
          <option value="foil">Foil</option>
          <option value="etched">Etched</option>
        </select>
      </label>
      <div>
        <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Condition</p>
        <div className="flex flex-wrap gap-1.5">
          {[
            ["near mint", "NM"],
            ["lightly played", "LP"],
            ["moderately played", "MP"],
            ["heavily played", "HP"],
            ["damaged", "DMG"],
          ].map(([id, label]) => (
            <Chip
              key={id}
              active={(browse.conditionAny ?? []).includes(id)}
              onClick={() => onBrowse({ conditionAny: togglePip(browse.conditionAny, id) })}
            >
              {label}
            </Chip>
          ))}
        </div>
      </div>
      {magic ? (
        <>
          <label className="block text-xs text-neutral-400">
            Card text
            <input
              value={browse.rulesText ?? ""}
              onChange={(event) => onBrowse({ rulesText: event.target.value })}
              placeholder="draw a card"
              className={`${authInput} mt-1`}
            />
          </label>
          <label className="block text-xs text-neutral-400">
            Type line
            <input
              value={browse.typeLine ?? ""}
              onChange={(event) => onBrowse({ typeLine: event.target.value })}
              placeholder="Creature, Instant…"
              className={`${authInput} mt-1`}
            />
          </label>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Price</p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["any", "Any", undefined, undefined],
                  ["under1", "Under $1", undefined, 0.99],
                  ["1-5", "$1–$5", 1, 5],
                  ["5-20", "$5–$20", 5, 20],
                  ["20", "$20+", 20, undefined],
                ] as const
              ).map(([id, label, min, max]) => (
                <Chip
                  key={id}
                  active={(browse.listPriceMin ?? undefined) === min && (browse.listPriceMax ?? undefined) === max}
                  onClick={() => onBrowse({ listPriceMin: min, listPriceMax: max })}
                >
                  {label}
                </Chip>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAdvanced((open) => !open)}
            className="flex items-center gap-2 text-xs font-medium text-neutral-400 transition hover:text-neutral-200"
            aria-expanded={showAdvanced}
          >
            <span className="text-[11px] uppercase tracking-wide">Advanced filters</span>
            <span aria-hidden>{showAdvanced ? "▾" : "▸"}</span>
            {!showAdvanced && advancedCount > 0 ? (
              <span className="rounded-full bg-[#f2913d] px-2 py-0.5 text-[10px] text-[#07080c]">
                {advancedCount} active
              </span>
            ) : null}
          </button>
          {showAdvanced ? (
          <div className="space-y-4 rounded-lg border border-neutral-800 bg-neutral-950/40 p-3">
          <label className="block text-xs text-neutral-400">
            Artist
            <input
              value={browse.artist ?? ""}
              onChange={(event) => onBrowse({ artist: event.target.value })}
              placeholder="Illustrator name"
              className={`${authInput} mt-1`}
            />
          </label>
          <label className="block text-xs text-neutral-400">
            Set
            <input
              value={browse.setName ?? ""}
              onChange={(event) => onBrowse({ setName: event.target.value })}
              placeholder="Set name"
              className={`${authInput} mt-1`}
            />
          </label>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Deck building</p>
            <div className="flex flex-wrap gap-1.5">
              <Chip active={Boolean(browse.commanderOnly)} onClick={() => onBrowse({ commanderOnly: !browse.commanderOnly })}>
                Can be your commander
              </Chip>
            </div>
          </div>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Deck roles</p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["ramp", "Ramp"],
                  ["draw", "Draw"],
                  ["removal", "Removal"],
                  ["counter", "Counter"],
                  ["tutor", "Tutor"],
                  ["board-wipe", "Board wipe"],
                  ["reanimation", "Reanimation"],
                  ["graveyard-hate", "Graveyard hate"],
                ] as const
              ).map(([id, label]) => (
                <Chip
                  key={id}
                  active={(browse.rolesAny ?? []).includes(id)}
                  onClick={() => onBrowse({ rolesAny: togglePip(browse.rolesAny, id) })}
                >
                  {label}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Ability structure</p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["triggered", "Triggered"],
                  ["activated", "Activated"],
                  ["static", "Static"],
                  ["replacement", "Replacement"],
                  ["modal", "Modal"],
                  ["loyalty", "Loyalty"],
                  ["spell_effect", "Spell effect"],
                ] as const
              ).map(([id, label]) => (
                <Chip
                  key={id}
                  active={(browse.abilitiesAny ?? []).includes(id)}
                  onClick={() => onBrowse({ abilitiesAny: togglePip(browse.abilitiesAny, id) })}
                >
                  {label}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Zone interaction</p>
            <div className="flex flex-wrap gap-1.5">
              {["hand", "library", "graveyard", "battlefield", "exile", "stack"].map((zone) => (
                <Chip
                  key={zone}
                  active={(browse.zonesAny ?? []).includes(zone)}
                  onClick={() => onBrowse({ zonesAny: togglePip(browse.zonesAny, zone) })}
                >
                  {zone[0]!.toUpperCase() + zone.slice(1)}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Rarity</p>
            <div className="flex flex-wrap gap-1.5">
              {["common", "uncommon", "rare", "mythic"].map((id) => (
                <Chip
                  key={id}
                  active={(browse.rarityAny ?? []).includes(id)}
                  onClick={() => onBrowse({ rarityAny: togglePip(browse.rarityAny, id) })}
                >
                  {id[0]!.toUpperCase() + id.slice(1)}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Format</p>
            <div className="flex flex-wrap gap-1.5">
              {[
                ["", "Any"],
                ["commander", "Commander"],
                ["modern", "Modern"],
                ["pioneer", "Pioneer"],
                ["standard", "Standard"],
                ["legacy", "Legacy"],
                ["pauper", "Pauper"],
              ].map(([id, label]) => (
                <Chip key={id || "any"} active={(browse.format ?? "") === id} onClick={() => onBrowse({ format: id })}>
                  {label}
                </Chip>
              ))}
            </div>
          </div>
          <label className="block text-xs text-neutral-400">
            Mana cost
            <input
              value={browse.manaCost ?? ""}
              onChange={(event) => onBrowse({ manaCost: event.target.value })}
              placeholder={"{W}{W}"}
              className={`${authInput} mt-1`}
            />
          </label>
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Mana value</p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", "Any"],
                  ["0-2", "0–2"],
                  ["3-4", "3–4"],
                  ["5+", "5+"],
                ] as const
              ).map(([id, label]) => (
                <Chip key={id} active={(browse.cmc ?? "all") === id} onClick={() => onBrowse({ cmc: id })}>
                  {label}
                </Chip>
              ))}
            </div>
          </div>
          </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
