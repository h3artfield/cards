import { sanitizeCustomer } from "@/lib/auth/sanitize-customer";
import { getConfiguredAppUrl } from "@/lib/app-url";
import { after, NextRequest } from "next/server";
import { dataStore } from "@/lib/storage/data-store";
import { countOrderCardsProcessed } from "@/lib/order-processing-progress";
import { describeOrderPipeline } from "@/lib/processing/order-pipeline-status";
import {
  dispatchOrderProcessing,
  newProcessingAttemptId,
  newProcessingJobId,
} from "@/lib/processing/invoke-order-processing-job";
import { processOrderSubmission } from "@/lib/processing/process-order-submission";
import {
  processOrderCards,
  resolveOrderStatus,
} from "@/lib/processing/process-order";
import {
  requireAdminSession,
  requireStoreScope,
} from "@/lib/admin-auth";
import { jsonOk, jsonError } from "@/lib/api-utils";
import { DEFAULT_STORE_ID } from "@/lib/firebase/collections";
import { notifyOfferReady } from "@/lib/processing/notifications";
import { sendBuybackCompletionReceipt } from "@/lib/receipts/send-receipts";
import { analyzeCardResale } from "@/lib/processing/resale-analysis";
import { runFullCardAnalysis } from "@/lib/processing/full-analysis";
import { isCardIncludedInClerkOffer } from "@/lib/processing/card-buy-decision";
import { refreshCardMarketData } from "@/lib/processing/refresh-pricing";
import { applyStaffOfferEditToCard } from "@/lib/card-flow-v2/apply-staff-offer-edit";
import { manualOfferFields, offerRatesFromSettings, offerStandingForOrder, planOfferAfterVariantChange, staleOfferCardPatch } from "@/lib/collectible-variant/offer-correction";

