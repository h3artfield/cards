"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { LiveCardScanner, type LiveScanMatchPayload } from "@/components/LiveCardScanner";
import { adminFetch } from "@/lib/api-client";
import type { CardLabelV1 } from "@/lib/inventory/card-label";
import {
  MANUAL_FINISHES,
  MANUAL_FINISH_LABELS,
  MANUAL_LANGUAGES,
  MANUAL_LANGUAGE_LABELS,
  manualBuyOfferTotals,
  manualListingChoices,
  manualListingLabel,
  type ManualFinish,
  type ManualLanguage,
  type ManualStockChannel,
} from "@/lib/inventory/manual-add";
import { resolveMagicPrinting, staffCandidateView } from "@/lib/collectible-variant/resolve";
import type { ConditionEstimate } from "@/lib/types";

function nameHoldsPhrase(name: string, query: string): boolean {
  const typed = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (typed.length < 2) return false;
  return name.toLowerCase().replace(/\s+/g, " ").includes(typed);
}

type PrintingHit = {
  scryfallId: string;
  name: string;
  setName?: string;
  setCode: string;
  collectorNumber: string;
  rarity?: string;
  imageNormal?: string;
  typeLine?: string;
  /** The finishes this printing comes in. Missing (a camera scan) means any. */
  finishes?: ManualFinish[];
  promoTypes?: string[];
  prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
  tcgplayerId?: string;
  tcgplayerRainbowId?: string;
  releasedAt?: string;
};

/** One card name from the search: step one of finding a card. */
type NameHit = { name: string; typeLine?: string; imageNormal?: string; otherName?: string; viaOtherName?: boolean };

/** A card filled in, but not on the inventory sheet until the batch is added. */
type StagedAdd = {
  key: string;
  printing: PrintingHit;
  condition: ConditionEstimate;
  finish: ManualFinish;
  language?: ManualLanguage;
  channel: ManualStockChannel;
  quantity: number;
  /** Shelf price, what the copy will be listed for. */
  price: string;
  /** Market price the buy offer is taken from. Missing on rows staged before offers existed. */
  market?: number | null;
  unitCost: string;
  treatment?: string;
  error?: string;
};

const STAGE_KEY = "tgl-add-cards-stage";
const STAGE_PREVIEW_WIDTH = 224;
const STAGE_PREVIEW_HEIGHT = 312;

function readStaged(): StagedAdd[] {
  if (typeof sessionStorage === "undefined") return [];
  try {
    const raw = sessionStorage.getItem(STAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (row): row is StagedAdd =>
        Boolean(row) &&
        typeof row === "object" &&
        typeof (row as StagedAdd).key === "string" &&
        typeof (row as StagedAdd).printing?.scryfallId === "string" &&
        typeof (row as StagedAdd).printing?.name === "string",
    );
  } catch {
    return [];
  }
}

type AddedRow = {
  /** One line per add, so adding the same card twice gives two lines. */
  key: string;
  /** The inventory row the copies went to. */
  id: string;
  label: string;
  quantity: number;
  warning?: string;
  /** Said when the copies joined a listing that was already there. */
  notice?: string;
};

/** The finishes to offer for a printing, and which one to start on. */
function finishChoices(hit: PrintingHit | null): ManualFinish[] {
  const offered = MANUAL_FINISHES.filter((finish) => hit?.finishes?.includes(finish));
  return offered.length ? offered : [...MANUAL_FINISHES];
}

const CONDITIONS: { value: ConditionEstimate; label: string }[] = [
  { value: "NM", label: "Near Mint" },
  { value: "LP", label: "Lightly Played" },
  { value: "MP", label: "Moderately Played" },
  { value: "HP", label: "Heavily Played" },
  { value: "DMG", label: "Damaged" },
];

function specialtyViews(hit: PrintingHit) {
  if (hit.tcgplayerRainbowId) return [];
  const resolution = resolveMagicPrinting({
    name: hit.name,
    setCode: hit.setCode,
    collectorNumber: hit.collectorNumber,
    scryfallId: hit.scryfallId,
    finishes: hit.finishes ?? [],
    promoTypes: hit.promoTypes,
    tcgplayerId: hit.tcgplayerId,
    prices: hit.prices,
  });
  if (!resolution.candidates.some((row) => row.treatment.values.length > 0)) return [];
  if (resolution.candidates.length < 2) return [];
  return resolution.candidates.map((variant) => ({ ...staffCandidateView(variant), fingerprint: variant.fingerprint }));
}

function printingLabel(hit: PrintingHit): string {
  const set = hit.setName ?? hit.setCode.toUpperCase();
  return `${hit.name} — ${set} #${hit.collectorNumber}`;
}

function offerMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

