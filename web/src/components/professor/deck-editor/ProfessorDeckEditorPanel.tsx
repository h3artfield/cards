"use client";

import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import {
  SOL_DIRECTED_DECK_DISPLAY_ORDER_V1,
  SOL_DIRECTED_DECK_DISPLAY_SECTION_LABELS,
} from "@/lib/deck-synthesis/professor-sol-directed-deck-display-v1-1-1";
import { scryfallNamedImageUrl, scryfallPrintingImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import { tcgPriceForCardName } from "@/lib/deck-synthesis/professor-brew-scryfall-prices-v1";
import { eventRegistrationBracketV1 } from "@/lib/professor-deck-editor/event-registration-bracket-v1";
import { COMMANDER_LIBRARY_SIZE_V1 } from "@/lib/professor-deck-editor/legality-v1";
import { DeckWorkspaceSummary } from "../DeckWorkspaceSummary";
import { DeckActionsV1 } from "./DeckActionsV1";
import { DeckShopActionsV1, type DeckShoppingOfferV1 } from "./DeckShopActionsV1";
import { normalizeCardName } from "@/lib/collection/owned-index";
import { addPrintingsToCollection } from "./add-to-collection-v1";
import {
  DeckSpotlightProvider,
  useDeckSpotlightApi,
  type DeckOutlineKeysV1,
  useHasDeckSpotlight,
} from "./deck-spotlight-v1";
import { DeckChangeLogV1 } from "./DeckChangeLogV1";
import { DeckArrangeMenuV1, DeckViewToggleV1 } from "./DeckEditorToolbarV1";
import { DeckCartDrawerV1 } from "./DeckCartDrawerV1";
import { MarkerLegendV1 } from "./MarkerChips";
import { ColorBalanceStrip } from "./ColorBalanceStrip";
import { pickDistinctRoleHeadlinesV1 } from "@/lib/professor-deck-editor/semantic-labels-v1";
import { computeDeckColorBalanceV1 } from "@/lib/professor-deck-editor/color-balance-v1";
import type { DeckColorBalanceV1 } from "@/lib/professor-deck-editor/color-balance-v1";
import type { DeckDistributionV1 } from "./distribution-v1";
import type { DeckProfileSpokeV1 } from "./DeckProfileWheel";
import type { DeckBoardV1, DeckCardPrintingV1, DeckMarkerScopeV1 } from "@/lib/professor-deck-editor/types-v1";
import {
  deckColorIdentityV1,
  deckCommanderLabelV1,
  deckCommandersV1,
} from "@/lib/professor-deck-editor/types-v1";
import { CardImageUrlsProviderV1, CardNameHoverPreview } from "../CardNameHoverPreview";
import { DeckEditorCardRow } from "./DeckEditorCardRow";
import { DeckEditorCardSearch } from "./DeckEditorCardSearch";
import { DeckEditorStatus } from "./DeckEditorStatus";
import {
  CardCondensedView,
  CardGridView,
  CardSpoilerView,
  CardStackView,
} from "./DeckEditorCardViews";
import { DeckDistributionStrip } from "./DeckDistributionStrip";
import { DeckTokensStrip } from "./DeckTokensStrip";
import type { DeckTokensV1 } from "@/lib/deck-tokens/deck-tokens-v1";
import { buildDeckDistributionV1, deckDistributionChartableV1 } from "./distribution-v1";
import {
  groupKeysForV1,
  sortCardsV1,
  sortGroupsV1,
} from "./grouping-v1";
import type {
  DeckEditorGroupModeV1,
  DeckEditorSortModeV1,
  DeckEditorViewModeV1,
  GroupingContextV1,
} from "./grouping-v1";
import type { DeckEditorCard, DeckEditorSearchHit } from "./types";
import { DeckSynergyBar } from "./DeckSynergyBar";
import { CardGrabProviderV1 } from "./card-grab-v1";
import { planMarkerCreateV1 } from "./marker-create-v1";
import { CardRevealOverlay } from "./CardRevealOverlay";
import { DeckInsightDrawer } from "./DeckInsightDrawer";
import { DeckRegradePanelV1 } from "./DeckRegradePanelV1";
import type { DeckEditorKeyV1 } from "./deck-key-v1";
import { useCardEnrichment } from "./useCardEnrichment";
import { useCart } from "@/hooks/useCart";
import { useDeckEditor } from "./useDeckEditor";
import { useDeckSynergy } from "./useDeckSynergy";
import type { CosV1Score } from "@/lib/commander-optimization-score/v1/types";

/** Physical cards, not rows: basic lands collapse into one row carrying a count. */
async function binderNamesInCollection(slug: string): Promise<Set<string>> {
  try {
    const res = await fetch(`/api/store/${encodeURIComponent(slug)}/collection`, {
      credentials: "include",
    });
    if (!res.ok) return new Set();
    const data = (await res.json()) as { cards?: { status?: string; displayName?: string }[] };
    return new Set(
      (data.cards ?? [])
        .filter((card) => card.status === "owned" && card.displayName)
        .map((card) => normalizeCardName(card.displayName))
        .filter((name) => name.length > 0),
    );
  } catch {
    return new Set();
  }
}

/** Writes card names through the list importer and reports any name that did not land. */
async function importNamesIntoBinder(
  slug: string,
  lines: readonly { name: string; quantity: number }[],
): Promise<{ saved: number; missed: string[] }> {
  if (!lines.length) return { saved: 0, missed: [] };
  try {
    const res = await fetch(`/api/store/${encodeURIComponent(slug)}/collection/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        text: lines.map((line) => `${line.quantity} ${line.name}`).join("\n"),
      }),
    });
    if (!res.ok) return { saved: 0, missed: lines.map((line) => line.name) };
    const data = (await res.json()) as { cards?: { displayName?: string }[] };
    const savedNames = new Set(
      (data.cards ?? []).map((card) => normalizeCardName(card.displayName)).filter((name) => name.length > 0),
    );
    const missed = lines
      .filter((line) => !savedNames.has(normalizeCardName(line.name)))
      .map((line) => line.name);
    return { saved: lines.length - missed.length, missed };
  } catch {
    return { saved: 0, missed: lines.map((line) => line.name) };
  }
}

function copiesOfV1(cards: readonly DeckEditorCard[]): number {
  return cards.reduce((sum, card) => sum + card.copies, 0);
}

function playstyleFromDeckName(commanderName: string, deckName: string): string {
  const prefix = `${commanderName} — `;
  if (deckName.startsWith(prefix)) return deckName.slice(prefix.length);
  return "";
}

/**
 * The whole deck in one view.
 *
 * Boards used to be tabs, which meant the bench was a place you had to
 * remember to go and look at and a cut was indistinguishable from a deletion.
 * They are now presentation: the mainboard is the grouped list, the bench is
 * one section above it, and a cut card leaves the view entirely. The boards
 * themselves are untouched, so the 100-count and legality still read only the
 * mainboard and a cut card is still sitting there to be brought back.
 */
export type DeckWorkspaceProfileV1 = {
  spokes: DeckProfileSpokeV1[];
  distribution: DeckDistributionV1 | null;
  colorBalance: DeckColorBalanceV1 | null;
};

function ProfessorDeckEditorBody({
  slug,
  buildId,
  deckId,
  hideHeroTitle = false,
  onWorkspaceProfile,
  onShopping,
  onTokens,
  externalFocus,
  onFocusGroupChange,
}: DeckEditorKeyV1 & {
  slug: string;
  /** Workspace chrome already names the commander. */
  hideHeroTitle?: boolean;
  onWorkspaceProfile?: (profile: DeckWorkspaceProfileV1) => void;
  /** The workspace header draws the cart, print, and email buttons. */
  onShopping?: (offer: DeckShoppingOfferV1) => void;
  /** The workspace header draws the token controls in the empty corner. */
  onTokens?: (tokens: DeckTokensV1) => void;
  externalFocus?: string | null;
  onFocusGroupChange?: (key: string | null) => void;
}) {
  const editor = useDeckEditor({ slug, buildId, deckId });
  const { payload, applyOps } = editor;
  const spotlightApi = useDeckSpotlightApi();

  const [viewMode, setViewMode] = useState<DeckEditorViewModeV1>("text");
  const [groupMode, setGroupMode] = useState<DeckEditorGroupModeV1>("type");
  const [sortMode, setSortMode] = useState<DeckEditorSortModeV1>("name");
  const [activeFacets, setActiveFacets] = useState<string[]>([]);
  const [synergyKey, setSynergyKey] = useState<string | null>(null);
  /** The group a distribution bar has been clicked to focus, if any. */
  const [localFocus, setLocalFocus] = useState<string | null>(null);
  const focusGroup = onFocusGroupChange ? (externalFocus ?? null) : localFocus;
  const setFocusGroup = (key: string | null) => {
    if (onFocusGroupChange) onFocusGroupChange(key);
    else setLocalFocus(key);
  };
  /** The card being held up for a proper look, if any. */
  const [revealKey, setRevealKey] = useState<string | null>(null);
  const [heroCos, setHeroCos] = useState<CosV1Score | null>(null);
  /** Last card dropped into the cart, shown briefly so the drop is confirmed. */
  const [cartFlash, setCartFlash] = useState<string | null>(null);
  /** Whether the cut cards are on show. See the disclosure at the foot of the list. */
  const [showCut, setShowCut] = useState(false);
  /** Whether the measured bracket-and-score drawer is open. */
  const [regradeOpen, setRegradeOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [changeLogOpen, setChangeLogOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const deck = payload?.deck ?? null;
  const cardNames = useMemo(
    () =>
      deck?.commander?.name
        ? [...deckCommandersV1(deck).map((commander) => commander.name), ...deck.cards.map((card) => card.name)]
        : [],
    [deck],
  );
  const enrichment = useCardEnrichment(slug, cardNames, {
    // The list view needs them too: hover previews and the grab ghost show the card.
    images: true,
    inventory: true,
    prices: groupMode === "price" || sortMode === "price",
  });
  const displayImageUrls = useMemo(() => {
    const urls = { ...enrichment.imageUrls };
    const apply = (name: string, printing?: DeckCardPrintingV1 | null) => {
      if (printing?.imageNormal) {
        urls[name] = printing.imageNormal;
        return;
      }
      const stock = enrichment.inventoryByName[name];
      if ((stock?.quantity ?? 0) > 0 && stock?.scryfallId) {
        urls[name] = scryfallPrintingImageUrl(stock.scryfallId);
      }
    };
    if (deck) {
      for (const commander of deckCommandersV1(deck)) apply(commander.name);
      for (const card of deck.cards) apply(card.name, card.printing);
    }
    return urls;
  }, [deck, enrichment.imageUrls, enrichment.inventoryByName]);
  const synergy = useDeckSynergy({ slug, buildId, deckId, revision: deck?.revision ?? null });
  // The same cart the shop's inventory page uses — it is keyed by store slug in
  // localStorage, so a card dropped in here is waiting on the inventory page.
  const cart = useCart(slug);
  const [cartOpen, setCartOpen] = useState(false);

  /**
   * Whether a card can go in the cart.
   *
   * It needs a shelf item to buy and a price to charge for it. A priced,
   * in-stock card is exactly what the green outline already promises, so the
   * Cart bucket appears on the cards a player has been told are buyable and
   * nowhere else — a bucket that rejects the card you dropped in it is worse
   * than no bucket.
   */
  const buyHereCopies = (card: DeckEditorCard): number => {
    if (card.copyOwnership) return card.copyOwnership.buyHere;
    const entry = enrichment.inventoryByName[card.name];
    const owned = card.derivedMarkers?.some((marker) => marker.kind === "owned");
    if (owned) return 0;
    return entry?.quantity && entry.quantity > 0 ? card.copies : 0;
  };

  const cartEligible = (card: DeckEditorCard): boolean => {
    const entry = enrichment.inventoryByName[card.name];
    return Boolean(
      buyHereCopies(card) > 0 &&
        entry?.inventoryItemId &&
        entry.quantity > 0 &&
        entry.listPrice != null &&
        entry.listPrice > 0,
    );
  };

  const addToCart = (card: DeckEditorCard, quantity = buyHereCopies(card) || 1) => {
    const entry = enrichment.inventoryByName[card.name];
    const wanted = card.printing?.scryfallId;
    const chosen = wanted
      ? entry?.shelfCopies?.find((copy) => copy.scryfallId === wanted && copy.quantity > 0)
      : undefined;
    const inventoryItemId = chosen?.inventoryItemId ?? entry?.inventoryItemId;
    const listPrice = chosen?.listPrice ?? entry?.listPrice ?? 0;
    const available = chosen?.quantity ?? entry?.quantity ?? 0;
    if (!inventoryItemId || available <= 0) return;
    cart.add({
      inventoryItemId,
      name: card.name,
      setName: chosen?.setName ?? entry?.setName,
      imageUrl: displayImageUrls[card.name],
      unitPrice: listPrice,
      // Never offer more copies than are on the shelf.
      maxQuantity: Math.max(1, available),
      quantity: Math.min(Math.max(1, quantity), Math.max(1, available)),
    });
    setCartFlash(card.name);
  };

  const addBuyHereToCart = () => {
    if (!deck) return;
    const copiesByItem = new Map<string, { card: DeckEditorCard; copies: number }>();
    for (const card of deck.cards) {
      if (card.board !== "mainboard" || !cartEligible(card)) continue;
      const itemId = enrichment.inventoryByName[card.name]?.inventoryItemId;
      if (!itemId) continue;
      const copies = buyHereCopies(card);
      if (copies <= 0) continue;
      const existing = copiesByItem.get(itemId);
      if (existing) existing.copies += copies;
      else copiesByItem.set(itemId, { card, copies });
    }
    if (copiesByItem.size === 0) return;
    for (const { card, copies } of copiesByItem.values()) {
      addToCart(card, copies);
    }
    const added = copiesByItem.size;
    setCartFlash(
      added === 1
        ? [...copiesByItem.values()][0]!.card.name
        : `${added} buy-here cards`,
    );
  };

  useEffect(() => {
    if (!cartFlash) return;
    const timer = setTimeout(() => setCartFlash(null), 2600);
    return () => clearTimeout(timer);
  }, [cartFlash]);

  const openReveal = (card: DeckEditorCard) => {
    setRevealKey(card.cardKey);
  };

  const inspectImageUrl = (card: DeckEditorCard): string => {
    const raw = displayImageUrls[card.name] ?? scryfallNamedImageUrl(card.name);
    // Reuse the face already on the tile. Promoting to /large/ on click
    // decoded a fresh megabyte PNG under a CSS filter and crashed Chrome.
    return raw.replace("/small/", "/normal/").replace("version=small", "version=normal");
  };

  // Selecting a card is what triggers the synergy fetch, so a player who never
  // uses the feature never pays for it.
  const selectForSynergy = (cardKey: string) => {
    synergy.enable();
    setSynergyKey((current) => (current === cardKey ? null : cardKey));
  };

  const synergyLinks = synergyKey ? (synergy.synergy?.linksByCardKey[synergyKey] ?? null) : null;

  /**
   * Cards to fade while a synergy selection is active: everything that is
   * neither the selected card nor one of its partners. Left empty until the
   * links have actually arrived, so the deck does not flash grey on click.
   */
  const dimmedKeys = useMemo(() => {
    if (!synergyKey || !synergy.synergy) return undefined;
    const keep = new Set<string>([synergyKey, ...(synergyLinks ?? []).map((link) => link.cardKey)]);
    const dimmed = new Set<string>();
    for (const card of deck?.cards ?? []) {
      if (!keep.has(card.cardKey)) dimmed.add(card.cardKey);
    }
    return dimmed;
  }, [deck?.cards, synergy.synergy, synergyKey, synergyLinks]);

  // Focus the add-card box from the keyboard, the way every deck site does.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      const shortcut = (event.key === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !typing);
      if (!shortcut) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const markerLabels = useMemo(
    () => new Map((deck?.markers ?? []).map((marker) => [marker.id, marker.label])),
    [deck?.markers],
  );

  const boardCounts = useMemo(() => {
    const counts: Record<DeckBoardV1, number> = { mainboard: 0, considering: 0, cut: 0 };
    for (const card of deck?.cards ?? []) counts[card.board] += card.copies;
    return counts;
  }, [deck?.cards]);

  const libraryCount = payload?.legality?.mainboardLibraryCount ?? 0;
  const readyToGrade = libraryCount >= COMMANDER_LIBRARY_SIZE_V1;

  const ownershipTally = useMemo(() => {
    const tally = { owned: 0, buyHere: 0, needElsewhere: 0 };
    if (!deck) return tally;
    for (const card of deck.cards) {
      if (card.board !== "mainboard") continue;
      if (card.copyOwnership) {
        tally.owned += card.copyOwnership.owned;
        tally.buyHere += card.copyOwnership.buyHere;
        tally.needElsewhere += card.copyOwnership.needElsewhere;
        continue;
      }
      const entry = enrichment.inventoryByName[card.name];
      if (entry?.quantity && entry.quantity > 0) tally.buyHere += card.copies;
      else tally.needElsewhere += card.copies;
    }
    return tally;
  }, [deck, enrichment.inventoryByName]);

  const cardsStillNeeded = useMemo(() => {
    const rows: DeckShoppingOfferV1["needed"] = [];
    if (!deck) return rows;
    const printingOf = (card: (typeof deck.cards)[number]) => {
      const chosen = card.printing;
      if (chosen?.setCode && chosen.collectorNumber) {
        return {
          setCode: chosen.setCode,
          collectorNumber: chosen.collectorNumber,
          language: chosen.language,
          setName: chosen.setName,
        };
      }
      const face = enrichment.faces[card.name];
      if (!face?.setCode || !face.collectorNumber) return {};
      return {
        setCode: face.setCode,
        collectorNumber: face.collectorNumber,
        language: face.language,
        setName: face.setName,
      };
    };
    for (const card of deck.cards) {
      if (card.board !== "mainboard") continue;
      if (card.copyOwnership) {
        if (card.copyOwnership.needElsewhere > 0) {
          rows.push({
            name: card.name,
            copies: card.copyOwnership.needElsewhere,
            ...printingOf(card),
          });
        }
        continue;
      }
      const qty = enrichment.inventoryByName[card.name]?.quantity ?? 0;
      if (qty <= 0) rows.push({ name: card.name, copies: card.copies, ...printingOf(card) });
    }
    return rows;
  }, [deck, enrichment.faces, enrichment.inventoryByName]);

  const printingIdFor = (card: DeckEditorCard) => {
    if (card.printing?.scryfallId) return card.printing.scryfallId;
    const stock = enrichment.inventoryByName[card.name];
    if (stock?.scryfallId) return stock.scryfallId;
    return enrichment.faces[card.name]?.scryfallId ?? null;
  };

  const addCardsToCollection = async (cards: readonly DeckEditorCard[]) => {
    const totals = new Map<string, number>();
    let unmatched = 0;
    for (const card of cards) {
      const id = printingIdFor(card);
      if (!id) {
        unmatched += 1;
        continue;
      }
      totals.set(id, (totals.get(id) ?? 0) + Math.max(1, card.copies));
    }
    const result = await addPrintingsToCollection(
      slug,
      [...totals].map(([scryfallId, quantity]) => ({ scryfallId, quantity })),
    );
    editor.reload();
    if (result.failed > 0 || unmatched > 0) {
      return `Added ${result.added} to your collection. ${result.failed + unmatched} could not be matched.`;
    }
    return result.added === 1
      ? "Added to your collection."
      : `Added ${result.added} to your collection.`;
  };

  const addAllToCollection = async () => {
    const note = await addCardsToCollection(
      (deck?.cards ?? []).filter((card) => card.board === "mainboard"),
    );
    if (!deck) return note;
    const binderNames = await binderNamesInCollection(slug);
    const missing = deckCommandersV1(deck)
      .map((commander) => commander?.name?.trim() ?? "")
      .filter((name) => name && !binderNames.has(normalizeCardName(name)));
    if (!missing.length) return note;
    const imported = await importNamesIntoBinder(
      slug,
      missing.map((name) => ({ name, quantity: 1 })),
    );
    if (imported.missed.length) {
      return `${note} Could not add ${imported.missed.join(", ")}.`;
    }
    return imported.saved === 1
      ? `${note} Added the commander to your binder.`
      : `${note} Added the commanders to your binder.`;
  };

  const addDeckToBinder = async () => {
    if (!deck) return "Open the deck once, then add it to your binder.";
    const binderNames = await binderNamesInCollection(slug);
    const inBinder = (name: string) => binderNames.has(normalizeCardName(name));
    // The commander and partner live outside the 99. A full-deck add has to
    // write them by name; a printing id from the image loader can be missing
    // or rejected, and that used to leave them out of the binder.
    const commanders = new Map<string, number>();
    for (const commander of deckCommandersV1(deck)) {
      const name = commander?.name?.trim();
      if (!name || inBinder(name)) continue;
      commanders.set(name, 1);
    }
    const commanderKeys = new Set([...commanders.keys()].map((name) => normalizeCardName(name)));
    const rows = deck.cards
      .filter((card) => card.board === "mainboard")
      .flatMap((card) => {
        const owned =
          card.copyOwnership?.owned ??
          (card.derivedMarkers?.some((marker) => marker.kind === "owned") ? card.copies : 0);
        const copies = Math.max(0, card.copies - owned);
        return copies > 0 ? [{ ...card, copies }] : [];
      });
    for (const card of rows) {
      const key = normalizeCardName(card.name);
      for (const [name, qty] of commanders) {
        if (normalizeCardName(name) === key) commanders.set(name, Math.max(qty, card.copies));
      }
    }
    const stillOut = rows.filter((card) => {
      const key = normalizeCardName(card.name);
      return key && !commanderKeys.has(key) && !inBinder(card.name);
    });
    const matched = stillOut.filter((card) => printingIdFor(card));
    const byName = new Map<string, number>();
    const addByName = (name: string, quantity: number) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      byName.set(trimmed, Math.max(byName.get(trimmed) ?? 0, Math.max(1, quantity)));
    };
    for (const card of stillOut) {
      if (!printingIdFor(card)) addByName(card.name, card.copies);
    }
    for (const [name, quantity] of commanders) addByName(name, quantity);
    if (!matched.length && byName.size === 0) {
      return "Those cards are already in your binder.";
    }
    const idToNames = new Map<string, string[]>();
    for (const card of matched) {
      const id = printingIdFor(card);
      if (!id) continue;
      const names = idToNames.get(id) ?? [];
      names.push(card.name.trim());
      idToNames.set(id, names);
    }
    const printed = matched.length
      ? await addPrintingsToCollection(
          slug,
          [...idToNames].map(([scryfallId, names]) => ({
            scryfallId,
            quantity: names.reduce((sum, name) => {
              const card = matched.find((row) => row.name.trim() === name);
              return sum + Math.max(1, card?.copies ?? 1);
            }, 0),
          })),
        )
      : { added: 0, failed: 0, failedIds: [] };
    for (const id of printed.failedIds) {
      for (const name of idToNames.get(id) ?? []) addByName(name, 1);
    }
    const imported = await importNamesIntoBinder(
      slug,
      [...byName].map(([name, quantity]) => ({ name, quantity })),
    );
    editor.reload();
    const missedCommanders = imported.missed.filter((name) => commanderKeys.has(normalizeCardName(name)));
    const commanderSaved = [...commanders.keys()].filter(
      (name) => !imported.missed.some((missed) => normalizeCardName(missed) === normalizeCardName(name)),
    ).length;
    if (missedCommanders.length) {
      const added = printed.added + imported.saved;
      return added
        ? `Added ${added} to your binder. Could not add ${missedCommanders.join(", ")}.`
        : `Could not add ${missedCommanders.join(", ")}.`;
    }
    if (!printed.added && commanderSaved > 0 && imported.saved === commanderSaved) {
      return commanderSaved === 1
        ? "Added the commander to your binder."
        : "Added the commanders to your binder.";
    }
    const added = printed.added + imported.saved;
    if (printed.failed > 0 && imported.missed.length) {
      return `Added ${added} to your binder. ${imported.missed.length} could not be matched.`;
    }
    return added === 1 ? "Added to your binder." : `Added ${added} to your binder.`;
  };

  const spotlightKeys = useMemo(() => {
    const keys: DeckOutlineKeysV1 = {
      user: new Set(),
      professor: new Set(),
      game_changer: new Set(),
      owned: new Set(),
      buy_here: new Set(),
      core: new Set(),
    };
    if (!deck) return keys;
    for (const card of deck.cards) {
      if (card.board !== "mainboard") continue;
      if (card.origin === "user") keys.user.add(card.cardKey);
      else keys.professor.add(card.cardKey);
      if (card.derivedMarkers?.some((marker) => marker.kind === "game_changer")) {
        keys.game_changer.add(card.cardKey);
      }
      if (card.derivedMarkers?.some((marker) => marker.kind === "structural")) {
        keys.core.add(card.cardKey);
      }
      const entry = enrichment.inventoryByName[card.name];
      const ownedCopies =
        card.copyOwnership?.owned ??
        (card.derivedMarkers?.some((marker) => marker.kind === "owned") ? card.copies : 0);
      if (ownedCopies > 0) keys.owned.add(card.cardKey);
      const buyCopies = card.copyOwnership
        ? card.copyOwnership.buyHere
        : ownedCopies > 0
          ? 0
          : entry?.quantity && entry.quantity > 0
            ? card.copies
            : 0;
      if (
        buyCopies > 0 &&
        entry?.inventoryItemId &&
        entry.quantity > 0 &&
        entry.listPrice != null &&
        entry.listPrice > 0
      ) {
        keys.buy_here.add(card.cardKey);
      }
    }
    return keys;
  }, [deck, enrichment.inventoryByName]);

  useEffect(() => {
    spotlightApi?.setKeys(spotlightKeys);
  }, [spotlightApi, spotlightKeys]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      const meta = event.metaKey || event.ctrlKey;
      if (!meta) return;
      const key = event.key.toLowerCase();
      if (key === "y" || (key === "z" && event.shiftKey)) {
        event.preventDefault();
        editor.redo();
        return;
      }
      if (key !== "z") return;
      event.preventDefault();
      editor.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor]);

  useEffect(() => {
    if (hideHeroTitle && payload?.tokens) onTokens?.(payload.tokens);
  }, [hideHeroTitle, onTokens, payload?.tokens]);

  useEffect(() => {
    onShopping?.({
      buyHereCount: ownershipTally.buyHere,
      needed: cardsStillNeeded,
      addAll: addBuyHereToCart,
    });
  }, [onShopping, ownershipTally.buyHere, cardsStillNeeded, addBuyHereToCart]);

  /** The mainboard, which is the only board the bracket and the score read. */
  const mainboardCards = useMemo(
    () => (deck?.cards ?? []).filter((card) => card.board === "mainboard"),
    [deck?.cards],
  );

  const heroCosPayload = useMemo(() => {
    if (hideHeroTitle || !deck?.commander.oracleId || mainboardCards.length === 0) return null;
    return JSON.stringify({
      commanderOracleIds: deckCommandersV1(deck).map((commander) => commander.oracleId),
      mainboard: mainboardCards.map((card) => ({
        oracleId: card.oracleId ?? undefined,
        name: card.name,
        quantity: card.copies,
      })),
    });
  }, [deck, hideHeroTitle, mainboardCards]);

  useEffect(() => {
    if (!heroCosPayload) return;
    const controller = new AbortController();
    void fetch("/api/commander-optimization-score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: heroCosPayload,
      signal: controller.signal,
    })
      .then(async (res) => (res.ok ? ((await res.json()) as CosV1Score) : null))
      .then((cos) => {
        if (!controller.signal.aborted) setHeroCos(cos);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHeroCos(null);
      });
    return () => controller.abort();
  }, [heroCosPayload]);

  const illegalByCardKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const violation of payload?.legality?.violations ?? []) {
      if (violation.severity !== "illegal" || !violation.cardKey) continue;
      if (!map.has(violation.cardKey)) map.set(violation.cardKey, violation.message);
    }
    return map;
  }, [payload?.legality?.violations]);

  /** Whether the search box or a facet chip is narrowing what is on screen. */
  const filtering = filter.trim().length > 0 || activeFacets.length > 0;

  /**
   * The three lists the one view draws from.
   *
   * Split here rather than by a tab: the deck's groups come from the mainboard,
   * the Bench section from `considering`, and cut cards are held back for the
   * disclosure at the foot instead of being drawn with the deck. One predicate
   * for all three, so a filter cannot mean different things in each section.
   */
  const partition = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const matches = (card: DeckEditorCard) => {
      if (needle && !card.name.toLowerCase().includes(needle)) return false;
      if (activeFacets.length === 0) return true;
      const ids = new Set([
        ...(card.derivedMarkers ?? []).map((marker) => marker.id),
        ...(card.markerIds ?? []),
      ]);
      return activeFacets.some((facet) => ids.has(facet));
    };

    const deckCards: DeckEditorCard[] = [];
    const benchCards: DeckEditorCard[] = [];
    const cutCards: DeckEditorCard[] = [];
    for (const card of deck?.cards ?? []) {
      if (!matches(card)) continue;
      if (card.board === "mainboard") deckCards.push(card);
      else if (card.board === "considering") benchCards.push(card);
      else cutCards.push(card);
    }
    return { deckCards, benchCards, cutCards };
  }, [activeFacets, deck?.cards, filter]);

  // Prices come from the enrichment pass, so grouping and sorting by price only
  // becomes available as those responses land. Cards without a price sort last
  // rather than sorting as free.
  const groupingContext = useMemo<GroupingContextV1>(() => {
    const priceByName = new Map<string, number>();
    for (const [name, price] of Object.entries(enrichment.tcgPricesByName ?? {})) {
      if (price > 0) priceByName.set(name.toLowerCase(), price);
    }
    return { markerLabels, priceByName };
  }, [enrichment.tcgPricesByName, markerLabels]);

  const groups = useMemo(() => {
    const buckets = new Map<string, DeckEditorCard[]>();
    for (const card of partition.deckCards) {
      // A card can land in several sections at once — two tags means two
      // columns — so this pushes into every key it belongs to.
      for (const key of groupKeysForV1(card, groupMode, groupingContext)) {
        const bucket = buckets.get(key);
        if (bucket) bucket.push(card);
        else buckets.set(key, [card]);
      }
    }
    const sorted = sortGroupsV1(groupMode, [...buckets.entries()]);
    return sorted.map(
      ([label, cards]) => [label, sortCardsV1(cards, sortMode, groupingContext)] as const,
    );
  }, [groupMode, groupingContext, partition.deckCards, sortMode]);

  /**
   * The same grouping over the unfiltered mainboard.
   *
   * The distribution is measured here rather than over the filtered view: if it
   * followed the filter, clicking a bar would narrow the deck and the chart
   * would collapse to the single bar you just clicked — the control would
   * destroy its own context. Measuring the whole board keeps the shape stable
   * while you drill into it, and the focused bar stays lit to show where you
   * are. It is also what tells a stale focus from a filtered-out one, below.
   *
   * Only the mainboard: bench and cut cards are not in the deck, so putting
   * them in its curve would misreport the shape you are cutting against.
   */
  const boardGroups = useMemo(() => {
    if (!deckDistributionChartableV1(groupMode)) return [];
    const buckets = new Map<string, DeckEditorCard[]>();
    for (const card of deck?.cards ?? []) {
      if (card.board !== "mainboard") continue;
      for (const key of groupKeysForV1(card, groupMode, groupingContext)) {
        const bucket = buckets.get(key);
        if (bucket) bucket.push(card);
        else buckets.set(key, [card]);
      }
    }
    return sortGroupsV1(groupMode, [...buckets.entries()]);
  }, [deck?.cards, groupMode, groupingContext]);

  const roleBoardGroups = useMemo(() => {
    const buckets = new Map<string, DeckEditorCard[]>();
    for (const card of deck?.cards ?? []) {
      if (card.board !== "mainboard") continue;
      for (const key of groupKeysForV1(card, "semanticRole", groupingContext)) {
        const bucket = buckets.get(key);
        if (bucket) bucket.push(card);
        else buckets.set(key, [card]);
      }
    }
    return sortGroupsV1("semanticRole", [...buckets.entries()]);
  }, [deck?.cards, groupingContext]);

  const roleDistribution = useMemo(
    () => buildDeckDistributionV1("semanticRole", roleBoardGroups),
    [roleBoardGroups],
  );

  const profileSpokes = useMemo<DeckProfileSpokeV1[]>(() => {
    if (!roleDistribution) return [];
    return pickDistinctRoleHeadlinesV1(
      roleDistribution.bars.filter((bar) => bar.key !== "__other__"),
      (bar) => bar.label,
      6,
    ).map((bar) => ({ key: bar.key, label: bar.label, count: bar.count }));
  }, [roleDistribution]);

  const colorBalance = useMemo(
    () =>
      deck?.commander
        ? computeDeckColorBalanceV1({
            commanderColors: deckColorIdentityV1(deck),
            cards: (deck.cards ?? [])
              .filter((card) => card.board === "mainboard")
              .map((card) => ({
                copies: card.copies,
                isLand: card.isLand,
                manaCost: card.display?.manaCost,
                producedMana: card.display?.producedMana,
                colorIdentity: card.display?.colorIdentity,
              })),
          })
        : null,
    [deck],
  );

  useEffect(() => {
    onWorkspaceProfile?.({
      spokes: profileSpokes,
      distribution: roleDistribution,
      colorBalance,
    });
  }, [colorBalance, onWorkspaceProfile, profileSpokes, roleDistribution]);

  /**
   * The focus, if it still names a group.
   *
   * A focus can outlive the group it points at, and cutting is how that
   * happens: cut the last card in the focused group and a lit bar would be left
   * sitting over an empty list with no card in it to explain itself. Resolved
   * here rather than corrected in an effect, so the empty list is never painted
   * at all. Checked against the unfiltered board, so typing in the filter box
   * narrows the focused group instead of throwing the focus away.
   */
  useEffect(() => {
    if (!focusGroup) return;
    if (
      groupMode !== "semanticRole" &&
      roleBoardGroups.some(([label]) => label === focusGroup)
    ) {
      setGroupMode("semanticRole");
    }
  }, [focusGroup, groupMode, roleBoardGroups]);

  const activeFocus =
    focusGroup &&
    (groupMode === "semanticRole" ? roleBoardGroups : boardGroups).some(([label]) => label === focusGroup)
      ? focusGroup
      : null;

  const visibleGroups = useMemo(
    () => (activeFocus ? groups.filter(([label]) => label === activeFocus) : groups),
    [activeFocus, groups],
  );

  const shownGroups = visibleGroups;

  const boardOf = (hit: DeckEditorSearchHit): DeckBoardV1 | null => {
    const match = deck?.cards.find(
      (card) =>
        (hit.oracleId && card.oracleId === hit.oracleId) ||
        card.name.toLowerCase() === hit.name.toLowerCase(),
    );
    return match?.board ?? null;
  };

  const move = (card: DeckEditorCard, destination: DeckBoardV1) => {
    applyOps([{ op: "moveCard", cardKey: card.cardKey, board: destination }], {
      undo: [{ op: "moveCard", cardKey: card.cardKey, board: card.board }],
      // A cut is the one move whose card leaves the view, so it is the one that
      // has to say where the card went. "Saved." next to an Undo button would
      // read like the card had been deleted and the undo was a long shot.
      message:
        destination === "cut" ? `${card.name} cut — off the list, not gone.` : undefined,
    });
  };

  const makeCommander = (args: {
    oracleId: string | null | undefined;
    name: string;
    colorIdentity?: readonly string[] | null;
  }) => {
    const oracleId = args.oracleId?.trim();
    if (!oracleId || !deck) return;
    applyOps(
      [
        {
          op: "setCommander",
          oracleId,
          name: args.name,
          colorIdentity: [...(args.colorIdentity ?? [])],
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
        message: `${args.name} is now the commander — ${deck.commander.name} moved into the deck.`,
      },
    );
  };

  const makeCommanderFromCard = (card: DeckEditorCard) => {
    makeCommander({
      oracleId: card.oracleId,
      name: card.name,
      colorIdentity: card.display?.colorIdentity,
    });
  };

  // Shared by the Mark menu on a row and by dropping a card on a tag bucket, so
  // the two routes cannot drift into applying a marker differently.
  const toggleMarker = (card: DeckEditorCard, markerId: string, assign: boolean) => {
    applyOps(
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
  };

  /**
   * Naming a tag: the Mark menu's Add box and the tray's New tag bucket both
   * land here, so a tag made either way is the same tag.
   *
   * The plan may come back empty — a name that slugs to nothing, or one that
   * names a tag the card already carries. Both are states the deck is already
   * in, so nothing is sent and nothing is said about it.
   */
  const createAndAssignMarker = (
    card: DeckEditorCard,
    label: string,
    scope: DeckMarkerScopeV1,
    /** See `planMarkerCreateV1`: true where the caller offered no scope choice. */
    matchAcrossScopes = false,
  ) => {
    const plan = planMarkerCreateV1({
      label,
      scope,
      cardKey: card.cardKey,
      cardMarkerIds: card.markerIds,
      markers: deck?.markers ?? [],
      matchAcrossScopes,
    });
    if (plan.ops.length === 0) return;
    applyOps(plan.ops, {
      undo: plan.undo,
      // Named in the toast because the tray's version happens away from the
      // row: the card is back in the list by then, and this is what confirms
      // the tag landed on the right one.
      message: `${card.name} tagged “${plan.label}”.`,
    });
  };

  if (editor.loading && !payload) {
    return (
      <div className="px-5 py-10 text-center">
        <p className="professor-mtg-muted text-sm italic">Opening your deck…</p>
      </div>
    );
  }

  if (!payload || !deck || !deck.commander?.name) {
    return (
      <div className="px-5 py-8">
        <div className="professor-mtg-alert professor-mtg-alert--illegal mx-auto max-w-xl">
          <p className="professor-mtg-label text-[#f0a8a0]">Could not open the editor</p>
          <p className="mt-1.5 text-[12px] text-[#f0d0cc]">
            {editor.error ?? "This deck is not available to edit."}
          </p>
          <button
            type="button"
            className="professor-mtg-btn mt-3 px-3 py-1.5 text-[11px]"
            onClick={editor.reload}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const facets = payload.markerFacets ?? [];
  const handBuilt = deck.buildId == null;

  /** One full-detail row: costs, markers, prices and the edit actions. */
  const renderTextRow = (card: DeckEditorCard) => (
    <DeckEditorCardRow
        key={card.cardKey}
        card={card}
        markers={deck.markers ?? []}
        imageUrl={displayImageUrls[card.name]}
        inventory={enrichment.inventoryByName[card.name]}
        tcgPrice={tcgPriceForCardName(enrichment.tcgPricesByName, card.name)}
        illegalReason={illegalByCardKey.get(card.cardKey)}
        onMove={(destination) => move(card, destination)}
        showOrigin={!handBuilt}
        onRemove={() =>
          applyOps([{ op: "removeCard", cardKey: card.cardKey }], {
            // Only user additions can be removed, so re-adding the
            // card restores it exactly. Its markers have to be put
            // back by hand, hence the second half of the batch.
            undo: [
              {
                op: "addCard",
                oracleId: card.oracleId,
                name: card.name,
                board: card.board,
                copies: card.copies,
                isLand: card.isLand,
              },
              ...(card.markerIds ?? []).map((markerId) => ({
                op: "assignMarker" as const,
                cardKey: card.cardKey,
                markerId,
              })),
            ],
          })
        }
        onMakeCommander={
          card.canBeCommander && card.oracleId
            ? () => makeCommanderFromCard(card)
            : undefined
        }
        onSetCopies={(copies) =>
          applyOps([{ op: "setCopies", cardKey: card.cardKey, copies }], {
            undo: [{ op: "setCopies", cardKey: card.cardKey, copies: card.copies }],
          })
        }
        onToggleMarker={(markerId, assign) => toggleMarker(card, markerId, assign)}
        onCreateAndAssignMarker={(markerLabel, scope) =>
          createAndAssignMarker(card, markerLabel, scope)
        }
        onDeleteMarker={(markerId) => applyOps([{ op: "deleteMarker", markerId }])}
        onSynergy={() => selectForSynergy(card.cardKey)}
        synergySelected={synergyKey === card.cardKey}
        synergyDimmed={dimmedKeys?.has(card.cardKey)}
        onReveal={openReveal}
        slug={slug}
        onAddToCollection={() => addCardsToCollection([card])}
        onAddAllToCollection={addAllToCollection}
        onSetPrinting={(printing) =>
          applyOps([{ op: "setPrinting", cardKey: card.cardKey, printing }], {
            undo: [{ op: "setPrinting", cardKey: card.cardKey, printing: card.printing ?? null }],
          })
        }
      />
  );

  /**
   * How one section draws. Only the presentation changes here — every view is
   * handed the same grouped, sorted cards, so switching view can never alter
   * which cards a player is looking at.
   */
  const sectionBody = (cards: DeckEditorCard[]) => {
    if (viewMode === "text") return cards.map(renderTextRow);
    const shared = {
      cards,
      imageUrls: displayImageUrls,
      dimmed: dimmedKeys,
      selectedKey: synergyKey,
      onSelect: (card: DeckEditorCard) => selectForSynergy(card.cardKey),
      onReveal: openReveal,
      slug,
      inventoryByName: enrichment.inventoryByName,
      cartEligible,
      onCart: addToCart,
      onMove: move,
      onRemove: (card: DeckEditorCard) =>
        applyOps([{ op: "removeCard", cardKey: card.cardKey }]),
      onMakeCommander: (card: DeckEditorCard) => {
        if (card.canBeCommander && card.oracleId) makeCommanderFromCard(card);
      },
      onAddToCollection: (card: DeckEditorCard) => addCardsToCollection([card]),
      onAddAllToCollection: addAllToCollection,
    };
    if (viewMode === "condensed") return <CardCondensedView {...shared} />;
    if (viewMode === "grid") return <CardGridView {...shared} />;
    if (viewMode === "stacks") return <CardStackView {...shared} />;
    return <CardSpoilerView {...shared} />;
  };

  // Bench and Cut sit in a full-width strip. Visual stacks show the last card
  // whole, so two benched cards would paint a page-wide face — the commander
  // problem all over again. Rows keep those lists compact.
  const offDeckBody = (cards: DeckEditorCard[]) => cards.map(renderTextRow);

  /**
   * The header every section wears.
   *
   * Bench and Cut are peers of the generated groups rather than a different
   * kind of thing, so they wear the group's own header instead of a design of
   * their own — the `note` is the only concession, and it is there to say that
   * those cards are outside the deck.
   */
  const sectionHeader = (label: string, count: string, note?: string) => (
    <div className="deck-section-head mb-1.5 flex items-baseline justify-between gap-2 pb-1.5">
      <h3 className="professor-mtg-label text-[12px]">{label}</h3>
      {note ? <span className="professor-mtg-muted text-[10px] italic">{note}</span> : null}
      <span className="deck-section-head__count ml-auto tabular-nums">{count}</span>
    </div>
  );

  // Resolved from the key rather than held as an object, so the overlay keeps
  // showing live data as edits land instead of a snapshot from when it opened.
  const revealCard = revealKey
    ? (deck.cards.find((card) => card.cardKey === revealKey) ?? null)
    : null;

  const benchCards = sortCardsV1(partition.benchCards, sortMode, groupingContext);
  const cutCards = sortCardsV1(partition.cutCards, sortMode, groupingContext);

  // Commander art and name live in the deck hero header — not duplicated in the list.
  const showCommander = false;

  /** A count that admits it is a subset, so a filtered section never overstates itself. */
  const sectionCount = (shown: readonly DeckEditorCard[], total: number) =>
    filtering ? `${copiesOfV1(shown)} of ${total}` : String(total);

  return (
    <CardImageUrlsProviderV1 imageUrls={displayImageUrls}>
    <CardGrabProviderV1
      imageUrls={displayImageUrls}
      markers={deck.markers}
      cartEligible={cartEligible}
      canBeCommander={(card) => Boolean(card.canBeCommander && card.oracleId)}
      onCart={addToCart}
      onMove={move}
      onToggleMarker={toggleMarker}
      onMakeCommander={makeCommanderFromCard}
      // The tray has no room to ask which scope, so a name that already belongs
      // to a tag of either scope reuses that one rather than making a twin.
      onCreateTag={(card, label) => createAndAssignMarker(card, label, "deck", true)}
    >
      <div className="relative">
        {hideHeroTitle ? null : (
          <DeckWorkspaceSummary
            commanderName={deckCommanderLabelV1(deck)}
            commanderImageUrl={
              displayImageUrls[deck.commander.name] ??
              scryfallNamedImageUrl(deck.commander.name)
            }
            playstyle={playstyleFromDeckName(deck.commander.name, deck.deckName)}
            bracket={eventRegistrationBracketV1(deck).bracket ?? deck.bracket}
            grade={null}
            libraryCount={libraryCount}
            libraryLegal={payload.legality?.commanderLegal ?? false}
            inStockCount={ownershipTally.buyHere}
            ownedCount={
              ownershipTally.owned > 0 || ownershipTally.needElsewhere > 0
                ? ownershipTally.owned
                : undefined
            }
            buyHereCount={ownershipTally.buyHere}
            needElsewhereCount={
              ownershipTally.owned > 0 || ownershipTally.needElsewhere > 0
                ? ownershipTally.needElsewhere
                : undefined
            }
            changeCount={0}
            reportLabel="Check bracket"
            onOpenReport={readyToGrade ? () => setRegradeOpen(true) : undefined}
            onAddBuyHereToCart={
              ownershipTally.buyHere > 0 ? addBuyHereToCart : undefined
            }
            profileSpokes={profileSpokes}
            focusedProfile={activeFocus}
            onFocusProfile={setFocusGroup}
            cosProfile={heroCos?.profile}
            colorBalance={colorBalance}
            deckActions={
              <div className="flex flex-col">
                <DeckActionsV1
                  slug={slug}
                  deckKey={{ deckId: deck.deckId }}
                  deckName={deck.deckName}
                  commanderName={deck.commander.name}
                />
                <DeckShopActionsV1
                  slug={slug}
                  commanderName={deckCommanderLabelV1(deck)}
                  buyHereCount={ownershipTally.buyHere}
                  needed={cardsStillNeeded}
                  onAddAll={addBuyHereToCart}
                  onAddAllToBinder={addDeckToBinder}
                />
              </div>
            }
            tokens={
              payload.tokens ? (
                <DeckTokensStrip tokens={payload.tokens} slug={slug} deckId={deck.deckId} embedded />
              ) : null
            }
            nameSlot={
              <input
                className="deck-workspace-summary__name professor-mtg-input"
                value={nameDraft ?? deck.deckName}
                maxLength={120}
                placeholder="Name this deck…"
                onChange={(event) => setNameDraft(event.target.value)}
                onBlur={() => {
                  const next = (nameDraft ?? "").trim();
                  setNameDraft(null);
                  if (next && next !== deck.deckName) {
                    applyOps([{ op: "renameDeck", deckName: next }]);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                  if (event.key === "Escape") {
                    setNameDraft(null);
                    event.currentTarget.blur();
                  }
                }}
              />
            }
          />
        )}

        {synergyKey ? (
          <DeckSynergyBar
            cardName={
              deck.cards.find((card) => card.cardKey === synergyKey)?.name ?? "This card"
            }
            links={synergyLinks}
            loading={synergy.loading}
            error={synergy.error}
            semanticUnavailable={Boolean(synergy.synergy?.semanticUnavailable)}
            imageUrls={displayImageUrls}
            onClear={() => setSynergyKey(null)}
            onSelectCard={selectForSynergy}
          />
        ) : (
          <div className="sr-only">
            Click a card to look at it. Press and hold to pick it up, then drop it on Cart, Bench,
            or Cut.
          </div>
        )}

        <div className="deck-editor-toolbar border-b border-[var(--mtg-stone-border)] px-4 py-2.5 sm:px-5 lg:px-8">
          <div className="deck-editor-toolbar__controls">
            <DeckViewToggleV1 value={viewMode} onChange={setViewMode} />
            <button type="button" className="deck-toolbar-chip" disabled={!editor.canUndo} onClick={editor.undo}>
              Undo
            </button>
            <button type="button" className="deck-toolbar-chip" disabled={!editor.canRedo} onClick={editor.redo}>
              Redo
            </button>
            <button
              type="button"
              className={`deck-toolbar-chip${changeLogOpen ? " deck-toolbar-chip--on" : ""}`}
              aria-expanded={changeLogOpen}
              onClick={() => setChangeLogOpen((open) => !open)}
            >
              Change log
            </button>
            <DeckArrangeMenuV1
              groupMode={groupMode}
              sortMode={sortMode}
              onGroupChange={(mode) => {
                setGroupMode(mode);
                setFocusGroup(null);
              }}
              onSortChange={setSortMode}
            />

            {facets.length > 0 ? (
              <button
                type="button"
                className={`deck-toolbar-chip${filtersOpen || activeFacets.length ? " deck-toolbar-chip--on" : ""}`}
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((open) => !open)}
              >
                Filters{activeFacets.length ? ` · ${activeFacets.length}` : ""}
              </button>
            ) : null}

          </div>

          {changeLogOpen ? (
            <DeckChangeLogV1
              entries={deck.changeLog ?? []}
              disabled={editor.saving}
              onReplay={(ops) => {
                editor.applyOps(ops, { message: "Saved." });
              }}
            />
          ) : null}

          <div className="deck-editor-toolbar__queries">
            <label className="sr-only" htmlFor="deck-editor-filter">
              Search deck
            </label>
            <input
              id="deck-editor-filter"
              type="search"
              className="professor-mtg-input deck-toolbar-control deck-editor-toolbar__filter px-3 text-sm"
              placeholder="Search deck…"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
            <div className="deck-editor-toolbar__add min-w-0">
            <DeckEditorCardSearch
              slug={slug}
              buildId={buildId}
              deckId={deckId}
              inputRef={searchRef}
              boardOf={boardOf}
              onAdd={(hit, destination) =>
                applyOps([
                  {
                    op: "addCard",
                    oracleId: hit.oracleId,
                    name: hit.name,
                    board: destination,
                    isLand: hit.isLand,
                  },
                ])
              }
              onMove={(hit, destination) => {
                const card = deck.cards.find(
                  (candidate) =>
                    (hit.oracleId && candidate.oracleId === hit.oracleId) ||
                    candidate.name.toLowerCase() === hit.name.toLowerCase(),
                );
                if (card) move(card, destination);
              }}
              onMakeCommander={(hit) =>
                makeCommander({
                  oracleId: hit.oracleId,
                  name: hit.name,
                  colorIdentity: hit.colorIdentity,
                })
              }
            />
            </div>
            <button
              type="button"
              className="deck-toolbar-cart shrink-0"
              aria-expanded={cartOpen}
              onClick={() => setCartOpen((open) => !open)}
            >
              View cart
              <span className="deck-toolbar-cart__count">{cart.count}</span>
              <span className="deck-toolbar-cart__total">${(cart.subtotal ?? 0).toFixed(2)}</span>
            </button>
          </div>
          <p className="deck-editor-toolbar__tip">
            Tip: open a card or hold one to tag it, move boards, or promote an eligible card to
            commander.
          </p>

          {filtersOpen && facets.length > 0 ? (
            <div className="deck-editor-toolbar__facets">
              {facets.slice(0, 12).map((facet) => {
                const on = activeFacets.includes(facet.id);
                return (
                  <button
                    key={facet.id}
                    type="button"
                    aria-pressed={on}
                    className={`professor-mtg-chip professor-mtg-chip-btn shrink-0 ${on ? "professor-mtg-chip-btn--on" : ""}`}
                    onClick={() =>
                      setActiveFacets((current) =>
                        on ? current.filter((id) => id !== facet.id) : [...current, facet.id],
                      )
                    }
                  >
                    {facet.label} {facet.count}
                  </button>
                );
              })}
              {activeFacets.length > 0 ? (
                <button
                  type="button"
                  className="professor-mtg-link shrink-0 text-[10px]"
                  onClick={() => setActiveFacets([])}
                >
                  Clear
                </button>
              ) : null}
            </div>
          ) : null}

        </div>

        {/* Only for decks built by hand. A deck the Professor built already has
            a bracket read-out in the panel around this one, and two buttons
            called the same thing on one screen is worse than none. */}
        <div className="px-4 py-2 sm:px-5 lg:px-8 empty:hidden">
          {payload.legality ? (
            <DeckEditorStatus
              legality={payload.legality}
              editedByUser={deck.editedByUser}
              hasBaseline={(deck.baselineCards ?? []).length > 0}
              stale={editor.saving}
              onRevert={() => applyOps([{ op: "revertToBaseline" }])}
              onRegrade={readyToGrade ? () => setRegradeOpen(true) : undefined}
            />
          ) : null}
        </div>

        {/* The bench, above the deck's groups rather than among them.
            It sits outside the column container on purpose: a section flowing
            into the same CSS columns would land beside a group and read as one
            of them, and these cards are not in the 100.

            Above rather than below, because a benched card is a decision still
            waiting to be made and at the foot of ninety-nine rows it was a
            decision nobody could see. The list is capped and scrolls instead of
            growing: it is borrowing the space directly above the deck, and a
            bench of thirty would otherwise push the deck itself off screen.

            Nothing at all is drawn when nothing is benched — an empty Bench row
            would cost a line on every deck that never uses the feature. Once
            something is benched the header stays even if the filter excludes all
            of it, so a search can never make the bench look empty. */}
        {boardCounts.considering > 0 ? (
          <section className="professor-mtg-offdeck border-b border-[var(--mtg-stone-border)] px-4 py-3 sm:px-5">
            {sectionHeader(
              "Bench",
              sectionCount(benchCards, boardCounts.considering),
              "not in the 100",
            )}
            {benchCards.length > 0 ? (
              <div className="professor-mtg-offdeck-cards max-h-[11rem] overflow-y-auto pr-1">
                {offDeckBody(benchCards)}
              </div>
            ) : (
              <p className="professor-mtg-muted text-xs italic">
                No benched card matches that filter.
              </p>
            )}
          </section>
        ) : null}

        {shownGroups.length > 0 ? <MarkerLegendV1 handBuilt={handBuilt} /> : null}

        {showCommander || shownGroups.length > 0 ? (
          // CSS columns rather than a grid: sections vary in height, and a grid
          // would leave a tall Creatures section sitting next to a wall of space.
          //
          // The column width is per view because the right answer differs. The
          // tiling views pack their own cards and want the full width to do it
          // in. Stacks are single-file by nature, so they want many narrow
          // columns side by side. The text views sit in between.
          <div
            className={`px-4 pb-6 pt-5 sm:px-5 lg:px-8 ${
              viewMode === "grid" || viewMode === "spoiler"
                ? "columns-1 gap-6"
                : viewMode === "stacks"
                  ? "deck-editor-role-scroller"
                  : "deck-text-columns"
            }`}
          >
            {/* The commander sits outside the 99. It can be swapped: promoting
                another card demotes this one into the mainboard. */}
            {showCommander ? (
              <section className="mb-5 break-inside-avoid">
                {sectionHeader(deck.partner ? "Commanders" : "Commander", deck.partner ? "2" : "1")}
                {deckCommandersV1(deck).map((commander) => (
                  <div key={commander.oracleId} className="professor-mtg-card-row flex items-center gap-2 py-1.5">
                    <span className="professor-mtg-muted w-4 shrink-0 text-right text-[11px] tabular-nums">
                      1
                    </span>
                    <CardNameHoverPreview
                      name={commander.name}
                      imageUrl={displayImageUrls[commander.name]}
                      className="min-w-0 shrink"
                    />
                    <span className="flex-1" />
                    <span className="professor-mtg-muted text-[10px]">command zone</span>
                  </div>
                ))}
              </section>
            ) : null}
            {shownGroups.map(([label, cards]) => (
              <section key={label} className="mb-5 min-w-0 break-inside-avoid">
                {sectionHeader(label, String(copiesOfV1(cards)))}
                {sectionBody(cards)}
              </section>
            ))}
          </div>
        ) : null}

        {/* Owed whenever none of the deck is on screen, which a focused group
            narrowed to nothing by the filter can cause as easily as an empty
            deck can. Without it the list is blank under a lit distribution bar
            and nothing says why. */}
        {visibleGroups.length === 0 ? (
          <p className="professor-mtg-muted px-5 pb-6 text-center text-sm italic">
            {activeFocus && partition.deckCards.length > 0
              ? `No card in ${activeFocus} matches that filter.`
              : boardCounts.mainboard > 0
                ? "No cards in the deck match that filter."
                : boardCounts.considering > 0
                  ? "Every card is on the bench. Hold one and drop it on Deck to play it."
                  : "There are no cards in this deck yet — add one with the search box."}
          </p>
        ) : null}

        {/* The way back for a cut card.
            Cutting takes a card out of the view but leaves it on the `cut`
            board, so a mis-drop mid-drag is recoverable. The toast's Undo covers
            the moment after the drop; this covers the rest of the session, and
            without it a cut would be indistinguishable from a deletion. The
            count is of every cut card, never a filtered subset, because a
            recovery route a filter can hide is not a recovery route. */}
        {boardCounts.cut > 0 ? (
          <div className="px-4 pb-6 sm:px-5">
            <button
              type="button"
              className="professor-mtg-link text-[11px]"
              aria-expanded={showCut}
              onClick={() => setShowCut((open) => !open)}
            >
              {boardCounts.cut} cut card{boardCounts.cut === 1 ? "" : "s"} ·{" "}
              {showCut ? "hide" : "show"}
            </button>
            {showCut ? (
              <section className="professor-mtg-offdeck mt-3 pt-4">
                {sectionHeader(
                  "Cut",
                  sectionCount(cutCards, boardCounts.cut),
                  "move one to Deck to put it back",
                )}
                {cutCards.length > 0 ? (
                  <div className="professor-mtg-offdeck-cards">{offDeckBody(cutCards)}</div>
                ) : (
                  <p className="professor-mtg-muted text-xs italic">
                    No cut card matches that filter.
                  </p>
                )}
              </section>
            ) : null}
          </div>
        ) : null}

        <DeckInsightDrawer
          open={regradeOpen}
          title="This deck, measured"
          subtitle={`Bracket and score for ${deckCommanderLabelV1(deck)} and the ${libraryCount} cards in the deck right now — not for the list as it was built.`}
          onClose={() => setRegradeOpen(false)}
        >
          {roleDistribution ? (
            <div className="mb-5">
              <DeckDistributionStrip
                embedded
                distribution={roleDistribution}
                axisLabel="What it does"
                focused={activeFocus}
                onFocus={setFocusGroup}
              />
              {colorBalance ? (
                <div className="mt-3">
                  <ColorBalanceStrip balance={colorBalance} />
                </div>
              ) : null}
            </div>
          ) : null}
          <DeckRegradePanelV1
            slug={slug}
            commanderName={deck.commander.name}
            commanderOracleId={deck.commander.oracleId}
            partnerName={deck.partner?.name ?? null}
            cards={mainboardCards}
            requestedBracket={deck.bracket}
            deckKey={{ buildId, deckId }}
            revision={deck.revision}
          />
        </DeckInsightDrawer>

        {revealCard ? (
          <CardRevealOverlay
            card={revealCard}
            markers={deck.markers}
            imageUrl={inspectImageUrl(revealCard)}
            inventory={enrichment.inventoryByName[revealCard.name]}
            tcgPrice={tcgPriceForCardName(enrichment.tcgPricesByName, revealCard.name)}
            cartEligible={cartEligible(revealCard)}
            synergySelected={synergyKey === revealCard.cardKey}
            onCart={() => addToCart(revealCard)}
            onSynergy={() => selectForSynergy(revealCard.cardKey)}
            onMove={(destination) => move(revealCard, destination)}
            onRemove={
              revealCard.origin === "user"
                ? () => applyOps([{ op: "removeCard", cardKey: revealCard.cardKey }])
                : undefined
            }
            onMakeCommander={
              revealCard.canBeCommander && revealCard.oracleId
                ? () => makeCommanderFromCard(revealCard)
                : undefined
            }
            slug={slug}
            shelfCopies={enrichment.inventoryByName[revealCard.name]?.shelfCopies}
            displayedPrinting={revealCard.printing ?? enrichment.faces[revealCard.name]}
            onSetPrinting={(printing) =>
              applyOps([{ op: "setPrinting", cardKey: revealCard.cardKey, printing }], {
                undo: [
                  {
                    op: "setPrinting",
                    cardKey: revealCard.cardKey,
                    printing: revealCard.printing ?? null,
                  },
                ],
              })
            }
            showOrigin={!handBuilt}
            onAddToCollection={() => addCardsToCollection([revealCard])}
            onClose={() => setRevealKey(null)}
          />
        ) : null}

        {cartFlash ? (
          <div className="pointer-events-none sticky bottom-3 z-30 flex justify-start px-4 sm:px-5">
            <p
              role="status"
              aria-live="polite"
              className="professor-mtg-toast px-3 py-2 text-[12px] text-[var(--ok)]"
            >
              {cartFlash} added to your cart
            </p>
          </div>
        ) : null}

        <DeckEditorToast editor={editor} />
      </div>
    <DeckCartDrawerV1 slug={slug} open={cartOpen} onClose={() => setCartOpen(false)} />
    </CardGrabProviderV1>
    </CardImageUrlsProviderV1>
  );
}

export function ProfessorDeckEditorPanel(props: ComponentProps<typeof ProfessorDeckEditorBody>) {
  const ready = useHasDeckSpotlight();
  if (ready) return <ProfessorDeckEditorBody {...props} />;
  return (
    <DeckSpotlightProvider>
      <ProfessorDeckEditorBody {...props} />
    </DeckSpotlightProvider>
  );
}

/**
 * Save state and the last reversible change.
 *
 * Errors stay until dismissed; a successful save clears itself, because a
 * confirmation that needs acknowledging is worse than no confirmation.
 */
function DeckEditorToast({ editor }: { editor: ReturnType<typeof useDeckEditor> }) {
  const { notice, saving, dismissNotice } = editor;

  useEffect(() => {
    if (!notice || notice.kind !== "info") return;
    const timer = setTimeout(dismissNotice, 6000);
    return () => clearTimeout(timer);
  }, [notice, dismissNotice]);

  if (!notice && !saving) return null;

  return (
    <div className="pointer-events-none sticky bottom-3 z-30 flex justify-end px-4 sm:px-5">
      <div
        role="status"
        aria-live="polite"
        className={`professor-mtg-toast pointer-events-auto flex items-center gap-3 px-3 py-2 text-[12px] ${
          notice?.kind === "error" ? "professor-mtg-toast--error" : ""
        }`}
      >
        <span className={notice?.kind === "error" ? "text-[#f0a8a0]" : "professor-mtg-body"}>
          {notice?.message ?? "Saving…"}
        </span>
        {notice?.undo?.length ? (
          <button
            type="button"
            className="professor-mtg-link text-[11px]"
            onClick={() => {
              dismissNotice();
              editor.undo();
            }}
          >
            Undo
          </button>
        ) : null}
        {notice ? (
          <button
            type="button"
            className="professor-mtg-icon-btn"
            aria-label="Dismiss"
            onClick={dismissNotice}
          >
            ✕
          </button>
        ) : null}
      </div>
    </div>
  );
}