function treatmentId(label: string | undefined): string | undefined {
  const text = (label ?? "").trim().toLowerCase();
  if (!text || text === "none") return undefined;
  return ["surge", "etched", "galaxy", "textured", "confetti", "ripple", "raised", "halo", "step", "rainbow"].find((name) => text.includes(name));
}
import { resolveMagicPrinting } from "@/lib/collectible-variant/resolve";
import { lookupScryfallPrintingById } from "@/lib/deck-builder/scryfall-printing-search";
import {
  cancelBuybackSale,
  completeBuybackPurchase,
  reopenBuybackOrder,
  type CompleteBuybackResult,
} from "@/lib/processing/complete-buyback";
import { cardDisplayName } from "@/lib/processing/card-display-name";
import { buildOfferPriceNote, cardPriceChanged } from "@/lib/orders/offer-price-note";
import { getStaffContext } from "@/lib/staff/owner-access";
import { shelveBuybackOrder } from "@/lib/inventory/buyback-to-shelf";
import { buybackChannelMap } from "@/lib/inventory/commander-staples";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireAdminSession(req);
  if (auth instanceof Response) return auth;
  const scope = requireStoreScope(auth, req);
  if (scope instanceof Response) return scope;

  const { id } = await params;
  const order = await dataStore.getOrder(id);
  if (!order) return jsonError("Order not found", 404);
  if ((order.storeId?.trim() || DEFAULT_STORE_ID) !== scope.storeId) {
    return jsonError("Forbidden", 403);
  }

  const body = await req.json();
  const { action, cardUpdates, cardDeleteIds, adminNotes, sendNotification, priceNote } = body;
  const writtenNote = typeof priceNote === "string" ? priceNote.trim() : "";
  /** Store credit that could not be written to Shopify; staff must fix it there. */
  const creditWarnings: string[] = [];
  /** Cards that were saved but not sent to the register, or that could not be shelved. */
  const shelveWarnings: string[] = [];
  let shelveLines: Array<{
    cardId: string;
    name: string;
    setName?: string;
    cardNumber?: string;
    channel: "both" | "instore";
    shelfLocation?: string;
    inventoryItemId?: string;
    ok: boolean;
    warning?: string;
  }> | undefined;

  if (cardDeleteIds?.length) {
    for (const cardId of cardDeleteIds as string[]) {
      const card = await dataStore.getCard(cardId);
      if (!card || card.orderId !== id) continue;
      await dataStore.deleteCard(cardId);
      await dataStore.logAdminAction({
        action: "delete_card",
        orderId: id,
        cardId,
      });
    }
  }

  if (cardUpdates?.length) {
    const priced = [];
    for (const update of cardUpdates) {
      const card = await dataStore.getCard(update.id);
      if (!card || card.orderId !== id) return jsonError("Card is not on this order.", 400);
      if (cardPriceChanged(card, update)) priced.push(card);
    }
    let author: { name: string; staffId?: string } | null = null;
    if (priced.length) {
      if (!writtenNote) {
        return jsonError("Write a note for this price change. It stays on the order.", 400);
      }
      const staff = await getStaffContext(req, scope.storeId);
      if (staff.staff?.name.trim()) {
        author = { name: staff.staff.name.trim(), staffId: staff.staff.staffId };
      } else if (staff.setupNeeded) {
        author = { name: "Store owner" };
      } else {
        return jsonError("Sign in with your PIN before changing a price.", 400);
      }
    }

    const [rules, settings] = await Promise.all([
      dataStore.getActiveRules(scope.storeId),
      dataStore.getSettings(scope.storeId),
    ]);

    for (const update of cardUpdates) {
      const card = await dataStore.getCard(update.id);
      if (!card || card.orderId!==id) continue;

      let merged = { ...card, ...update, id: card.id };
      merged = await applyStaffOfferEditToCard({
        card,
        update,
        settings,
        rules,
      });

      const manualAmount = typeof update.marketPrice === "number" ? update.marketPrice : undefined;
      const rates = offerRatesFromSettings(settings);
      const operator = author?.name ?? auth.email ?? "staff";
      if (update.finish && update.finish !== card.finish) {
        const standing = offerStandingForOrder(order.status);
        let resolution = resolveMagicPrinting({
          name: cardDisplayName(card),
          setCode: card.setName ?? "",
          collectorNumber: card.cardNumber ?? "",
          scryfallId: "",
          finishes: [],
        });
        if (standing === "proposed" && card.catalogId) {
          const printing = await lookupScryfallPrintingById(card.catalogId).catch(() => null);
          if (printing) {
            resolution = resolveMagicPrinting(
              {
                name: printing.name,
                setCode: printing.setCode,
                collectorNumber: printing.collectorNumber,
                scryfallId: printing.scryfallId,
                finishes: printing.finishes ?? [],
                promoTypes: printing.promoTypes,
                frameEffects: printing.frameEffects,
                tcgplayerId: printing.tcgplayerId,
                tcgplayerEtchedId: printing.tcgplayerEtchedId,
                prices: printing.prices,
              },
              {
                finish: update.finish === "etched" ? "foil" : update.finish,
                treatment: update.finish === "etched" ? "etched" : treatmentId(card.variantTreatment),
                staffConfirmed: true,
              },
            );
          }
        }
        const plan = planOfferAfterVariantChange({
          previousFingerprint: card.variantFingerprint ?? `finish:${card.finish ?? "unknown"}`,
          nextFingerprint: `finish:${update.finish}`,
          resolution,
          standing,
          ...rates,
        });
        const patch = staleOfferCardPatch({
          plan,
          marketAmount: resolution.selected?.market.amount,
          manualMarket: manualAmount,
        });
        if (patch) merged = { ...merged, ...patch, variantManualMarket: false, conditionLadder: undefined };
        else if (manualAmount != null && manualAmount >= 0) {
          merged = {
            ...merged,
            ...manualOfferFields({
              amount: manualAmount,
              ...rates,
              operator,
              reason: "Staff entered a value for this finish on this card.",
              fingerprint: card.variantFingerprint ?? `finish:${update.finish}`,
              accept: update.staffDecision === "yes",
            }),
          };
        }
      } else if (manualAmount != null && manualAmount >= 0 && (update.recordManualValue === true || card.offerValuation === "unavailable" || card.offerHold === "manual_price")) {
        merged = {
          ...merged,
          ...manualOfferFields({
            amount: manualAmount,
            ...rates,
            operator,
            reason: "Staff entered a value for this card.",
            fingerprint: card.variantFingerprint,
            accept: update.staffDecision === "yes",
          }),
        };
      }
      if (merged.offerHold === "confirm_price" && merged.offerValuation === "exact" && update.staffDecision === "yes") {
        merged = { ...merged, staffDecision: "yes", status: "approved", offerHold: undefined };
      }
      if ((merged.offerValuation === "unavailable" || merged.offerHold === "manual_price") && merged.staffDecision === "yes") {
        return jsonError("A card has no exact price. Enter a manual value before accepting it. A blank offer is not a free card.", 400);
      }

      const priceChanged = author != null && cardPriceChanged(card, update);
      if (priceChanged && author) {
        const at = new Date().toISOString();
        merged.lastStaffEdit = { changedByName: author.name, changedAt: at };
        await dataStore.appendOfferPriceNote(
          buildOfferPriceNote({
            storeId: scope.storeId,
            orderId: id,
            orderNumber: order.orderNumber,
            card: {
              id: card.id,
              cashOffer: card.cashOffer,
              tradeOffer: card.tradeOffer,
              name: cardDisplayName(card),
            },
            authorName: author.name,
            authorStaffId: author.staffId,
            note: writtenNote,
            cash: typeof update.cashOffer === "number" ? update.cashOffer : (card.cashOffer ?? null),
            credit: typeof update.tradeOffer === "number" ? update.tradeOffer : (card.tradeOffer ?? null),
            now: at,
          }),
        );
      }

      await dataStore.saveCard({...merged,id:card.id,orderId:id});
      await dataStore.logAdminAction({
        action: "edit_card",
        orderId: id,
        cardId: card.id,
        changes: update,
      });
    }
  }

  if (cardDeleteIds?.length || cardUpdates?.length) {
    const cards = await dataStore.getCardsByOrder(id);
    const rules = await dataStore.getActiveRules(scope.storeId);
    const eligible = cards.filter((c) =>
      isCardIncludedInClerkOffer(c, rules),
    );
    order.totalMarketEstimate = eligible.reduce(
      (s, c) => s + (c.marketPrice ?? 0),
      0,
    );
    order.totalCashOffer = eligible.reduce((s, c) => s + (c.cashOffer ?? 0), 0);
    order.totalTradeOffer = eligible.reduce(
      (s, c) => s + (c.tradeOffer ?? 0),
      0,
    );
    order.manualReviewCount = cards.filter(
      (c) => c.status === "manual_review" || c.status === "do_not_buy",
    ).length;
  }

  if (action === "reprocess") {
    const cards = (await dataStore.getCardsByOrder(id)).map((c) => ({
      ...c,
      staffDecision: undefined,
      status: "processing" as const,
    }));
    const settings = await dataStore.getSettings(scope.storeId);
    const rules = await dataStore.getActiveRules(scope.storeId);
    const { cards: processed, orderTotals } = await processOrderCards(
      cards,
      settings,
      rules,
    );
    for (const card of processed) {
      await dataStore.saveCard(card);
    }
    Object.assign(order, orderTotals);
    order.status = resolveOrderStatus(
      orderTotals.manualReviewCount ?? 0,
      processed.length,
    );
    order.reviewedAt = new Date().toISOString();
  } else if (action === "analyze_resale") {
    const cards = await dataStore.getCardsByOrder(id);
    const cardIds: string[] = body.cardIds ?? cards.map((c) => c.id);
    const [rules, settings] = await Promise.all([
      dataStore.getActiveRules(scope.storeId),
      dataStore.getSettings(scope.storeId),
    ]);
    for (const cardId of cardIds) {
      const card = cards.find((c) => c.id === cardId);
      if (!card) continue;
      try {
        if (body.full === true) {
          const result = await runFullCardAnalysis(card, {
            rules,
            settings,
          });
          await dataStore.saveCard(result.card);
        } else {
          const refreshed = await refreshCardMarketData(card, { rules, settings });
          const analysis = await analyzeCardResale(refreshed);
          await dataStore.saveCard({ ...refreshed, resaleAnalysis: analysis });
        }
      } catch (err) {
        console.error(`[analyze_resale] card ${cardId}:`, err);
      }
    }
  } else if (action === "complete_purchase") {
    if (body.offerType !== "cash" && body.offerType !== "trade") {
      return jsonError("offerType must be cash or trade");
    }
    const cards = await dataStore.getCardsByOrder(id);
    let completed: CompleteBuybackResult;
    try {
      completed = await completeBuybackPurchase(
        order,
        cards,
        body.offerType,
        scope.storeId,
      );
      Object.assign(order, completed.order);
      if (completed.tradeCreditWarning) creditWarnings.push(completed.tradeCreditWarning);
      await dataStore.logAdminAction({
        action: "complete_purchase",
        orderId: id,
        offerType: body.offerType,
        amount: completed.transaction.amount,
        cardCount: completed.transaction.cardCount,
      });
    } catch (err) {
      return jsonError(
        err instanceof Error ? err.message : "Could not complete purchase",
        400,
      );
    }

    // The payout already happened; a receipt problem must not report failure.
    const settings = await dataStore.getSettings(scope.storeId);
    await sendBuybackCompletionReceipt({
      storeId: scope.storeId,
      storeName: settings.storeName,
      customerId: order.customerId,
      orderId: id,
      orderNumber: order.orderNumber,
      offerType: body.offerType,
      amount: completed.transaction.amount,
      cardCount: completed.transaction.cardCount,
    });
  } else if (action === "add_to_inventory") {
    if (order.status !== "paid") {
      return jsonError("Accept the order before adding it to inventory.", 400);
    }
    const cards = await dataStore.getCardsByOrder(id);
    try {
      const result = await shelveBuybackOrder({
        storeId: scope.storeId,
        order,
        cards,
        channels: buybackChannelMap(body.channels),
        exportedBy: auth.email ?? "",
      });
      shelveWarnings.push(...result.warnings);
      shelveLines = result.lines;
      await dataStore.logAdminAction({
        action: "add_to_inventory",
        orderId: id,
        shelved: result.shelved,
        warnings: result.warnings,
      });
    } catch (err) {
      return jsonError(err instanceof Error ? err.message : "Could not add these cards to inventory", 400);
    }
  } else if (action === "cancel_sale") {
    try {
      const result = await cancelBuybackSale(order, scope.storeId);
      Object.assign(order, result.order);
      await dataStore.logAdminAction({ action: "cancel_sale", orderId: id });
    } catch (err) {
      return jsonError(
        err instanceof Error ? err.message : "Could not cancel sale",
        400,
      );
    }
  } else if (action === "reopen_order") {
    const employeeName =
      typeof body.employeeName === "string" ? body.employeeName.trim() : "";
    if (!employeeName) {
      return jsonError("Employee name is required to reopen an order", 400);
    }
    const cards = await dataStore.getCardsByOrder(id);
    try {
      const reopened = await reopenBuybackOrder(
        order,
        cards,
        employeeName,
        scope.storeId,
      );
      Object.assign(order, reopened.order);
      creditWarnings.push(...reopened.creditWarnings);
    } catch (err) {
      return jsonError(
        err instanceof Error ? err.message : "Could not reopen order",
        400,
      );
    }
  } else if (action === "retry_processing") {
    const cards = await dataStore.getCardsByOrder(id);
    const pipeline = describeOrderPipeline({
      order,
      cardCount: cards.length,
      cardsProcessedCount: countOrderCardsProcessed(cards),
    });
    // Only an order that stopped: retrying a running one would start a second worker on the same cards.
    if (!cards.length) {
      return jsonError("This order has no cards, so there's nothing to process. Cancel it instead.", 409);
    }
    if (!pipeline.canRetry) {
      return jsonError("This order isn't stuck, so there's nothing to retry.", 409);
    }
    const attemptId = newProcessingAttemptId();
    const restarted = await dataStore.saveOrder({
      ...order,
      status: "processing",
      processingJobId: newProcessingJobId(order),
      processingAttemptId: attemptId,
      processingHeartbeatAt: new Date().toISOString(),
      lastCompletedStep: "staff_retry",
    });
    // Two Retries at once: whichever saved last owns the order; the other starts nothing.
    // If both get past this, the older worker sees the newer attempt id and stops.
    if ((await dataStore.getOrder(id))?.processingAttemptId !== attemptId) {
      return jsonError("Someone else just restarted this order.", 409);
    }
    const worker = await dispatchOrderProcessing(id, attemptId);
    if (worker === "after") {
      after(async () => {
        try {
          await processOrderSubmission(id, { attemptId, workerMode: "after" });
        } catch (err) {
          console.error(`[retry_processing] order ${id}:`, err);
        }
      });
    }
    await dataStore.logAdminAction({ action: "retry_processing", orderId: id, worker });
    // The worker now owns the order; saving the copy held here would undo what it writes.
    const customer = await dataStore.getCustomer(order.customerId);
    return jsonOk({ order: restarted, cards, customer: customer && (!customer.storeId || customer.storeId===scope.storeId) ? sanitizeCustomer(customer) : null });
  } else if (action === "offer_ready") {
    order.status = "offer_ready";
    order.reviewedAt = new Date().toISOString();
    if (body.offerType === "cash" || body.offerType === "trade") {
      order.offerType = body.offerType;
    }
  } else if (action === "approve") {
    order.status = "offer_ready";
    order.reviewedAt = new Date().toISOString();
  } else if (body.status) {
    order.status = body.status;
  }

  if (adminNotes != null) order.adminNotes = adminNotes;

  await dataStore.saveOrder(order);
  await dataStore.logAdminAction({ action: action ?? "update_order", orderId: id, body });

  if (sendNotification || action === "offer_ready" || action === "approve") {
    const customer = await dataStore.getCustomer(order.customerId);
    const settings = await dataStore.getSettings(scope.storeId);
    if (customer && (!customer.storeId || customer.storeId===scope.storeId) && settings.emailNotificationsEnabled) {
      const appUrl = getConfiguredAppUrl();
      await notifyOfferReady(customer, order, settings.storeName, appUrl);
    }
  }

  const cards = await dataStore.getCardsByOrder(id);
  const customer = await dataStore.getCustomer(order.customerId);
  return jsonOk({
    order,
    cards,
    customer: customer && (!customer.storeId || customer.storeId===scope.storeId) ? sanitizeCustomer(customer) : null,
    ...(creditWarnings.length ? { creditWarnings } : {}),
    ...(shelveWarnings.length ? { shelveWarnings } : {}),
    ...(shelveLines ? { shelveLines } : {}),
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireAdminSession(req);
  if (auth instanceof Response) return auth;
  const scope = requireStoreScope(auth, req);
  if (scope instanceof Response) return scope;

  const { id } = await params;
  const order = await dataStore.getOrder(id);
  if (order && (order.storeId?.trim() || DEFAULT_STORE_ID) !== scope.storeId) {
    return jsonError("Forbidden", 403);
  }

  const body = await req.json();

  if (body.seedDemo) {
    return jsonOk({ message: "Use customer flow to create orders" });
  }

  return jsonError("Unknown action");
}