/** Cash and store credit for the cards waiting in the staging list. */
function StagedOfferTotals({ rows, rates }: { rows: StagedAdd[]; rates: { cashRate: number; creditRate: number } | null }) {
  if (!rates) {
    return <p className="mt-1 text-[11px] text-[#3f3428]">Store pricing settings are still loading.</p>;
  }
  const totals = manualBuyOfferTotals(
    rows.map((row) => ({
      market: typeof row.market === "number" && row.market > 0 ? row.market : Number(row.price),
      quantity: row.quantity,
    })),
    rates,
  );
  return (
    <div className="mt-1">
      <p className="text-sm font-semibold text-[#14110e]">
        Cash offer {offerMoney(totals.cash)}
        <span className="mx-2 font-normal text-[#6b5e4a]">·</span>
        Store credit {offerMoney(totals.credit)}
      </p>
      <p className="text-[11px] text-[#3f3428]">
        Cash is {Math.round(rates.cashRate * 100)}% of market. Store credit is {Math.round(rates.creditRate * 100)}%. These are the store's pricing settings.
        {totals.unpriced > 0
          ? ` ${totals.unpriced} ${totals.unpriced === 1 ? "card has" : "cards have"} no price, so ${totals.unpriced === 1 ? "it is" : "they are"} not in these totals.`
          : ""}
      </p>
    </div>
  );
}

/**
 * Clerk entry for stock that never came from a CSV: packs we opened, or a trade
 * taken at the counter. Picking the printing links the row to the catalog so it
 * shows up in the deck builder, and the row is immediately ready for Shopify.
 */
