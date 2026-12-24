"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { useCustomer } from "@/context/CustomerContext";
import {
  DEFAULT_INVENTORY_FILTERS,
  InventoryCardGrid,
  inventoryGameLabel,
  InventoryFilterBar,
  InventoryGameSourceBar,
  InventoryResultsToolbar,
  sortInventoryCards,
  appendInventoryColorParams,
  catalogSupportsGame,
  inventoryColorFiltersActive,
  legacyColorToFilterPatch,
  type InventoryFilterState,
  type InventoryGridCard,
} from "@/components/store-inventory/InventoryBrowseUI";
import { StoreClerkChat } from "@/components/store-inventory/StoreClerkChat";
import { ClerkDeckPanel } from "@/components/store-inventory/ClerkDeckPanel";
import {
  ClerkPicksPanel,
  type ClerkPickCard,
} from "@/components/store-inventory/ClerkPicksPanel";
import { CartJumpButton } from "@/components/store-inventory/CartJumpButton";
import { GatheringDesk } from "@/components/store-inventory/GatheringDesk";import { InventoryDecklistImport } from "@/components/store-inventory/InventoryDecklistImport";
import type { GatheringCard } from "@/components/store-inventory/clerk-gathering";
import { gatheringCardToCartLine } from "@/components/store-inventory/clerk-gathering";
import type { ClerkDeckList } from "@/lib/store-inventory/clerk-types";
import { appendClerkSearchBaseParam, appendInventoryBrowseParams } from "@/lib/store-inventory/inventory-browse-filter-params";
import type { StoreInventorySemanticFilter } from "@/lib/deck-builder/store-inventory-semantic";
import {
  isAllowedSinglesParentOrigin,
  isEmbeddedSinglesFrame,
  postToSinglesParent,
  reportSinglesContentHeight,
  setEmbedViewport,
  TGL_SINGLES_SOURCE,
  type EmbedFrameViewport,
  type TglSinglesInboundMessage,
} from "@/lib/store-inventory/singles-embed-bridge";
import {
  InventoryCardDetail,
  type InventoryCardDetailData,
} from "@/components/store-inventory/InventoryCardDetail";
import { EmbedPinned } from "@/components/store-inventory/EmbedPinned";
import {
  inventoryUiPathQuery,
  inventoryUiStateFromSearchParams,
} from "@/lib/store-inventory/inventory-ui-url-state";
import { useCart } from "@/hooks/useCart";
import { revealInventoryPage } from "./inventory-page-scroll";
import "./inventory-browse.css";
import { usePile } from "@/hooks/usePile";

const BROWSE_PAGE_SIZE = 48;

function titleFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

type BrowseResponse = {
  items: InventoryGridCard[];
  total: number;
  page: number;
  totalPages: number;
  facets: {
    games: Record<string, number>;
    commanders: number;
    inStock: number;
  };
};

async function parseBrowseJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(
      res.ok
        ? "Invalid inventory response"
        : text.slice(0, 120) || `HTTP ${res.status}`,
    );
  }
}

function browseFiltersActive(_filters: InventoryFilterState, _committedQ: string): boolean {
  return true;
}


function manaColors(colors: string[]): InventoryFilterState["selectedColors"] {
  return colors.filter((c): c is InventoryFilterState["selectedColors"][number] =>
    ["W", "U", "B", "R", "G", "C"].includes(c),
  );
}

function clerkGameToBrowseGame(game?: string): InventoryFilterState["game"] {
  if (game === "pokemon") return "pokemon";
  if (game === "riftbound") return "riftbound";
  return "magic";
}

function browseEmptyMessage(
  filters: InventoryFilterState,
  data: BrowseResponse | null,
): string {
  if (filters.source === "catalog") return "No printings match your search.";
  if (data?.facets?.inStock === 0) {
    return "No catalog inventory linked yet. Import TCGplayer or Shopify stock in admin, then run the inventory crosswalk.";
  }
  // facets.games omits games with no browseable rows instead of reporting 0, so
  // a missing key means the store has nothing of that game in stock.
  if (data && (data.facets?.games?.[filters.game] ?? 0) === 0) {
    return `This store has no ${inventoryGameLabel(filters.game)} cards in stock right now.`;
  }
  if (inventoryColorFiltersActive(filters) && data?.total === 0) {
    return "No cards match this color filter yet. Color data comes from Scryfall — run Admin → Deck Builder → Inventory crosswalk sync to link more cards.";
  }
  return "No cards match your search.";
}

type OpenCardState = {
  card: InventoryGridCard;
  detail?: InventoryCardDetailData;
  /** This card's URL was pushed onto history, so Close goes Back. */
  pushed: boolean;
};

function detailToGridCard(d: InventoryCardDetailData): InventoryGridCard {
  return {
    inventoryItemId: d.inventoryItemId ?? "",
    name: d.name,
    imageProxyUrl: d.imageProxyUrl,
    qty: d.qty ?? 0,
    listPrice: d.listPrice,
    setName: d.setName,
    cardNumber: d.collectorNumber,
    condition: d.condition,
    rarity: d.rarity,
    manaCost: d.manaCost,
    typeLine: d.typeLine,
    oracleText: d.oracleText,
    colorIdentity: d.colorIdentity ?? [],
    finishLabel: d.finishLabel ?? undefined,
    isFoil: d.isFoil,
    onlineQty: d.quantityOnline,
    cardLinkKey: d.cardLinkKey,
    versions: d.versions,
  };
}

