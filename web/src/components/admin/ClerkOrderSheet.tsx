"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { VariantChoices, type VariantChoice } from "@/components/admin/VariantChoices";
import { adminFetch } from "@/lib/api-client";
import { CardFeedbackForm } from "@/components/CardFeedbackForm";
import { CardFlowV2SuspectPicker } from "@/components/CardFlowV2SuspectPicker";
import { CardImageEnlargeLightbox } from "@/components/CardPhotoLightbox";
import { CatalogLookupPanel } from "@/components/CatalogLookupPanel";
import { staffEditOffersForCondition } from "@/lib/card-flow-v2/staff-edit-condition-ladder";
import { resolveClerkRunningOfferAmounts } from "@/lib/card-flow-v2/clerk-card-insights";
import { resolveClerkScanIdentityDisplay } from "@/lib/card-flow-v2/clerk-scan-identity-display";
import { getStaffSelectedSuspect } from "@/lib/card-flow-v2/staff-suspect-selection";
import { suspectBlocksTcgplayerPricing } from "@/lib/card-flow-v2/pokemon-japanese-fallback";
import { offersFromLadder } from "@/lib/processing/condition-ladder";
import { resolveCardClerkReviewContext } from "@/lib/processing/card-buy-decision";
import { isStaffPrintingConfirmationSettled } from "@/lib/processing/clerk-visual-review-state";
import { cardDisplayName } from "@/lib/processing/card-display-name";
import {
  COLLECTION_FINISH_LABELS,
  type CollectionFinish,
} from "@/lib/collection/collection-finish";
import { defaultBuybackStockChannel } from "@/lib/inventory/commander-staples";
import type { ManualStockChannel } from "@/lib/inventory/manual-add";
import type { RuleEngineResult } from "@/lib/processing/rules-engine";
import type {
  ConditionEstimate,
  ScannedCard,
  StaffEditRecord,
  StoreRule,
} from "@/lib/types";
import { RULE_TYPE_LABELS } from "@/lib/types";

const FINISHES: { value: CollectionFinish; label: string }[] = [
  { value: "nonfoil", label: COLLECTION_FINISH_LABELS.nonfoil },
  { value: "foil", label: COLLECTION_FINISH_LABELS.foil },
  { value: "etched", label: COLLECTION_FINISH_LABELS.etched },
];

const GRADES: { value: ConditionEstimate; label: string }[] = [
  { value: "NM", label: "Near Mint" },
  { value: "LP", label: "Lightly Played" },
  { value: "MP", label: "Moderately Played" },
  { value: "HP", label: "Heavily Played" },
  { value: "DMG", label: "Damaged" },
];

function money(n?: number): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `$${n.toFixed(2)}`;
}

function ruleLines(block: RuleEngineResult, rules: StoreRule[]): string[] {
  return block.matchedRules.map((title) => {
    const rule = rules.find((item) => item.title === title);
    const text = rule?.ruleText?.trim();
    return text ? `${title}: ${text}` : title;
  });
}

function findDuplicateCardIds(cards: ScannedCard[]): Set<string> {
  const seen = new Map<string, string>();
  const dupes = new Set<string>();
  for (const card of cards) {
    if (!card.detectedName?.trim()) continue;
    const key = [
      card.detectedName.trim().toLowerCase(),
      card.setName?.trim().toLowerCase() ?? "",
      card.cardNumber?.trim().toLowerCase() ?? "",
    ].join("|");
    const prior = seen.get(key);
    if (prior) {
      dupes.add(prior);
      dupes.add(card.id);
    } else {
      seen.set(key, card.id);
    }
  }
  return dupes;
}

/**
 * Clerk review of a buyback: the store rules, then one row per card.
 * A row can change the grade, the card, or the printing before the offer is paid.
 */