export function AddCardsPanel({
  onAdded,
  startOpen = false,
}: {
  onAdded: () => void;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  useEffect(() => {
    if (startOpen) setOpen(true);
  }, [startOpen]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PrintingHit[]>([]);
  // Step one: every card with the typed words in its name. Step two: the chosen card's printings.
  const [names, setNames] = useState<NameHit[]>([]);
  const [listNote, setListNote] = useState<string | null>(null);
  const [pickedName, setPickedName] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<PrintingHit | null>(null);

  const [condition, setCondition] = useState<ConditionEstimate>("NM");
  const [finish, setFinish] = useState<ManualFinish>("nonfoil");
  const [language, setLanguage] = useState<ManualLanguage>("en");
  const [specialtyPicked, setSpecialtyPicked] = useState("");
  const [specialtyTreatment, setSpecialtyTreatment] = useState("");
  const [buyRates, setBuyRates] = useState<{ cashRate: number; creditRate: number } | null>(null);
  useEffect(() => {
    adminFetch("/api/admin/settings")
      .then((res) => res.json())
      .then((body: { settings?: { defaultCashPercent?: number; defaultTradePercent?: number } }) => {
        const cashRate = body.settings?.defaultCashPercent;
        const creditRate = body.settings?.defaultTradePercent;
        if (typeof cashRate === "number" && typeof creditRate === "number") setBuyRates({ cashRate, creditRate });
      })
      .catch(() => undefined);
  }, []);
  const finishes = finishChoices(selected);
  const specialty = selected ? specialtyViews(selected) : [];
  /** Picks the card. A specialty printing stays unselected until staff choose a finish. */
  function choose(hit: PrintingHit) {
    setSelected(hit);
    const views = specialtyViews(hit);
    setSpecialtyPicked("");
    setSpecialtyTreatment("");
    if (views.length === 0) setFinish(finishChoices(hit)[0]!);
  }
  const [quantity, setQuantity] = useState("1");
  const [channel, setChannel] = useState<ManualStockChannel>("both");
  const [price, setPrice] = useState("");
  const [marketQuote, setMarketQuote] = useState<number | null>(null);
  const [priceNote, setPriceNote] = useState<string | null>(null);
  const [pricing, setPricing] = useState(false);
  const [unitCost, setUnitCost] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<AddedRow[]>([]);
  const [staged, setStaged] = useState<StagedAdd[]>([]);
  const stageListRef = useRef<HTMLUListElement>(null);
  const [stageHover, setStageHover] = useState<{
    key: string;
    name: string;
    detail: string;
    src?: string;
    left: number;
    top: number;
  } | null>(null);
  const [stageReady, setStageReady] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [printing, setPrinting] = useState<string | null>(null);
  const [printNote, setPrintNote] = useState<string | null>(null);
  const addCount = useRef(0);
  const suggestListId = useId();
  const [suggestions, setSuggestions] = useState<Array<{ name: string; printedName?: string }>>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestIndex, setSuggestIndex] = useState(0);
  const suggestRoot = useRef<HTMLDivElement>(null);
  const suggestHold = useRef("");

  /**
   * QR stickers for cards added in this sitting: one per copy added, not one
   * per copy on the shelf (a card that joined an existing listing gets
   * stickers only for the new copies).
   */
  async function printLabels(rows: AddedRow[], which: string) {
    if (!rows.length) return;
    setPrinting(which);
    setPrintNote(null);
    try {
      const copies = new Map<string, number>();
      for (const row of rows) copies.set(row.id, (copies.get(row.id) ?? 0) + row.quantity);
      const res = await adminFetch("/api/admin/inventory/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...copies.keys()] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load labels");
      const labels = ((data.labels ?? []) as CardLabelV1[])
        .filter((label) => copies.has(label.inventoryItemId))
        .map((label) => ({ ...label, copies: copies.get(label.inventoryItemId)! }));
      const printed = new Set(labels.map((label) => label.inventoryItemId));
      const missingNames = [...new Set(rows.filter((row) => !printed.has(row.id)).map((row) => row.label))];
      if (!labels.length) {
        setPrintNote(
          missingNames.length
            ? `No label could be made for ${missingNames.join(", ")}.`
            : "No label could be made. The card may have sold or been removed since it was added.",
        );
        return;
      }
      const { buildCardLabelPdfV1 } = await import("@/lib/inventory/card-label-pdf");
      const blob = await buildCardLabelPdfV1(labels, { perCopy: true });
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
      const stickers = labels.reduce((n, label) => n + label.copies, 0);
      setPrintNote(
        `${stickers} ${stickers === 1 ? "sticker" : "stickers"} for ${labels.length} ${labels.length === 1 ? "card" : "cards"}. Print at 100% (actual size) to the LabelWriter.` +
          (missingNames.length ? ` No label for ${missingNames.join(", ")}.` : ""),
      );
    } catch (err) {
      setPrintNote(err instanceof Error ? err.message : "Could not make the labels");
    } finally {
      setPrinting(null);
    }
  }

  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const saved = readStaged();
    setStaged((current) => (current.length ? current : saved));
    setStageReady(true);
  }, []);

  useEffect(() => {
    if (!stageReady) return;
    sessionStorage.setItem(STAGE_KEY, JSON.stringify(staged));
  }, [staged, stageReady]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || q === suggestHold.current) {
      setSuggestions([]);
      setSuggestOpen(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void adminFetch(
        `/api/admin/inventory/scryfall-search?suggest=1&q=${encodeURIComponent(q)}`,
        { signal: controller.signal },
      )
        .then(async (res) => {
          const data = (await res.json()) as {
            names?: string[];
            suggestions?: Array<{ name?: string; printedName?: string }>;
          };
          if (!res.ok) return;
          const rows = (data.suggestions ?? [])
            .filter((row): row is { name: string; printedName?: string } => typeof row?.name === "string" && row.name.trim().length > 0)
            .map((row) => ({ name: row.name.trim(), printedName: row.printedName?.trim() || undefined }));
          const names = rows.length
            ? rows
            : (data.names ?? []).filter((name): name is string => typeof name === "string").map((name) => ({ name }));
          setSuggestions(names);
          setSuggestIndex(0);
          setSuggestOpen(names.length > 0);
        })
        .catch(() => {
          /* The next keystroke cancelled this lookup. */
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    function onDocClick(event: MouseEvent) {
      if (!suggestRoot.current?.contains(event.target as Node)) setSuggestOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  function pickSuggestedName(name: string) {
    suggestHold.current = name;
    setQuery(name);
    setSuggestOpen(false);
    setSuggestions([]);
    void showPrintings(name);
  }

  async function runSearch() {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSuggestOpen(false);
    setError(null);
    setListNote(null);
    setSelected(null);
    setHits([]);
    setPickedName(null);
    try {
      const res = await adminFetch(
        `/api/admin/inventory/scryfall-search?names=1&q=${encodeURIComponent(q)}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Card search failed");
      const found = (data.names ?? []) as NameHit[];
      setNames(found);
      if (!found.length && data.failed) setError("The card database didn't answer. Try the search again.");
      else if (!found.length) setError(q.length < 2 ? "Type at least two letters." : `No card has “${q}” in its name.`);
      else if (found.length === 1) void showPrintings(found[0]!.name);
      else {
        const total = Number(data.total) || found.length;
        setListNote(
          data.truncated
            ? `Showing ${found.length.toLocaleString()} of ${total.toLocaleString()} cards with “${q}” in the name. Type more of the name to narrow it.`
            : `${found.length.toLocaleString()} cards with “${q}” in the name.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Card search failed");
    } finally {
      setSearching(false);
    }
  }

  /** Step two: every printing of the card that was picked, newest first. */
  async function showPrintings(name: string) {
    setPickedName(name);
    setHits([]);
    setSearching(true);
    setError(null);
    try {
      const res = await adminFetch(
        `/api/admin/inventory/scryfall-search?name=${encodeURIComponent(name)}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load the printings");
      const found = (data.printings ?? []) as PrintingHit[];
      setHits(found.flatMap(hit => manualListingChoices(hit)));
      if (!found.length && data.failed) setError("The card database didn't answer. Pick the card again.");
      else if (!found.length) setError(`No printings found for ${name}.`);
      else if (data.truncated) setError(`Showing the newest ${found.length.toLocaleString()} of ${Number(data.total).toLocaleString()} printings.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the printings");
    } finally {
      setSearching(false);
    }
  }

  function reset() {
    setSelected(null);
    setHits([]);
    setNames([]);
    setListNote(null);
    setPickedName(null);
    setQuery("");
    setQuantity("1");
    setPrice("");
    setPriceNote(null);
    setUnitCost("");
    searchRef.current?.focus();
  }

  /** Fill Price each from JustTCG → shelf rules whenever the printing, condition or finish changes. */
  useEffect(() => {
    if (!selected) {
      setPrice("");
      setMarketQuote(null);
      setPriceNote(null);
      return;
    }
    let active = true;
    setPricing(true);
    setPrice("");
    setMarketQuote(null);
    setPriceNote(null);
    void adminFetch("/api/admin/inventory/manual-add/price", {
      method: "POST",
      body: JSON.stringify({
        scryfallId: selected.scryfallId,
        condition,
        finish,
        language,
      }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok) throw new Error(data.error ?? "Could not price this card");
        const quote = data.quote as
          | { shelfPrice: number; market: number; note?: string }
          | null
          | undefined;
        if (!quote) {
          setPrice("");
          setMarketQuote(null);
          setPriceNote(
            data.reason === "no_tcgplayer_id"
              ? "No TCGplayer id — enter a price by hand."
              : "No market price found — enter a price by hand.",
          );
          return;
        }
        setPrice(quote.shelfPrice.toFixed(2));
        setMarketQuote(quote.market);
        setPriceNote(
          quote.note
            ? `${quote.note} · market $${quote.market.toFixed(2)}`
            : `From market $${quote.market.toFixed(2)}`,
        );
      })
      .catch((err) => {
        if (!active) return;
        setPrice("");
        setMarketQuote(null);
        setPriceNote(err instanceof Error ? err.message : "Could not price this card");
      })
      .finally(() => {
        if (active) setPricing(false);
      });
    return () => {
      active = false;
    };
  }, [selected, condition, finish, language]);

  function stageCurrent() {
    if (!selected) return;
    if (specialty.length > 0 && !specialtyPicked) {
      setError("Choose the physical finish before adding this card.");
      return;
    }
    const qty = Math.floor(Number(quantity));
    if (!Number.isFinite(qty) || qty < 1) {
      setError("Quantity has to be at least 1.");
      return;
    }
    const typed = price.trim() ? Number(price) : 0;
    if (!Number.isFinite(typed) || typed <= 0) {
      setError("Wait for the price, or enter one, before adding it to the list.");
      return;
    }
    setError(null);
    const market = marketQuote != null && marketQuote > 0 ? marketQuote : typed;
    setStaged((prev) => [
      {
        key: crypto.randomUUID(),
        printing: selected,
        condition,
        finish,
        language,
        channel,
        quantity: qty,
        price: price.trim(),
        market,
        unitCost: unitCost.trim(),
        treatment: selected.tcgplayerRainbowId && finish === "foil" ? "Rainbow Foil" :
          specialtyTreatment && specialtyTreatment !== "None" ? specialtyTreatment : undefined,
      },
      ...prev,
    ]);
    reset();
  }

  async function postStaged(row: StagedAdd) {
    const typed = Number(row.price);
    const res = await adminFetch("/api/admin/inventory/manual-add", {
      method: "POST",
      body: JSON.stringify({
        displayName: row.printing.name,
        setName: row.printing.setName ?? row.printing.setCode.toUpperCase(),
        cardNumber: row.printing.collectorNumber,
        category: "magic",
        condition: row.condition,
        finish: row.finish,
        language: row.language ?? "en",
        treatment: row.treatment,
        expectedProductId: row.printing.tcgplayerRainbowId ? (row.finish === "foil" ? row.printing.tcgplayerRainbowId : row.printing.tcgplayerId) : undefined,
        channel: row.channel,
        quantity: row.quantity,
        ...(typed > 0 ? { price: typed } : {}),
        unitCost: row.unitCost.trim() ? Number(row.unitCost) : undefined,
        scryfallId: row.printing.scryfallId,
        imageUrl: row.printing.imageNormal,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Could not add the cards");
    return data as {
      item?: { id?: string };
      catalogWarning?: string;
      shopifyWarning?: string;
      notice?: string;
    };
  }

  async function commitStaged() {
    if (!staged.length || committing) return;
    setCommitting(true);
    setError(null);
    const remain: StagedAdd[] = [];
    const done: AddedRow[] = [];
    for (const row of staged) {
      try {
        const data = await postStaged(row);
        done.push({
          key: `add-${(addCount.current += 1)}`,
          id: data.item?.id ?? row.printing.scryfallId,
          label: `${printingLabel(row.printing)}${row.finish === "nonfoil" ? "" : ` (${manualListingLabel(row.printing, row.finish)})`}${row.language && row.language !== "en" ? ` · ${MANUAL_LANGUAGE_LABELS[row.language]}` : ""}`,
          quantity: row.quantity,
          warning: [data.catalogWarning, data.shopifyWarning].filter(Boolean).join(" "),
          notice: data.notice,
        });
      } catch (err) {
        remain.push({
          ...row,
          error: err instanceof Error ? err.message : "Could not add the cards",
        });
      }
    }
    setStaged(remain);
    if (done.length) {
      setAdded((prev) => [...done, ...prev]);
      onAdded();
    }
    setCommitting(false);
  }

  if (!open) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Add cards</h3>
            <p className="text-xs text-slate-600">
              Enter singles from packs you opened or a counter trade.
              {staged.length
                ? ` ${staged.length} ${staged.length === 1 ? "card is" : "cards are"} waiting to be added.`
                : ""}
            </p>
          </div>
          <Button onClick={() => setOpen(true)}>Add cards</Button>
        </div>
      </div>
    );
  }

  function handleCameraScan(payload: LiveScanMatchPayload) {
    if (!payload.card) return;
    if (payload.card.setCode?.toLowerCase() === "sld" || /secret lair/i.test(payload.card.setName ?? "")) {
      const scan = payload.card;
      setScannerOpen(false);
      setSelected(null);
      setPickedName(scan.name);
      setHits([]);
      setError(null);
      setSearching(true);
      void adminFetch("/api/admin/inventory/scryfall-search?q=" + encodeURIComponent(scan.catalogId))
        .then(async res => {
          const hit = ((await res.json()).results as PrintingHit[] | undefined)?.find(row => row.scryfallId === scan.catalogId);
          if (!hit) throw new Error("Printing unavailable");
          const options = manualListingChoices(hit);
          if (options.length === 1) choose(hit);
          else setHits(options);
        })
        .catch(() => setError("Could not confirm this Secret Lair printing. Search by name to try again."))
        .finally(() => setSearching(false));
      return;
    }
    choose({
      scryfallId: payload.card.catalogId,
      name: payload.card.name,
      setName: payload.card.setName,
      setCode: payload.card.setCode ?? "",
      collectorNumber: payload.card.cardNumber ?? "",
      imageNormal: payload.card.imageUrl ?? payload.frontImageUrl,
    });
    setScannerOpen(false);
    setError(null);
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Add cards</h3>
          <p className="text-xs text-slate-600">
            Scan with the live camera or search by name. Price is filled from
            our market feed (same shelf rules as import); you can still edit it.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => setScannerOpen((v) => !v)}
          >
            {scannerOpen ? "Hide Scanner" : "📷 Live Scan"}
          </Button>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Done
          </Button>
        </div>
      </div>

      {scannerOpen && (
        <div className="mt-3 h-96 overflow-hidden rounded-xl border border-slate-300">
          <LiveCardScanner
            onCardDetected={handleCameraScan}
            autoAdd
          />
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <div ref={suggestRoot} className="relative min-w-[16rem] flex-1">
          <input
            ref={searchRef}
            value={query}
            role="combobox"
            aria-expanded={suggestOpen}
            aria-controls={suggestListId}
            aria-autocomplete="list"
            aria-activedescendant={
              suggestOpen && suggestions[suggestIndex] ? `${suggestListId}-${suggestIndex}` : undefined
            }
            onChange={(e) => {
              suggestHold.current = "";
              setQuery(e.target.value);
              setSuggestOpen(true);
            }}
            onFocus={() => {
              if (suggestions.length > 0) setSuggestOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && suggestions.length) {
                e.preventDefault();
                setSuggestOpen(true);
                setSuggestIndex((i) => Math.min(suggestions.length - 1, i + 1));
                return;
              }
              if (e.key === "ArrowUp" && suggestions.length) {
                e.preventDefault();
                setSuggestIndex((i) => Math.max(0, i - 1));
                return;
              }
              if (e.key === "Escape") {
                setSuggestOpen(false);
                return;
              }
              if (e.key === "Enter") {
                e.preventDefault();
                if (suggestOpen && suggestions[suggestIndex]) {
                  pickSuggestedName(suggestions[suggestIndex].name);
                  return;
                }
                void runSearch();
              }
            }}
            placeholder="Card name, e.g. Lightning Bolt"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            aria-label="Card name"
          />
          {suggestOpen && suggestions.length > 0 ? (
            <ul
              id={suggestListId}
              role="listbox"
              className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl"
            >
              {suggestions.map((suggestion, index) => (
                <li key={`${suggestion.name}-${suggestion.printedName ?? ""}`} id={`${suggestListId}-${index}`} role="option" aria-selected={index === suggestIndex}>
                  <button
                    type="button"
                    className={`block w-full px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-50 ${
                      index === suggestIndex ? "bg-slate-100" : ""
                    }`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pickSuggestedName(suggestion.name)}
                  >
                    <span className="block">{suggestion.printedName ?? suggestion.name}</span>
                    {suggestion.printedName ? (
                      <span className="block text-xs text-slate-600">{suggestion.name}</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <Button variant="secondary" onClick={runSearch} disabled={searching}>
          {searching ? "Searching…" : "Search"}
        </Button>
      </div>

      {names.length > 1 && !pickedName && !selected ? (
        <div className="mt-3">
          {listNote ? (
            <p className="text-xs text-slate-600" role="status">
              {listNote}
            </p>
          ) : null}
          <ul className="mt-1 max-h-96 space-y-1 overflow-y-auto" aria-label="Cards found">
            {names.map((hit) => (
              <li key={hit.name}>
                <button
                  type="button"
                  onClick={() => void showPrintings(hit.name)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left hover:bg-slate-50"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-slate-900">
                      {hit.viaOtherName && hit.otherName && nameHoldsPhrase(hit.otherName, query) && !nameHoldsPhrase(hit.name, query)
                        ? hit.otherName
                        : hit.name}
                    </span>
                    {hit.viaOtherName ? (
                      <span className="block text-xs text-slate-600">
                        {hit.otherName && nameHoldsPhrase(hit.otherName, query) && !nameHoldsPhrase(hit.name, query)
                          ? hit.name
                          : hit.otherName
                            ? `Also printed as ${hit.otherName}`
                            : "Found under another name it was printed with"}
                      </span>
                    ) : null}
                  </span>
                  {hit.typeLine ? (
                    <span className="shrink-0 text-xs text-slate-600">{hit.typeLine}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {pickedName && !selected ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-600" role="status">
            {hits.length
              ? `${pickedName}: ${hits.length.toLocaleString()} ${hits.length === 1 ? "printing" : "printings"}, newest first. Pick the one in your hand.`
              : searching
                ? `Loading printings of ${pickedName}…`
                : pickedName}
          </p>
          {names.length > 1 ? (
            <button
              type="button"
              onClick={() => {
                setPickedName(null);
                setHits([]);
                setError(null);
              }}
              className="text-xs font-medium text-slate-600 underline"
            >
              Back to the list
            </button>
          ) : null}
        </div>
      ) : null}

      {hits.length && !selected ? (
        <ul className="mt-2 max-h-96 space-y-1 overflow-y-auto" aria-label="Printings">
          {hits.map((hit) => (
            <li key={`${hit.scryfallId}-${hit.finishes?.join("-")}`}>
              <button
                type="button"
                onClick={() => {
                  choose(hit);
                  setError(null);
                }}
                className="flex w-full items-center gap-3 rounded-lg border border-slate-200 p-2 text-left hover:bg-slate-50"
              >
                {hit.imageNormal ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={hit.imageNormal}
                    alt=""
                    className="h-14 w-10 rounded object-cover"
                  />
                ) : null}
                <span className="text-sm">
                  <span className="font-medium text-slate-900">{hit.name}</span>
                  <span className="block text-xs text-slate-600">
                    {hit.setName ?? hit.setCode.toUpperCase()} #
                    {hit.collectorNumber}
                    {hit.rarity ? ` · ${hit.rarity}` : ""}
                    {hit.releasedAt ? ` · ${hit.releasedAt.slice(0, 4)}` : ""}
                    {hit.finishes?.length && !hit.tcgplayerRainbowId ? ` · ${hit.finishes.map((f) => MANUAL_FINISH_LABELS[f].toLowerCase()).join(", ")}` : ""}
                    {hit.tcgplayerRainbowId ? <strong className="ml-2 rounded border px-2 py-0.5">{manualListingLabel(hit, finishChoices(hit)[0])}</strong> : null}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {selected ? (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              {selected.imageNormal ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selected.imageNormal}
                  alt=""
                  className="h-20 w-14 rounded object-cover"
                />
              ) : null}
              <div>
                <p className="text-sm font-medium text-slate-900">
                  {selected.name}
                </p>
                <p className="text-xs text-slate-600">
                  {selected.setName ?? selected.setCode.toUpperCase()} #
                  {selected.collectorNumber}
                  {selected.tcgplayerRainbowId ? " · TCGplayer #" + (finish === "foil" ? selected.tcgplayerRainbowId : selected.tcgplayerId) : ""}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => (hits.length ? setSelected(null) : reset())}
              className="text-xs font-medium text-slate-600 underline"
            >
              Change card
            </button>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <label className="text-xs font-medium text-slate-700">
              Condition
              <select
                value={condition}
                onChange={(e) =>
                  setCondition(e.target.value as ConditionEstimate)
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              >
                {CONDITIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            {specialty.length === 0 ? (
            <label className="text-xs font-medium text-slate-700">
              Finish
              <select
                value={finish}
                disabled={!!selected.tcgplayerRainbowId}
                onChange={(e) => setFinish(e.target.value as ManualFinish)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              >
                {finishes.map((f) => (
                  <option key={f} value={f}>
                    {manualListingLabel(selected, f)}
                  </option>
                ))}
              </select>
            </label>
            ) : null}

            {specialty.length > 0 ? (
              <div className="sm:col-span-3 lg:col-span-6">
                <p className="text-xs font-medium text-slate-700">This printing has more than one physical finish. Choose one.</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {specialty.map((option) => (
                    <Button
                      key={option.fingerprint}
                      type="button"
                      variant={specialtyPicked === option.fingerprint ? "primary" : "secondary"}
                      onClick={() => {
                        setFinish(option.finish === "etched" ? "etched" : option.finish === "nonfoil" ? "nonfoil" : "foil");
                        setSpecialtyPicked(option.fingerprint);
                        setSpecialtyTreatment(option.treatment);
                      }}
                    >
                      {option.treatment === "None" ? option.finish : option.treatment}
                      {option.price != null ? ` · $${option.price.toFixed(2)}` : " · exact price unavailable"}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}

            <label className="text-xs font-medium text-slate-700">
              Language
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as ManualLanguage)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              >
                {MANUAL_LANGUAGES.map((code) => (
                  <option key={code} value={code}>
                    {MANUAL_LANGUAGE_LABELS[code]}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-medium text-slate-700">
              Where
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as ManualStockChannel)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              >
                <option value="both">Online & in-store</option>
                <option value="instore">In-store only</option>
              </select>
            </label>

            <label className="text-xs font-medium text-slate-700">
              Quantity
              <input
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              />
            </label>

            <label className="text-xs font-medium text-slate-700">
              Price each
              <input
                type="number"
                min={0}
                step="0.01"
                value={price}
                onChange={(e) => {
                  setPrice(e.target.value);
                  setPriceNote("Edited by hand");
                }}
                placeholder={pricing ? "Looking up…" : "0.00"}
                disabled={pricing}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm disabled:bg-slate-50"
              />
              {priceNote ? (
                <span className="mt-0.5 block text-[11px] font-normal text-slate-500">{priceNote}</span>
              ) : (
                <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                  Filled from our market price (same shelf rules as import).
                </span>
              )}
            </label>

            <label className="text-xs font-medium text-slate-700">
              Cost each
              <input
                type="number"
                min={0}
                step="0.01"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                placeholder="optional"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              />
            </label>
          </div>

          <div className="mt-3">
            <Button onClick={stageCurrent} disabled={pricing || !price.trim()}>
              {pricing ? "Pricing…" : "Add to the list"}
            </Button>
            <p className="mt-1 text-[11px] text-slate-500">
              It stays on the list until you add the batch to the inventory sheet.
            </p>
          </div>
        </div>
      ) : null}

      {staged.length ? (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-[#14110e]">
                Ready to add ({staged.length})
              </h4>
              <StagedOfferTotals rows={staged} rates={buyRates} />
            </div>
            <Button onClick={() => void commitStaged()} disabled={committing}>
              {committing
                ? "Adding…"
                : `Add ${staged.length} ${staged.length === 1 ? "card" : "cards"} to inventory`}
            </Button>
          </div>
          <p className="mt-1 text-xs text-[#3f3428]">
            Nothing here is on the inventory sheet yet. Change a line, or take it off, then add the batch.
          </p>
          <ul
            ref={stageListRef}
            className="mt-2 space-y-2"
            onMouseLeave={() => setStageHover(null)}
          >
            {staged.map((row) => (
              <li
                key={row.key}
                className="rounded-lg border border-amber-200 bg-white p-2"
                onMouseEnter={(event) => {
                  const list = stageListRef.current?.getBoundingClientRect();
                  if (!list) return;
                  const left = list.left - STAGE_PREVIEW_WIDTH - 16;
                  if (left < 8) {
                    setStageHover(null);
                    return;
                  }
                  const rowRect = event.currentTarget.getBoundingClientRect();
                  const top = Math.min(
                    Math.max(8, rowRect.top + rowRect.height / 2 - STAGE_PREVIEW_HEIGHT / 2),
                    window.innerHeight - STAGE_PREVIEW_HEIGHT - 48,
                  );
                  setStageHover({
                    key: row.key,
                    name: row.printing.name,
                    detail: `${row.printing.setName ?? row.printing.setCode.toUpperCase()} #${row.printing.collectorNumber}`,
                    src: row.printing.imageNormal,
                    left,
                    top,
                  });
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  {row.printing.imageNormal ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={row.printing.imageNormal}
                      alt=""
                      className="h-12 w-9 shrink-0 rounded object-cover ring-1 ring-slate-200"
                    />
                  ) : (
                    <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded bg-slate-100 text-[9px] text-slate-400">
                      No img
                    </div>
                  )}
                  <p className="min-w-0 flex-1 text-sm font-medium text-slate-900">
                    {printingLabel(row.printing)}
                    {row.finish === "nonfoil" ? "" : ` (${manualListingLabel(row.printing, row.finish)})`}
                    {row.language && row.language !== "en" ? ` · ${MANUAL_LANGUAGE_LABELS[row.language]}` : ""}
                  </p>
                  <button
                    type="button"
                    disabled={committing}
                    className="shrink-0 text-xs font-semibold text-red-700 underline disabled:opacity-40"
                    onClick={() => setStaged((prev) => prev.filter((item) => item.key !== row.key))}
                  >
                    Remove
                  </button>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  <label className="text-[11px] font-medium text-slate-600">
                    Qty
                    <input
                      type="number"
                      min={1}
                      value={row.quantity}
                      onChange={(event) => {
                        const qty = Math.floor(Number(event.target.value));
                        setStaged((prev) =>
                          prev.map((item) =>
                            item.key === row.key
                              ? { ...item, quantity: Number.isFinite(qty) && qty > 0 ? qty : item.quantity, error: undefined }
                              : item,
                          ),
                        );
                      }}
                      disabled={committing}
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-sm disabled:opacity-60"
                    />
                  </label>
                  <label className="text-[11px] font-medium text-slate-600">
                    Price
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={row.price}
                      onChange={(event) =>
                        setStaged((prev) =>
                          prev.map((item) =>
                            item.key === row.key ? { ...item, price: event.target.value, error: undefined } : item,
                          ),
                        )
                      }
                      disabled={committing}
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-sm disabled:opacity-60"
                    />
                  </label>
                  <label className="text-[11px] font-medium text-slate-600">
                    Condition
                    <select
                      value={row.condition}
                      onChange={(event) =>
                        setStaged((prev) =>
                          prev.map((item) =>
                            item.key === row.key
                              ? { ...item, condition: event.target.value as ConditionEstimate, error: undefined }
                              : item,
                          ),
                        )
                      }
                      disabled={committing}
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-sm disabled:opacity-60"
                    >
                      {CONDITIONS.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] font-medium text-slate-600">
                    Finish
                    <select
                      value={row.finish}
                      onChange={(event) =>
                        setStaged((prev) =>
                          prev.map((item) =>
                            item.key === row.key
                              ? { ...item, finish: event.target.value as ManualFinish, error: undefined }
                              : item,
                          ),
                        )
                      }
                      disabled={committing || !!row.printing.tcgplayerRainbowId}
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-sm disabled:opacity-60"
                    >
                      {finishChoices(row.printing).map((f) => (
                        <option key={f} value={f}>
                          {manualListingLabel(row.printing, f)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] font-medium text-slate-600">
                    Language
                    <select
                      value={row.language ?? "en"}
                      onChange={(event) =>
                        setStaged((prev) =>
                          prev.map((item) =>
                            item.key === row.key
                              ? { ...item, language: event.target.value as ManualLanguage, error: undefined }
                              : item,
                          ),
                        )
                      }
                      disabled={committing}
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-sm disabled:opacity-60"
                    >
                      {MANUAL_LANGUAGES.map((code) => (
                        <option key={code} value={code}>
                          {MANUAL_LANGUAGE_LABELS[code]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] font-medium text-slate-600">
                    Where
                    <select
                      value={row.channel}
                      onChange={(event) =>
                        setStaged((prev) =>
                          prev.map((item) =>
                            item.key === row.key
                              ? { ...item, channel: event.target.value as ManualStockChannel, error: undefined }
                              : item,
                          ),
                        )
                      }
                      disabled={committing}
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-sm disabled:opacity-60"
                    >
                      <option value="both">Online & in-store</option>
                      <option value="instore">In-store only</option>
                    </select>
                  </label>
                </div>
                {row.error ? <p className="mt-1 text-xs text-red-700">{row.error}</p> : null}
              </li>
            ))}
          </ul>
          {stageHover ? (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed z-40 rounded-xl bg-white p-2 shadow-lg ring-1 ring-slate-200"
              style={{ left: stageHover.left, top: stageHover.top, width: STAGE_PREVIEW_WIDTH }}
            >
              {stageHover.src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={stageHover.src}
                  alt=""
                  className="w-full max-w-none rounded-lg object-cover"
                  style={{ height: STAGE_PREVIEW_HEIGHT - 64 }}
                />
              ) : (
                <div
                  className="flex w-full items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-500"
                  style={{ height: STAGE_PREVIEW_HEIGHT - 64 }}
                >
                  No picture
                </div>
              )}
              <p className="mt-1.5 truncate text-xs font-medium text-slate-800">{stageHover.name}</p>
              <p className="truncate text-[11px] text-slate-500">{stageHover.detail}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}

      {added.length ? (
        <div className="mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-700">
              Added this session ({added.length})
            </h4>
            {added.length > 1 ? (
              <Button
                variant="secondary"
                disabled={printing !== null}
                onClick={() => void printLabels(added, "all")}
              >
                {printing === "all" ? "Making…" : "Print all QR"}
              </Button>
            ) : null}
          </div>
          <ul className="mt-1 max-h-80 space-y-1 overflow-y-auto">
            {added.map((row) => (
              <li key={row.key} className="flex items-center justify-between gap-2 text-xs text-slate-700">
                <span className="min-w-0 flex-1">
                  {row.quantity}× {row.label}
                  {row.notice ? (
                    <span className="block text-slate-600">{row.notice}</span>
                  ) : null}
                  {row.warning ? (
                    <span className="text-amber-700"> — {row.warning}</span>
                  ) : null}
                </span>
                <Button
                  variant="secondary"
                  disabled={printing !== null}
                  onClick={() => void printLabels([row], row.key)}
                  aria-label={`Print QR for ${row.label}`}
                >
                  {printing === row.key ? "Making…" : "Print QR"}
                </Button>
              </li>
            ))}
          </ul>
          {printNote ? (
            <p className="mt-2 text-xs text-slate-600" role="status">
              {printNote}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