export function StoreInventoryApp({
  slug,
  storeName: storeNameProp,
  logoUrl: initialLogo,
  initialSearch = "",
  initialCardKey,
}: {
  slug: string;
  storeName?: string;
  logoUrl?: string | null;
  /** Query string from the server render, so the first client render matches it. */
  initialSearch?: string;
  /** Direct card link (/s/[slug]/c/[key]): open this card over the list. */
  initialCardKey?: string;
}) {
  const { customer } = useCustomer();
  const [storeLogo, setStoreLogo] = useState(initialLogo);
  const [storeName, setStoreName] = useState(storeNameProp ?? titleFromSlug(slug));
  const [initialUi] = useState(() =>
    inventoryUiStateFromSearchParams(new URLSearchParams(initialSearch)),
  );
  const [filters, setFilters] = useState<InventoryFilterState>(initialUi.filters);
  const [committedQ, setCommittedQ] = useState(initialUi.filters.q);
  const [page, setPage] = useState(initialUi.page);
  const requestedPage = useRef<number | null>(null);
  const resultsHeading = useRef<HTMLDivElement>(null);
  const resultsPane = useRef<HTMLDivElement>(null);
  const urlSyncReady = useRef(false);
  const zeroRetryKey = useRef<string | null>(null);
  const [data, setData] = useState<BrowseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [highlightIds, setHighlightIds] = useState<Set<string>>(new Set());
  /** Shopper-facing “Results for: …” label; cleared on each new search. */
  const [resultsLabel, setResultsLabel] = useState<string | null>(initialUi.asked ?? null);
  const [embedded, setEmbedded] = useState(false);
  /** Set once the store page's bridge script reports where the frame is on screen. */
  const [parentViewport, setParentViewport] = useState<EmbedFrameViewport | null>(null);
  const parentSized = embedded && parentViewport != null;

  function changePage(next: number) {
    if (loading || !data || next < 1 || next > data.totalPages || next === page) return;
    requestedPage.current = next;
    setPage(next);
  }

  // Only explicit page turns should move focus. Search, filters, restores and
  // closing a card keep their existing position.
  useLayoutEffect(() => {
    if (requestedPage.current == null) return;
    if (error || requestedPage.current !== page) {
      requestedPage.current = null;
      return;
    }
    if (loading || data?.page !== page || !resultsHeading.current || !resultsPane.current) return;
    requestedPage.current = null;
    revealInventoryPage(
      resultsHeading.current,
      resultsPane.current,
      parentSized ? "parent" : window.matchMedia("(min-width: 1024px)").matches ? "desktop" : "phone",
      () => postToSinglesParent({ source: TGL_SINGLES_SOURCE, type: "scroll" }),
    );
  }, [data, error, loading, page, parentSized]);


  const [openCard, setOpenCard] = useState<OpenCardState | null>(null);
  const openCardRef = useRef<OpenCardState | null>(null);
  openCardRef.current = openCard;
  const [clerkDeck, setClerkDeck] = useState<ClerkDeckList | null>(null);
  const [clerkPicks, setClerkPicks] = useState<ClerkPickCard[]>([]);
  const [professorOpen, setProfessorOpen] = useState(false);
  const [queryBase, setQueryBase] = useState<StoreInventorySemanticFilter | undefined>(
    initialUi.queryBase,
  );
  const queryBaseKey = queryBase ? JSON.stringify(queryBase) : "";
  const cart = useCart(slug);
  const pile = usePile(slug);
  const migratedPile = useRef<string>("");
  useEffect(() => {
    const scope=JSON.stringify([slug,customer?.id]);
    if (!cart.ready || !pile.cards.length || migratedPile.current===scope) return;
    migratedPile.current=scope;
    const present=new Set(cart.lines.map(line=>line.inventoryItemId));
    const additions=pile.cards.flatMap(card=>{
      if(present.has(card.inventoryItemId))return [];
      const line=gatheringCardToCartLine(card as GatheringCard);
      return line?[{...line,quantity:1}]:[];
    });
    // Never discard the old pile on a failed or conflicting cart save.
    void cart.addMany(additions).then(saved=>{if(saved)pile.clear()});
  }, [cart, pile, slug, customer?.id]);

  const shownPicks = useMemo(
    () => sortInventoryCards(clerkPicks, filters.sortBy),
    [clerkPicks, filters.sortBy],
  );
  const cartQtyById = useMemo(() => {
    const quantities = new Map<string, number>();
    for (const line of cart.lines) {
      quantities.set(line.inventoryItemId, line.quantity);
    }
    return quantities;
  }, [cart.lines]);
  const cartIds = useMemo(() => new Set(cartQtyById.keys()), [cartQtyById]);

  function addCardToCart(card: GatheringCard) {
    const line = gatheringCardToCartLine(card);
    if (line) cart.add(line);
  }

  function addManyToCart(cards: Array<GatheringCard & { addQuantity?: number }>) {
    for (const card of cards) {
      const line = gatheringCardToCartLine(card);
      if (!line) continue;
      const copies = Math.max(1, Math.trunc(card.addQuantity ?? 1) || 1);
      cart.add({
        ...line,
        quantity: copies,
      });
    }
  }

  function toggleCart(card: GatheringCard) {
    const line = gatheringCardToCartLine(card);
    if (line) cart.add(line);
  }
  const [retryNonce, setRetryNonce] = useState(0);
  useEffect(() => {
    const refreshAfterHold = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === slug) setRetryNonce(n => n + 1);
    };
    window.addEventListener("counter-hold-created", refreshAfterHold);
    return () => window.removeEventListener("counter-hold-created", refreshAfterHold);
  }, [slug]);
  const [filtersCollapsed, setFiltersCollapsed] = useState(false);
  // On a phone the detailed filters (text, type, colours, mana) start folded away, so the first
  // screen is the store's name, the search box and cards. Wide screens always show them.
  const [phoneFiltersOpen, setPhoneFiltersOpen] = useState(false);

  const apiBase = `/api/store/${encodeURIComponent(slug)}`;

  const [textQueryFilters, setTextQueryFilters] = useState({
    rulesText: "",
    typeLine: "",
    manaCost: "",
  });

  useEffect(() => {
    const handle = setTimeout(() => {
      setTextQueryFilters((prev) => {
        const next = {
          rulesText: filters.rulesText.trim(),
          typeLine: filters.typeLine.trim(),
          manaCost: filters.manaCost.trim(),
        };
        if (
          prev.rulesText === next.rulesText &&
          prev.typeLine === next.typeLine &&
          prev.manaCost === next.manaCost
        ) {
          return prev;
        }
        return next;
      });
    }, 400);
    return () => clearTimeout(handle);
  }, [filters.rulesText, filters.typeLine, filters.manaCost]);

  useEffect(() => {
    if (storeNameProp) {
      setStoreName(storeNameProp);
      return;
    }

    const controller = new AbortController();
    fetch(`${apiBase}`, { signal: controller.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) return;
        setStoreLogo(body.store?.logoUrl);
        setStoreName(body.store?.name ?? titleFromSlug(slug));
      })
      .catch(() => {
        /* keep slug-based title */
      });

    return () => controller.abort();
  }, [apiBase, slug, storeNameProp]);

  const pathQuery = useMemo(
    () => inventoryUiPathQuery({ filters, page, queryBase, asked: resultsLabel }),
    [filters, page, queryBase, resultsLabel],
  );
  const pathQueryRef = useRef(pathQuery);
  pathQueryRef.current = pathQuery;
  /** The store page's bridge has sent its address; from then on it owns the visible URL. */
  const parentApplied = useRef(false);
  const [cardMissing, setCardMissing] = useState(false);
  const openCardKey = openCard?.card.cardLinkKey;

  const postParentState = useCallback(
    (mode: "push" | "replace", cardKey?: string) => {
      postToSinglesParent({
        source: "tgl-singles",
        type: "state",
        mode,
        pathQuery: inventoryUiPathQuery({
          filters,
          page,
          queryBase,
          asked: resultsLabel,
          cardKey,
        }),
      });
    },
    [filters, page, queryBase, resultsLabel],
  );

  const setCardUrl = useCallback(
    (key: string | undefined, mode: "push" | "replace") => {
      if (parentApplied.current) {
        postParentState(mode, key);
        return;
      }
      const path = key
        ? `/s/${encodeURIComponent(slug)}/c/${encodeURIComponent(key)}`
        : `/s/${encodeURIComponent(slug)}/inventory`;
      const url = `${path}${pathQueryRef.current}`;
      if (mode === "push") window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [postParentState, slug],
  );

  const openCardByKey = useCallback(
    async (key: string, mode: "push" | "replace" | "none") => {
      setCardMissing(false);
      try {
        const res = await fetch(
          `${apiBase}/inventory/card?key=${encodeURIComponent(key)}`,
          { cache: "no-store" },
        );
        if (!res.ok) throw new Error("not found");
        const detail = (await res.json()) as InventoryCardDetailData;
        if (!detail.inventoryItemId) throw new Error("not found");
        const replacingPushed = mode === "replace" && Boolean(openCardRef.current?.pushed);
        setOpenCard({
          card: detailToGridCard(detail),
          detail,
          pushed: mode === "push" || replacingPushed,
        });
        if (mode !== "none") setCardUrl(key, mode);
      } catch {
        setCardMissing(true);
      }
    },
    [apiBase, setCardUrl],
  );
  const openCardByKeyRef = useRef(openCardByKey);
  openCardByKeyRef.current = openCardByKey;

  /** Tile click: the window opens at once from the data the grid already has. */
  function openCardInPlace(card: InventoryGridCard) {
    setCardMissing(false);
    const key = card.cardLinkKey;
    setOpenCard({ card, pushed: Boolean(key) });
    if (key) setCardUrl(key, "push");
  }

  function closeCard() {
    const open = openCardRef.current;
    setOpenCard(null);
    if (open?.pushed) {
      window.history.back();
      return;
    }
    setCardUrl(undefined, "replace");
  }

  const applyPathQuery = useCallback((incoming: string) => {
    const next = inventoryUiStateFromSearchParams(new URLSearchParams(incoming));
    const withoutCard = inventoryUiPathQuery({
      filters: next.filters,
      page: next.page,
      queryBase: next.queryBase,
      asked: next.asked,
    });
    if (withoutCard !== pathQueryRef.current) {
      setFilters(next.filters);
      setCommittedQ(next.filters.q);
      setPage(next.page);
      setQueryBase(next.queryBase);
      setResultsLabel(next.asked ?? null);
      setClerkPicks([]);
      setClerkDeck(null);
    }
    const open = openCardRef.current;
    if (next.cardKey) {
      if (open?.card.cardLinkKey !== next.cardKey) {
        void openCardByKeyRef.current(next.cardKey, "none");
      }
    } else if (open) {
      setOpenCard(null);
    }
  }, []);

  useEffect(() => {
    const isEmbedded = isEmbeddedSinglesFrame();
    setEmbedded(isEmbedded);
    if (!isEmbedded) return;
    function onMessage(event: MessageEvent) {
      if (!isAllowedSinglesParentOrigin(event.origin)) return;
      const message = event.data as TglSinglesInboundMessage | null;
      if (!message || message.source !== TGL_SINGLES_SOURCE) return;
      if (message.type === "viewport") {
        if (Number.isFinite(message.top) && Number.isFinite(message.height)) {
          setEmbedViewport({ top: message.top, height: message.height });
          setParentViewport((prev) => prev ?? { top: message.top, height: message.height });
        }
        return;
      }
      if (typeof message.pathQuery === "string") {
        parentApplied.current = true;
        applyPathQuery(message.pathQuery);
      }
    }
    window.addEventListener("message", onMessage);
    postToSinglesParent({ source: TGL_SINGLES_SOURCE, type: "ready" });
    return () => window.removeEventListener("message", onMessage);
  }, [applyPathQuery]);

  useEffect(() => {
    if (!initialCardKey) return;
    void openCardByKeyRef.current(initialCardKey, "none");
  }, [initialCardKey]);

  // Back/Forward between the list and a card opened in place.
  useEffect(() => {
    function onPopState() {
      const match = window.location.pathname.match(/\/c\/([^/]+)\/?$/);
      const open = openCardRef.current;
      if (match) {
        const key = decodeURIComponent(match[1]!);
        if (open?.card.cardLinkKey !== key) void openCardByKeyRef.current(key, "none");
      } else if (open) {
        setOpenCard(null);
      }
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!embedded) return;
    reportSinglesContentHeight(true);
    const timer = window.setInterval(() => reportSinglesContentHeight(), 500);
    return () => window.clearInterval(timer);
  }, [embedded, parentSized, data, filters, page, resultsLabel, openCard]);

  useEffect(() => {
    const next = filters.q.trim();
    if (next === committedQ) return;
    const timer = setTimeout(() => {
      setCommittedQ(next);
      setPage(1);
    }, 500);
    return () => clearTimeout(timer);
  }, [filters.q, committedQ]);

  // Keep the address bar in sync with filters/page. The frame's own URL is kept
  // too, so opening a card (or reloading the frame) never starts from a stale query.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!urlSyncReady.current) {
      urlSyncReady.current = true;
      return;
    }
    const next = `${window.location.pathname}${pathQuery}`;
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.replaceState(window.history.state, "", next);
    }
    if (parentApplied.current) postParentState("replace", openCardKey);
  }, [pathQuery, openCardKey, postParentState]);

  useEffect(() => {
    if (!data?.facets?.games) return;
    if ((data.facets.games[filters.game] ?? 0) > 0) return;
    const first = Object.entries(data.facets.games)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!first || first === filters.game) return;
    setFilters((f) => ({
      ...f,
      game: first,
      source: first === "magic" ? f.source : "inventory",
      cardType: first === "magic" ? f.cardType : "all",
    }));
    setPage(1);
  }, [data?.facets?.games, filters.game]);

  useEffect(() => {
    const query = committedQ.trim();
    const browseActive = browseFiltersActive(filters, query);
    if (!browseActive) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    let timedOut = false;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 180_000);

    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      page: String(page),
      limit: String(BROWSE_PAGE_SIZE),
      game: filters.game,
      type: filters.cardType,
      source: filters.source,
    });
    appendInventoryColorParams(params, filters);
    appendInventoryBrowseParams(params, { ...filters, ...textQueryFilters }, query);
    appendClerkSearchBaseParam(params, queryBase);

    fetch(`${apiBase}/inventory/browse?${params}`, {
      signal: controller.signal,
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (r) => {
        const body = await parseBrowseJson(r);
        if (!r.ok) throw new Error(String(body.error ?? "Failed to load inventory"));
        return body as BrowseResponse;
      })
      .then((body) => {
        if (cancelled) return;
        setData(body);
        // Zero-result retry: drop the loosest constraint once per query and say what changed.
        const retryKey = `${committedQ}|${filters.listPriceMin}|${filters.listPriceMax}|${filters.format}|${filters.rarityAny.join(",")}|${filters.conditionAny.join(",")}`;
        if (
          body.total === 0 &&
          page === 1 &&
          zeroRetryKey.current !== retryKey
        ) {
          zeroRetryKey.current = retryKey;
          if (filters.listPriceMax != null || filters.listPriceMin != null) {
            setResultsLabel((prev) =>
              prev ? `${prev} · price filter relaxed` : "Price filter relaxed",
            );
            setFilters((f) => ({ ...f, listPriceMax: null, listPriceMin: null }));
          } else if (filters.conditionAny.length) {
            setResultsLabel((prev) =>
              prev ? `${prev} · condition filter dropped` : "Condition filter dropped",
            );
            setFilters((f) => ({ ...f, conditionAny: [] }));
          } else if (filters.rarityAny.length) {
            setResultsLabel((prev) =>
              prev ? `${prev} · rarity filter dropped` : "Rarity filter dropped",
            );
            setFilters((f) => ({ ...f, rarityAny: [] }));
          } else if (filters.format) {
            setResultsLabel((prev) =>
              prev ? `${prev} · format filter dropped` : "Format filter dropped",
            );
            setFilters((f) => ({ ...f, format: "" }));
          }
        }
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof Error && e.name === "AbortError") {
          if (timedOut) {
            setError(
              "Inventory is taking longer than expected. Try again — card images load separately and won't block results.",
            );
          }
          return;
        }
        setError(e instanceof Error ? e.message : "Load failed");
      })
      .finally(() => {
        clearTimeout(timeout);
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [
    apiBase,
    page,
    filters.game,
    filters.source,
    filters.cardTypes.join(","),
    filters.oracleActions.join(","),
    filters.primitiveActions.join(","),
    filters.primitiveActionMode,
    filters.abilityTypes.join(","),
    filters.zones.join(","),
    filters.semanticOwners.join(","),
    filters.manaValuePreset,
    filters.selectedColors.join(","),
    filters.colorCount,
    filters.colorMode,
    filters.commanderColors.join(","),
    filters.cardType,
    filters.sortBy,
    filters.finish,
    filters.channel,
    filters.pokemonTypes.join(","),
    filters.pokemonCards.join(","),
    filters.pokemonStages.join(","),
    filters.pokemonTrainers.join(","),
    textQueryFilters.rulesText,
    textQueryFilters.typeLine,
    filters.typeLinePartial,
    textQueryFilters.manaCost,
    filters.listPriceMin,
    filters.listPriceMax,
    filters.format,
    filters.setName,
    filters.rarityAny.join(","),
    filters.conditionAny.join(","),
    committedQ,
    queryBaseKey,
    retryNonce,
  ]);

  const commitSearch = useCallback((q: string) => {
    const next = q.trim();
    setCommittedQ(next);
    setPage(1);
  }, []);

  function patchFilters(next: Partial<InventoryFilterState>) {
    setFilters((f) => {
      const merged = { ...f, ...next };
      // The clerk switches games without touching the source, which would
      // otherwise strand a catalog browse on a game the catalog has no data for.
      if (!catalogSupportsGame(merged.game)) merged.source = "inventory";
      if (next.game != null && next.game !== "pokemon") {
        merged.pokemonTypes = [];
        merged.pokemonCards = [];
        merged.pokemonStages = [];
        merged.pokemonTrainers = [];
      }
      return merged;
    });
    if (next.q != null) {
      setCommittedQ(next.q.trim());
    }
    if (
      next.q != null ||
      next.game != null ||
      next.source != null ||
      next.selectedColors != null ||
      next.colorCount != null ||
      next.colorMode != null ||
      next.commanderColors != null ||
      next.cardType != null ||
      next.cardTypes != null ||
      next.oracleActions != null ||
      next.primitiveActions != null ||
      next.primitiveActionMode != null ||
      next.abilityTypes != null ||
      next.zones != null ||
      next.semanticOwners != null ||
      next.manaValuePreset != null ||
      next.sortBy != null ||
      next.finish != null ||
      next.channel != null ||
      next.rulesText != null ||
      next.typeLine != null ||
      next.typeLinePartial != null ||
      next.manaCost != null ||
      next.pokemonTypes != null ||
      next.pokemonCards != null ||
      next.pokemonStages != null ||
      next.pokemonTrainers != null ||
      next.listPriceMin != null ||
      next.listPriceMax != null ||
      next.format != null ||
      next.setName != null ||
      next.rarityAny != null ||
      next.conditionAny != null
    ) {
      setPage(1);
    }
  }

  return (
    <div
      data-singles-root
      className={`storefront-theme lodge-singles flex flex-col bg-neutral-950 text-[var(--text)] ${
        parentSized ? "" : "min-h-screen lg:h-dvh lg:overflow-hidden"
      }`}
      // The inline background/colour that used to sit here was a hard-coded
      // pure grey, which overrode the themed class and pinned this page to the
      // old palette. The class alone is enough; the belt-and-braces literal was
      // added for an iPad Safari CSS-chunk failure that the plain-CSS grid
      // rules above already cover.
      style={{ backgroundColor: "var(--ink-850)" }}
    >
      <a
        href="#inventory-results"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-[var(--accent)] focus:px-3 focus:py-2 focus:text-[var(--ink-900)]"
      >
        Skip to results
      </a>
      <div className="shrink-0 px-4 pt-3">
        <CustomerStoreNavV1 slug={slug} storeName={storeName} logoUrl={storeLogo} active="shop" loggedIn={Boolean(customer)} />
      </div>
      {/* Embedded in the store Singles page: hide duplicate title. Direct visits get a back link. */}
      {!embedded ? (
        <header className="shrink-0 px-3 pt-3">
          <a
            href={slug === "the-game-lodge" ? "https://thegamelodge.store/pages/singles" : `/s/${encodeURIComponent(slug)}`}
            className="text-xs text-neutral-400 underline decoration-neutral-600 underline-offset-2 hover:text-neutral-200"
          >
            Back to {storeName}
          </a>
          <h1 className="mt-1 text-lg font-semibold text-neutral-100 lg:hidden">{storeName}</h1>
          <p className="text-xs text-neutral-400 lg:hidden">
            Singles in stock. Open a card for details, or tap Add.
          </p>
        </header>
      ) : (
        <p className="shrink-0 px-3 pt-2 text-xs text-neutral-400">
          {slug === "the-game-lodge"
            ? "Pickup at the Lodge, Lebanon TN. Reserve online, pay in store or now."
            : `Browse singles at ${storeName}. Select a card to view its availability.`}
        </p>
      )}
      <main
        className={`inventory-page-grid grid min-h-0 flex-1 grid-cols-1 gap-3 px-3 py-3 ${
          parentSized ? "" : "lg:overflow-hidden"
        } ${
          filtersCollapsed ? "inventory-filters-collapsed" : ""
        } ${cart.count === 0 ? "inventory-cart-collapsed" : ""}`}
      >
        {filtersCollapsed ? null : (
        <div
          id="inventory-search-filters"
          className={`min-h-0 min-w-0 space-y-2 ${parentSized ? "" : "lg:overflow-y-auto lg:pr-1"}`}
        >
            <InventoryGameSourceBar
              filters={filters}
              onChange={patchFilters}
              facets={data?.facets}
              showGame={
                Object.values(data?.facets?.games ?? {}).filter((n) => n > 0).length > 1
              }
              showBrowse={false}
            />
            <StoreClerkChat
              shopCards={loading?undefined:data?.items}
              onProfessorToggle={setProfessorOpen}
              slug={slug}
              storeName={storeName}
              filters={filters}
              variant="queryBar"
              seedQuery={filters.q}
              onAddToGathering={addCardToCart}
              onApplyClerk={(clerk) => {
            if (clerk.keepFilters && !clerk.deckList) {
              setHighlightIds(new Set(clerk.highlightIds ?? []));
              setClerkPicks(clerk.picks ?? []);
              return;
            }
            if (clerk.clearSearch && !clerk.deckList && !clerk.browseFilterPatch) {
              setQueryBase(undefined);
              setClerkDeck(null);
              setClerkPicks([]);
              setHighlightIds(new Set());
              setResultsLabel(null);
              setData(null);
              patchFilters({ q: "" });
              return;
            }
            if (clerk.deckList) {
              setClerkDeck(clerk.deckList);
              setClerkPicks([]);
              setQueryBase(undefined);
              patchFilters({
                q: "",
                game: clerkGameToBrowseGame(clerk.deckList.game),
                selectedColors: [],
                colorCount: "all",
                cardType: "all",
              });
              setResultsLabel(
                clerk.deckList.game === "magic"
                  ? `${clerk.deckList.archetype} — ${clerk.deckList.mainDeckCount ?? clerk.deckList.inStockCards}/99 maindeck from stock`
                  : `${clerk.deckList.archetype} — ${clerk.deckList.inStockCards} deck cards highlighted below`,
              );
              if (clerk.highlightIds?.length) {
                setHighlightIds(new Set(clerk.highlightIds));
              }
              return;
            }

            setClerkDeck(null);
            const patch = clerk.browseFilterPatch;
            if (patch) {
              // A new search starts from a clean slate: anything the words did not
              // ask for (last search's colors, types, price…) is cleared.
              const next: Partial<InventoryFilterState> = {
                q: patch.q,
                selectedColors: manaColors(patch.selectedColors),
                colorCount: patch.colorCount ?? "all",
                colorMode: patch.colorMode ?? "exact",
                cardType: patch.cardType === "commander" ? "commander" : "all",
                cardTypes: patch.cardTypes ?? [],
                typeLine: patch.typeLine ?? "",
                typeLinePartial: Boolean(patch.typeLinePartial),
                rulesText: patch.rulesText ?? "",
                manaCost: "",
                manaValuePreset: patch.manaValuePreset ?? "all",
                commanderColors: manaColors(patch.commanderColors ?? []),
                listPriceMax: patch.listPriceMax ?? null,
                listPriceMin: patch.listPriceMin ?? null,
                format: patch.format ?? "",
                rarityAny: patch.rarityAny ?? [],
                conditionAny: [],
                finish: patch.finish ?? "all",
                oracleActions: [],
                primitiveActions: [],
                abilityTypes: [],
                zones: [],
                semanticOwners: [],
                sortBy: patch.sortBy && patch.sortBy !== "best_match" ? patch.sortBy : "price_desc",
              };
              if (patch.gameInQuery) next.game = patch.game;
              patchFilters(next);
              setTextQueryFilters({
                rulesText: next.rulesText ?? "",
                typeLine: next.typeLine ?? "",
                manaCost: "",
              });
              setCommittedQ(patch.q);
              setQueryBase(patch.baseSemantic);
              setData(null);
              setClerkPicks([]);
              setResultsLabel(clerk.asked?.trim() || patch.q || null);
            } else if (clerk.clearBrowseFilters) {
              const q = clerk.searchQuery ?? "";
              patchFilters({
                q,
                game: clerkGameToBrowseGame(clerk.game),
                selectedColors: [],
                colorCount: "all",
                cardType: "all",
                listPriceMax: null,
                listPriceMin: null,
              });
              setCommittedQ(q);
              setQueryBase(undefined);
              setData(null);
              setClerkPicks([]);
              setResultsLabel(clerk.asked?.trim() || q || null);
            } else {
              setQueryBase(undefined);
              setData(null);
              setClerkPicks([]);
              const nextQ =
                clerk.clearSearch
                  ? ""
                  : clerk.searchQuery != null
                    ? clerk.searchQuery
                    : undefined;
              patchFilters({
                ...(clerk.clearSearch ? { q: "" } : {}),
                ...(clerk.searchQuery != null && !clerk.clearSearch
                  ? { q: clerk.searchQuery }
                  : {}),
                ...(clerk.game ? { game: clerkGameToBrowseGame(clerk.game) } : {}),
                ...(clerk.color
                  ? legacyColorToFilterPatch(clerk.color)
                  : {}),
                ...(clerk.cardType ? { cardType: clerk.cardType } : {}),
              });
              if (nextQ != null) {
                setCommittedQ(nextQ);
              }
              setResultsLabel(
                clerk.clearSearch ? null : clerk.asked?.trim() || clerk.searchQuery || null,
              );
            }
            if (clerk.highlightIds?.length) {
              setHighlightIds(new Set(clerk.highlightIds));
            } else {
              setHighlightIds(new Set());
            }
          }}
            />

            <InventoryDecklistImport slug={slug} onAddMany={addManyToCart} />

            <button
              type="button"
              aria-expanded={phoneFiltersOpen}
              aria-controls="inventory-more-filters"
              onClick={() => setPhoneFiltersOpen((open) => !open)}
              className="w-full rounded-lg border border-neutral-700 px-3 py-2 text-sm font-medium text-neutral-200 hover:border-neutral-500 lg:hidden"
            >
              {phoneFiltersOpen ? "Hide filters" : "Filters"}
            </button>
            <div id="inventory-more-filters" className={phoneFiltersOpen ? "" : "hidden lg:block"}>
            <p className="mb-2 mt-1 border-t border-neutral-800 pt-3 text-[13px] font-semibold uppercase tracking-wide text-neutral-300">
              Filters
            </p>
            <InventoryFilterBar
              slug={slug}
              filters={filters}
              onChange={patchFilters}
              onSearchCommit={commitSearch}
              facets={data?.facets}
              showSearch={false}
              showSortAndFinish={false}
            />
            </div>

          </div>
        )}

          <div
            id="inventory-results"
            ref={resultsHeading}
            role="region"
            aria-label={`Inventory results, page ${page}`}
            tabIndex={-1}
            className={`flex min-h-0 min-w-0 flex-col gap-2 ${parentSized ? "" : "lg:overflow-hidden"}`}
          >
            {/* On a phone the count and the sort menu share one line. */}
            <div className="flex shrink-0 flex-wrap items-center gap-2">
            {resultsLabel || typeof data?.total === "number" ? (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-[13px] text-neutral-300 sm:basis-full">
                <p className="min-w-0 flex-1" role="status" aria-live="polite">
                  {loading
                    ? "Searching…"
                    : resultsLabel
                      ? `Results for: ${resultsLabel}${
                          typeof data?.total === "number"
                            ? ` · ${data.total.toLocaleString()} card${data.total === 1 ? "" : "s"}`
                            : ""
                        }`
                      : typeof data?.total === "number"
                        ? `${data.total.toLocaleString()} card${data.total === 1 ? "" : "s"}`
                        : null}
                </p>
                {resultsLabel ? (
                  <button
                    type="button"
                    className="shrink-0 text-indigo-300 underline decoration-neutral-600 underline-offset-2 hover:text-white"
                    onClick={() => {
                      setResultsLabel(null);
                      setQueryBase(undefined);
                      setClerkPicks([]);
                      setClerkDeck(null);
                      patchFilters({
                        q: "",
                        selectedColors: [],
                        colorCount: "all",
                        cardType: "all",
                        cardTypes: [],
                        oracleActions: [],
                        primitiveActions: [],
                        typeLine: "",
                        listPriceMax: null,
                        listPriceMin: null,
                      });
                      setCommittedQ("");
                    }}
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="flex shrink-0 items-start gap-2 sm:basis-full">
              <button
                type="button"
                aria-expanded={!filtersCollapsed}
                aria-controls="inventory-search-filters"
                onClick={() => setFiltersCollapsed((collapsed) => !collapsed)}
                className="hidden shrink-0 rounded-lg border border-neutral-700 px-2.5 py-1.5 text-xs font-medium text-neutral-200 hover:border-neutral-500 lg:block"
              >
                {filtersCollapsed ? "Show filters" : "Hide filters"}
              </button>
              <div className="min-w-0 flex-1">
            <InventoryResultsToolbar
              filters={filters}
              onChange={patchFilters}
              facets={data?.facets}
              shown={data?.total}
            />
              </div>
            </div>
            </div>

            <div ref={resultsPane} className={`inventory-results-pane min-h-0 flex-1 ${parentSized ? "" : "lg:overflow-y-auto lg:pr-1"}`}>
            <div className="inventory-card-stage space-y-2">
            {clerkDeck ? (
              <ClerkDeckPanel deck={clerkDeck} onAddToGathering={addCardToCart} />
            ) : null}

            {clerkPicks.length > 0 ? (
              <ClerkPicksPanel
                title="Top matches — in stock now"
                picks={shownPicks}
                storeSlug={slug}
                onAddToGathering={addCardToCart}
              />
            ) : null}

            {error ? (
              <div className="rounded-lg border border-red-900/50 bg-red-950/30 p-3 text-sm text-red-300">
                <p>{error}</p>
                <button
                  type="button"
                  className="mt-2 underline"
                  onClick={() => {
                    setError(null);
                    setRetryNonce((n) => n + 1);
                  }}
                >
                  Retry
                </button>
              </div>
            ) : loading && !data ? (
              <p className="py-8 text-center text-sm text-neutral-500">
                Loading inventory…
              </p>
            ) : (
              <>
                {loading ? (
                  <p className="text-center text-xs text-neutral-500">Updating…</p>
                ) : null}
                <InventoryCardGrid
                  cards={data?.items ?? []}
                  numberResults={professorOpen}
                  highlightIds={highlightIds}
                  pileIds={cartIds}
                  pileQty={cartQtyById}
                  onSelect={toggleCart}
                  onOpenCard={openCardInPlace}
                  onSetQuantity={cart.setQuantity}
                  draggable
                  size="large"
                  storeSlug={slug}
                  emptyMessage={browseEmptyMessage(filters, data)}
                />

                {data && data.totalPages > 1 ? (
                  <nav aria-label="Inventory pages" className="inventory-pagination">
                    <button
                      type="button"
                      disabled={loading || page <= 1}
                      onClick={() => changePage(page - 1)}
                      className="rounded-lg border border-neutral-700 px-3 py-1.5 disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <span className="text-neutral-400">
                      Page {data.page} of {data.totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={loading || page >= data.totalPages}
                      onClick={() => changePage(page + 1)}
                      className="rounded-lg border border-neutral-700 px-3 py-1.5 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </nav>
                ) : null}
              </>
            )}
            </div>
            </div>

            {/* On a phone the cart is down here, below the whole list. The bar that CartJumpButton pins to the screen leads to it. */}
            <div id="store-cart" className="scroll-mt-3 lg:hidden">
              <GatheringDesk
                slug={slug}
                game={filters.game}
                onAdd={addCardToCart}
              />
            </div>
          </div>

          {cart.count > 0 ? (
            <aside className="hidden min-h-0 lg:flex lg:flex-col lg:overflow-hidden">
              <EmbedPinned className="flex min-h-0 flex-1 flex-col">
                <GatheringDesk
                  slug={slug}
                  game={filters.game}
                  onAdd={addCardToCart}
                  fillViewport
                />
              </EmbedPinned>
            </aside>
          ) : null}
      </main>
      <CartJumpButton slug={slug} targetId="store-cart" />
      {openCard ? (
        <InventoryCardDetail
          slug={slug}
          card={openCard.card}
          initialDetail={openCard.detail}
          onClose={closeCard}
          onOpenKey={(key) => void openCardByKey(key, "replace")}
        />
      ) : null}
      {cardMissing ? (
        <div className="fixed inset-x-0 top-4 z-50 mx-auto w-fit rounded-lg border border-neutral-700 bg-neutral-900 px-4 py-2 text-sm text-neutral-200 shadow-xl">
          That card isn&apos;t in stock anymore. Here&apos;s everything else we have.
        </div>
      ) : null}
    </div>
  );
}