export function ClerkOrderSheet({
  cards,
  storeRules,
  saving,
  authorName,
  showStockChannel,
  onUpdate,
  onRemove,
  onPatched,
  onReload,
}: {
  cards: ScannedCard[];
  storeRules: StoreRule[];
  saving: boolean;
  authorName: string;
  /** Paid orders can choose where each copy sells before it is shelved. */
  showStockChannel?: boolean;
  onUpdate: (cardId: string, updates: Partial<ScannedCard>, note?: string) => Promise<boolean>;
  onRemove: (cardId: string) => void;
  onPatched: (cardId: string, patch: Partial<ScannedCard>) => void;
  onReload: () => void;
}) {
  const rules = [...storeRules]
    .filter((rule) => rule.active)
    .sort((a, b) => a.priority - b.priority || a.title.localeCompare(b.title));
  const duplicates = findDuplicateCardIds(cards);
  const [variantChoices, setVariantChoices] = useState<Record<string, { options: VariantChoice[]; savedFingerprint?: string }>>({});
  const choiceKey = cards
    .filter((card) => card.catalogSource === "scryfall" && card.catalogId)
    .map((card) => `${card.id}:${card.catalogId}`)
    .join("|");
  useEffect(() => {
    const targets = cards.filter((card) => card.catalogSource === "scryfall" && card.catalogId);
    if (!targets.length) return;
    let cancelled = false;
    void adminFetch("/api/admin/variants", {
      method: "POST",
      body: JSON.stringify({
        action: "candidates",
        cards: targets.map((card) => ({ cardId: card.id, scryfallId: card.catalogId })),
      }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || cancelled) return;
        const next: Record<string, { options: VariantChoice[]; savedFingerprint?: string }> = {};
        for (const row of data.results ?? []) {
          if (!row?.needsStaff || !row.cardId) continue;
          next[row.cardId] = {
            options: row.options ?? [],
            savedFingerprint: row.assignment?.fingerprint,
          };
        }
        setVariantChoices(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [choiceKey]);

  return (
    <div className="mt-6 space-y-4 pb-36">
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900">Store rules</h3>
        <p className="mt-1 text-sm leading-snug text-slate-600">
          These are the rules turned on for this store. They still decide what can be bought.
        </p>
        {rules.length ? (
          <ul className="mt-3 space-y-3">
            {rules.map((rule) => (
              <li key={rule.id} className="text-sm leading-snug text-slate-800">
                <p className="font-semibold text-slate-900">
                  {rule.title}
                  <span className="ml-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                    {RULE_TYPE_LABELS[rule.ruleType]}
                  </span>
                </p>
                {rule.ruleText?.trim() ? (
                  <p className="mt-0.5 text-slate-700">{rule.ruleText.trim()}</p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-600">No store rules are turned on.</p>
        )}
      </section>

      {showStockChannel ? (
        <p className="text-sm text-slate-600">
          The 500 most-played commander cards start as in-store only. Every other card starts as online and in-store. Switch any card, then add the order to inventory.
        </p>
      ) : null}

      <ol className="space-y-3">
        {cards.map((card, index) => (
          <ClerkOrderRow
            key={card.id}
            index={index + 1}
            card={card}
            storeRules={storeRules}
            duplicate={duplicates.has(card.id)}
            saving={saving}
            authorName={authorName}
            showStockChannel={showStockChannel}
            variantOptions={variantChoices[card.id]?.options}
            savedVariantFingerprint={card.variantFingerprint ?? variantChoices[card.id]?.savedFingerprint}
            onUpdate={onUpdate}
            onRemove={onRemove}
            onPatched={onPatched}
            onReload={onReload}
          />
        ))}
      </ol>
    </div>
  );
}

function ClerkOrderRow({
  index,
  card,
  storeRules,
  duplicate,
  saving,
  authorName,
  showStockChannel,
  variantOptions,
  savedVariantFingerprint,
  onUpdate,
  onRemove,
  onPatched,
  onReload,
}: {
  index: number;
  card: ScannedCard;
  storeRules: StoreRule[];
  duplicate: boolean;
  saving: boolean;
  authorName: string;
  showStockChannel?: boolean;
  variantOptions?: VariantChoice[];
  savedVariantFingerprint?: string;
  onUpdate: (cardId: string, updates: Partial<ScannedCard>, note?: string) => Promise<boolean>;
  onRemove: (cardId: string) => void;
  onPatched: (cardId: string, patch: Partial<ScannedCard>) => void;
  onReload: () => void;
}) {
  const [fixing, setFixing] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const [photo, setPhoto] = useState<"front" | "back" | null>(null);
  const identity = resolveClerkScanIdentityDisplay(card);
  const amounts = resolveClerkRunningOfferAmounts(card);
  const review = resolveCardClerkReviewContext(card, storeRules);
  const printingOk = isStaffPrintingConfirmationSettled(card);
  const savedGrade = (card.conditionOverride?.condition ?? card.conditionEstimate ?? "LP") as ConditionEstimate;
  const [grade, setGrade] = useState<ConditionEstimate>(savedGrade);
  useEffect(() => {
    setGrade(savedGrade);
  }, [savedGrade]);
  const savedFinish: CollectionFinish =
    card.finish === "foil" || card.finish === "etched" || card.finish === "nonfoil" ? card.finish : "nonfoil";
  const channel: ManualStockChannel =
    card.stockChannel === "instore" || card.stockChannel === "both"
      ? card.stockChannel
      : defaultBuybackStockChannel(card);
  const front = card.frontImageUrl?.trim();
  const back = card.backImageUrl?.trim();
  const blocked = review.storeRuleBlock ? ruleLines(review.storeRuleBlock, storeRules) : [];
  const detail = [
    identity.setLabel,
    identity.collectorNumber ? `#${identity.collectorNumber}` : null,
    COLLECTION_FINISH_LABELS[savedFinish],
    identity.language,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" · ");

  async function changeGrade(next: ConditionEstimate) {
    if (next === savedGrade) return;
    setGrade(next);
    const staffSuspect = card.cardFlowV2Identity
      ? getStaffSelectedSuspect(card.cardFlowV2Identity)
      : undefined;
    const blocksTcg = suspectBlocksTcgplayerPricing(staffSuspect);
    const offers =
      staffEditOffersForCondition(card, next) ??
      (!blocksTcg ? offersFromLadder(card.conditionLadder, next) : null);
    const at = new Date().toISOString();
    const updates: Partial<ScannedCard> = {
      conditionEstimate: next,
      conditionOverride: {
        condition: next,
        previousCondition: savedGrade,
        changedByName: authorName || "Store owner",
        changedAt: at,
      },
    };
    if (offers) {
      updates.marketPrice = offers.marketValue;
      updates.cashOffer = offers.cashOffer;
      updates.tradeOffer = offers.tradeOffer;
    }
    const ok = await onUpdate(card.id, updates, offers ? `Condition set to ${next}.` : "");
    if (!ok) setGrade(savedGrade);
  }

  async function changeFinish(next: CollectionFinish) {
    if (next === savedFinish && card.finish) return;
    onPatched(card.id, { finish: next });
    const ok = await onUpdate(card.id, { finish: next });
    if (!ok) onPatched(card.id, { finish: card.finish });
  }

  async function changeChannel(next: ManualStockChannel) {
    if (next === channel && card.stockChannel) return;
    onPatched(card.id, { stockChannel: next });
    const ok = await onUpdate(card.id, { stockChannel: next });
    if (!ok) onPatched(card.id, { stockChannel: card.stockChannel });
  }

  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex gap-3">
        <div className="shrink-0">
          <p className="mb-1 text-center text-[11px] font-semibold text-slate-500">{index}</p>
          {front ? (
            <button
              type="button"
              className="block overflow-hidden rounded-md border border-slate-200"
              onClick={() => setPhoto("front")}
              aria-label={`Enlarge photo of ${identity.primaryName}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={front} alt="" className="h-24 w-[4.25rem] object-cover" />
            </button>
          ) : (
            <div className="flex h-24 w-[4.25rem] items-center justify-center rounded-md border border-dashed border-slate-300 text-[11px] text-slate-500">
              No photo
            </div>
          )}
          {back ? (
            <button
              type="button"
              className="mt-1 text-[11px] font-semibold text-slate-600 underline"
              onClick={() => setPhoto("back")}
            >
              Back
            </button>
          ) : null}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <p className="text-base font-semibold leading-tight text-slate-900">{identity.primaryName}</p>
              {identity.secondaryName ? (
                <p className="text-sm text-slate-600">{identity.secondaryName}</p>
              ) : null}
              <p className="mt-0.5 text-sm text-slate-600">{detail || "Set and number not set"}</p>
            </div>
            <div className="text-sm leading-snug">
              <p className="font-semibold text-slate-900">Cash {money(amounts.cash)}</p>
              <p className="text-slate-600">Trade {money(amounts.trade)}</p>
            </div>
          </div>

          {duplicate ? (
            <p className="mt-2 text-sm font-medium text-amber-800">
              Same printing is listed more than once. Set the condition on each copy.
            </p>
          ) : null}
          {card.inventoryShelvedAt ? (
            <p className="mt-2 text-sm text-slate-600">In inventory.</p>
          ) : null}
          {!printingOk ? (
            <p className="mt-2 text-sm text-amber-200">
              Printing is not confirmed. Use Change card and pick the right printing.
            </p>
          ) : null}
          {blocked.map((line) => (
            <p key={line} className="mt-2 text-sm font-semibold text-red-300">
              {line}
            </p>
          ))}
          {card.warnings?.map((warning) => (
            <p key={warning} className="mt-1 text-sm text-red-300">
              {warning}
            </p>
          ))}

          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-xs font-semibold text-slate-500">
              Condition
              <select
                aria-label={`Condition for ${identity.primaryName}`}
                value={grade}
                disabled={saving}
                onChange={(event) => void changeGrade(event.target.value as ConditionEstimate)}
                className="mt-1 block rounded-lg border border-slate-300 px-2 py-2 text-sm font-medium text-slate-900"
              >
                {GRADES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.value} — {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-500">
              Finish
              <select
                aria-label={`Finish for ${identity.primaryName}`}
                value={savedFinish}
                disabled={saving}
                onChange={(event) => void changeFinish(event.target.value as CollectionFinish)}
                className="mt-1 block rounded-lg border border-slate-300 px-2 py-2 text-sm font-medium text-slate-900"
              >
                {FINISHES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            {showStockChannel ? (
              <label className="text-xs font-semibold text-slate-500">
                Where
                <select
                  aria-label={`Where ${identity.primaryName} can be bought`}
                  value={channel}
                  disabled={saving}
                  onChange={(event) => void changeChannel(event.target.value as ManualStockChannel)}
                  className="mt-1 block rounded-lg border border-slate-300 px-2 py-2 text-sm font-medium text-slate-900"
                >
                  <option value="both">Online & in-store</option>
                  <option value="instore">In-store only</option>
                </select>
              </label>
            ) : null}
            {variantOptions && variantOptions.length > 1 && card.catalogId ? (
              <div className="basis-full">
                <VariantChoices
                  cardId={card.id}
                  orderId={card.orderId}
                  scryfallId={card.catalogId}
                  options={variantOptions}
                  savedFingerprint={savedVariantFingerprint}
                  operator={authorName || "staff"}
                  onConfirmed={(patch) => onPatched(card.id, patch)}
                />
              </div>
            ) : null}
            <Button
              disabled={saving}
              variant={review.decision === "yes" ? "primary" : "secondary"}
              onClick={() => void onUpdate(card.id, { status: "approved", staffDecision: "yes" })}
            >
              Buy
            </Button>
            <Button
              disabled={saving}
              variant={review.decision === "no" ? "danger" : "secondary"}
              onClick={() => void onUpdate(card.id, { status: "do_not_buy", staffDecision: "no" })}
            >
              Pass
            </Button>
            <Button
              variant={fixing ? "primary" : "secondary"}
              onClick={() => {
                setFixing((open) => !open);
                setPricing(false);
                setFeedback(false);
              }}
            >
              {fixing ? "Close" : "Change card"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setPricing((open) => !open);
                setFixing(false);
                setFeedback(false);
              }}
            >
              Change price
            </Button>
            <button
              type="button"
              className="px-2 py-2 text-sm font-medium text-slate-500 underline"
              onClick={() => {
                setFeedback((open) => !open);
                setFixing(false);
                setPricing(false);
              }}
            >
              Feedback
            </button>
            <button
              type="button"
              disabled={saving}
              className="px-2 py-2 text-sm font-medium text-red-300 underline disabled:opacity-50"
              onClick={() => onRemove(card.id)}
            >
              Remove
            </button>
          </div>
        </div>
      </div>

      {fixing ? (
        <div className="mt-3 border-t border-slate-200 pt-3">
          <p className="mb-2 text-sm text-slate-600">
            Pick the card and the printing that matches the photo. The offer updates from the store rules.
          </p>
          {card.cardFlowV2Identity ? (
            <CardFlowV2SuspectPicker
              cardId={card.id}
              identity={card.cardFlowV2Identity}
              market={card.cardFlowV2Market}
              evidence={card.cardFlowV2Evidence}
              customerFrontImageUrl={card.frontImageUrl}
              customerBackImageUrl={card.backImageUrl}
              layout="mobile"
              suppressSectionTitle
              forceShowPicker
              onSaved={(payload) => {
                if (payload?.card || payload?.identity) {
                  onPatched(card.id, {
                    ...(payload.card ?? {}),
                    cardFlowV2Identity: payload.identity ?? payload.card?.cardFlowV2Identity,
                    cardFlowV2Market: payload.market ?? payload.card?.cardFlowV2Market,
                    cardFlowV2OfferPreview: payload.offerPreview ?? payload.card?.cardFlowV2OfferPreview,
                  });
                } else {
                  onReload();
                }
              }}
            />
          ) : (
            <p className="text-sm text-slate-600">The printing list is not ready yet. Reprocess the order, then try again.</p>
          )}
          {card.category === "sports" ||
          (card.visionJson as { category?: string } | undefined)?.category === "sports" ? (
            <div className="mt-3">
              <CatalogLookupPanel card={card} onApplied={onReload} />
            </div>
          ) : null}
        </div>
      ) : null}

      {pricing ? (
        <CardEditForm
          card={card}
          authorName={authorName}
          onSave={(updates, note) => {
            void onUpdate(card.id, updates, note).then((ok) => {
              if (ok) setPricing(false);
            });
          }}
          onCancel={() => setPricing(false)}
        />
      ) : null}

      {feedback ? <CardFeedbackForm card={card} onClose={() => setFeedback(false)} /> : null}

      {front && photo ? (
        <CardImageEnlargeLightbox
          open
          onClose={() => setPhoto(null)}
          frontImageUrl={front}
          backImageUrl={back}
          cardName={cardDisplayName(card)}
          initialSide={photo}
        />
      ) : null}
    </li>
  );
}

function CardEditForm({
  card,
  authorName,
  onSave,
  onCancel,
}: {
  card: ScannedCard;
  authorName: string;
  onSave: (updates: Partial<ScannedCard>, note: string) => void;
  onCancel: () => void;
}) {
  const activeCondition = (card.conditionOverride?.condition ?? card.conditionEstimate ?? "LP") as ConditionEstimate;
  const staffSuspect = card.cardFlowV2Identity ? getStaffSelectedSuspect(card.cardFlowV2Identity) : undefined;
  const blocksTcgPricing = suspectBlocksTcgplayerPricing(staffSuspect);
  const [condition, setCondition] = useState<ConditionEstimate>(activeCondition);
  const initialOffers =
    staffEditOffersForCondition(card, activeCondition) ??
    (!blocksTcgPricing ? offersFromLadder(card.conditionLadder, activeCondition) : null);
  const suggestedCash = card.resaleAnalysis?.suggestedCashOffer ?? card.resaleAnalysis?.maxBuyPrice;
  const initialMarket = initialOffers?.marketValue ?? (blocksTcgPricing ? 0 : card.marketPrice ?? 0);
  const initialCash = initialOffers?.cashOffer ?? (blocksTcgPricing ? 0 : card.cashOffer ?? suggestedCash ?? 0);
  const initialTrade = initialOffers?.tradeOffer ?? (blocksTcgPricing ? 0 : card.tradeOffer ?? 0);
  const [market, setMarket] = useState(String(initialMarket));
  const [cash, setCash] = useState(String(initialCash));
  const [trade, setTrade] = useState(String(initialTrade));
  const [priceNote, setPriceNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pricesAuto, setPricesAuto] = useState(true);

  function handleConditionChange(next: ConditionEstimate) {
    setCondition(next);
    const row =
      staffEditOffersForCondition(card, next) ??
      (!blocksTcgPricing ? offersFromLadder(card.conditionLadder, next) : null);
    if (row) {
      setMarket(row.marketValue.toFixed(2));
      setCash(row.cashOffer.toFixed(2));
      setTrade(row.tradeOffer.toFixed(2));
      setPricesAuto(true);
    }
  }

  const marketNum = parseFloat(market) || 0;
  const cashNum = parseFloat(cash) || 0;
  const tradeNum = parseFloat(trade) || 0;
  const hasChanges =
    condition !== activeCondition || marketNum !== initialMarket || cashNum !== initialCash || tradeNum !== initialTrade;

  function handleSave() {
    setError(null);
    const pricesChanged = marketNum !== initialMarket || cashNum !== initialCash || tradeNum !== initialTrade;
    if (pricesChanged) {
      if (!authorName) {
        setError("Sign in with your PIN before changing a price.");
        return;
      }
      if (!priceNote.trim()) {
        setError("Write a note. It stays with your name and cannot be erased.");
        return;
      }
    }

    const updates: Partial<ScannedCard> = {
      marketPrice: marketNum,
      cashOffer: cashNum,
      tradeOffer: tradeNum,
    };

    if (hasChanges) {
      const audit: StaffEditRecord = {
        changedByName: authorName || "Store owner",
        changedAt: new Date().toISOString(),
      };
      updates.lastStaffEdit = audit;
      updates.conditionEstimate = condition;
      if (condition !== activeCondition) {
        updates.conditionOverride = {
          condition,
          previousCondition: activeCondition,
          changedByName: audit.changedByName,
          changedAt: audit.changedAt,
        };
      }
    }

    onSave(updates, priceNote.trim());
  }

  return (
    <div className="mt-3 rounded-lg border border-slate-200 p-3">
      <p className="text-sm font-semibold text-slate-900">Change the offer</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-sm">
          <span className="text-xs font-medium text-slate-500">Condition</span>
          <select
            value={condition}
            onChange={(event) => handleConditionChange(event.target.value as ConditionEstimate)}
            className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
          >
            {GRADES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.value} — {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-xs font-medium text-slate-500">Market price</span>
          <input
            value={market}
            onChange={(event) => {
              setMarket(event.target.value);
              setPricesAuto(false);
            }}
            type="number"
            min={0}
            step="0.01"
            className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm">
          <span className="text-xs font-medium text-slate-500">Cash</span>
          <input
            value={cash}
            onChange={(event) => {
              setCash(event.target.value);
              setPricesAuto(false);
            }}
            type="number"
            min={0}
            step="0.01"
            className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm">
          <span className="text-xs font-medium text-slate-500">Trade</span>
          <input
            value={trade}
            onChange={(event) => {
              setTrade(event.target.value);
              setPricesAuto(false);
            }}
            type="number"
            min={0}
            step="0.01"
            className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
          />
        </label>
      </div>
      {pricesAuto && condition !== activeCondition ? (
        <p className="mt-2 text-xs text-slate-600">Cash and trade follow the {condition} price for this printing.</p>
      ) : null}
      <p className="mt-3 text-sm text-slate-600">
        {authorName
          ? `Saving as ${authorName}. A price you type keeps a note under that name, and the note cannot be erased.`
          : "Sign in with your PIN before changing a price."}
      </p>
      <label className="mt-3 block text-sm">
        <span className="text-xs font-medium text-slate-500">
          Note {hasChanges ? "(required when you type a price)" : ""}
        </span>
        <textarea
          value={priceNote}
          onChange={(event) => setPriceNote(event.target.value)}
          rows={2}
          className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
        />
      </label>
      {error ? <p className="mt-2 text-sm text-red-300">{error}</p> : null}
      <div className="mt-3 flex gap-2">
        <Button onClick={handleSave}>Save price</Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
