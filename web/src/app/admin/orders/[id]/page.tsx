"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AdminLayout } from "@/components/AdminLayout";
import { ClerkOrderSheet } from "@/components/admin/ClerkOrderSheet";
import { OrderStatusBadge } from "@/components/OrderStatusBadge";
import { OrderReadyEmailStatus } from "@/components/OrderReadyEmailStatus";
import { OrderProcessingStatus } from "@/components/OrderProcessingStatus";
import { Button } from "@/components/Button";
import { adminFetch } from "@/lib/api-client";
import { computeProductionOrderRunningTotals } from "@/lib/processing/card-buy-decision";
import { defaultBuybackStockChannel } from "@/lib/inventory/commander-staples";
import { useAdmin } from "@/context/AdminContext";
import { usePollingWhenVisible } from "@/hooks/use-polling";
import type { CardLabelV1 } from "@/lib/inventory/card-label";
import type { BuybackOrder, Customer, ScannedCard, OfferPriceNote, StoreRule } from "@/lib/types";

type ShelfLine = {
  cardId: string;
  name: string;
  setName?: string;
  cardNumber?: string;
  channel: "both" | "instore";
  shelfLocation?: string;
  inventoryItemId?: string;
  ok: boolean;
  warning?: string;
};

function purchasedCard(card: ScannedCard): boolean {
  if (card.buyDecision === "pass" || card.status === "do_not_buy") return false;
  return card.status === "approved" || card.buyDecision === "cash" || card.buyDecision === "trade";
}

export default function AdminOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { loading: authLoading, activeStore, staff, staffSetupNeeded } = useAdmin();
  const priceAuthor = staff?.name?.trim() || (staffSetupNeeded ? "Store owner" : "");
  const [order, setOrder] = useState<BuybackOrder | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [cards, setCards] = useState<ScannedCard[]>([]);
  const [priceNotes, setPriceNotes] = useState<OfferPriceNote[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [storeRules, setStoreRules] = useState<StoreRule[]>([]);
  const [saving, setSaving] = useState(false);
  const [analyzingCard, setAnalyzingCard] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [shelfLines, setShelfLines] = useState<ShelfLine[] | null>(null);
  const [printingQr, setPrintingQr] = useState(false);
  const [printNote, setPrintNote] = useState<string | null>(null);
  const pendingAnalysisRef = useRef(new Set<string>());

  const loadOrder = useCallback(async () => {
    const res = await fetch(`/api/orders/${id}`);
    const data = await res.json();
    setOrder(data.order);
    setCustomer(data.customer);
    setCards(data.cards ?? []);
    setPriceNotes(data.priceNotes ?? []);
  }, [id]);

  useEffect(() => {
    if (authLoading || !activeStore) return;
    void loadOrder();
  }, [authLoading, activeStore, loadOrder]);

  useEffect(() => {
    if (authLoading || !activeStore || !order?.storeId) return;
    void adminFetch(`/api/admin/rules?storeId=${encodeURIComponent(order.storeId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setStoreRules(data?.rules ?? []))
      .catch(() => setStoreRules([]));
  }, [authLoading, activeStore, order?.storeId]);

  const orderStillProcessing =
    order?.status === "processing" ||
    order?.status === "submitted" ||
    order?.status === "scanning";
  const cardsPendingAnalysis = cards.some(
    (c) => !c.resaleAnalysis || !c.identityVerification,
  );

  usePollingWhenVisible(
    loadOrder,
    orderStillProcessing ? 5_000 : 10_000,
    !authLoading &&
      !!activeStore &&
      !!order &&
      (orderStillProcessing || cardsPendingAnalysis),
  );

  useEffect(() => {
    const needsAnalysis = cards.filter(
      (c) =>
        (!c.resaleAnalysis || !c.identityVerification) &&
        !pendingAnalysisRef.current.has(c.id) &&
        analyzingCard !== c.id,
    );
    if (!needsAnalysis.length || analyzingCard) return;

    const next = needsAnalysis[0];
    pendingAnalysisRef.current.add(next.id);
    void runFullAnalysis(next.id);
  }, [cards, analyzingCard]);

  async function adminAction(
    body: Record<string, unknown>,
    options?: { redirectToOrders?: boolean },
  ): Promise<boolean> {
    setSaving(true);
    try {
      const res = await adminFetch(`/api/admin/orders/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const failed = (await res.json().catch(() => ({}))) as { error?: string };
        setSaveError(failed.error ?? "Could not save that change.");
        return false;
      }
      setSaveError(null);
      const data = (await res.json().catch(() => ({}))) as {
        creditWarnings?: string[];
        shelveWarnings?: string[];
        shelveLines?: ShelfLine[];
      };
      if (data.shelveLines?.length) setShelfLines(data.shelveLines);
      const notes = [...(data.creditWarnings ?? []), ...(data.shelveLines?.length ? [] : data.shelveWarnings ?? [])];
      if (notes.length) window.alert(notes.join("\n\n"));
      if (options?.redirectToOrders) {
        router.push("/admin");
        return true;
      }
      await loadOrder();
      return true;
    } finally {
      setSaving(false);
    }
  }

  async function updateCard(cardId: string, updates: Partial<ScannedCard>, note = "") {
    return adminAction({ cardUpdates: [{ id: cardId, ...updates }], priceNote: note });
  }

  function patchCard(cardId: string, patch: Partial<ScannedCard>) {
    setCards((prev) =>
      prev.map((card) =>
        card.id === cardId
          ? {
              ...card,
              ...patch,
              cardFlowV2Identity: patch.cardFlowV2Identity ?? card.cardFlowV2Identity,
              cardFlowV2Market: patch.cardFlowV2Market ?? card.cardFlowV2Market,
              cardFlowV2OfferPreview: patch.cardFlowV2OfferPreview ?? card.cardFlowV2OfferPreview,
            }
          : card,
      ),
    );
  }

  async function runFullAnalysis(cardId: string) {
    setAnalyzingCard(cardId);
    setAnalysisError(null);
    try {
      const res = await adminFetch(`/api/admin/cards/${cardId}/full-analysis`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setAnalysisError(data.error ?? "Analysis failed");
        return;
      }
      await loadOrder();
    } finally {
      setAnalyzingCard(null);
    }
  }

  async function removeCard(cardId: string) {
    if (!window.confirm("Are you sure you want to delete this card?")) return;
    setSaving(true);
    await adminFetch(`/api/admin/orders/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ cardDeleteIds: [cardId] }),
    });
    await loadOrder();
    setSaving(false);
  }

  const totals = useMemo(
    () => computeProductionOrderRunningTotals(cards, storeRules),
    [cards, storeRules],
  );
  const channelCounts = useMemo(() => {
    let instore = 0;
    let both = 0;
    for (const card of cards) {
      if (!purchasedCard(card)) continue;
      const channel =
        card.stockChannel === "instore" || card.stockChannel === "both"
          ? card.stockChannel
          : defaultBuybackStockChannel(card);
      if (channel === "instore") instore += 1;
      else both += 1;
    }
    return { instore, both };
  }, [cards]);

  async function printInStoreQr() {
    const copies = new Map<string, number>();
    for (const card of cards) {
      if (!purchasedCard(card) || !card.inventoryItemId) continue;
      const channel =
        card.stockChannel === "instore" || card.stockChannel === "both"
          ? card.stockChannel
          : defaultBuybackStockChannel(card);
      if (channel !== "instore") continue;
      copies.set(card.inventoryItemId, (copies.get(card.inventoryItemId) ?? 0) + 1);
    }
    if (!copies.size) {
      setPrintNote("Add the in-store cards to inventory before printing their QR codes.");
      return;
    }
    setPrintingQr(true);
    setPrintNote(null);
    try {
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
      if (!labels.length) {
        setPrintNote("No in-store label could be made.");
        return;
      }
      const { buildCardLabelPdfV1 } = await import("@/lib/inventory/card-label-pdf");
      const blob = await buildCardLabelPdfV1(labels, { perCopy: true });
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
      const stickers = labels.reduce((n, label) => n + label.copies, 0);
      setPrintNote(
        `${stickers} in-store ${stickers === 1 ? "sticker" : "stickers"} ready. Print at 100% (actual size) to the LabelWriter.`,
      );
    } catch (err) {
      setPrintNote(err instanceof Error ? err.message : "Could not make the labels");
    } finally {
      setPrintingQr(false);
    }
  }
  const cardCount = totals.totalCards;
  const cardOrderLabel = `${cardCount} card order`;
  const latestReopen =
    order?.reopenHistory && order.reopenHistory.length > 0
      ? [...order.reopenHistory].reverse()[0]
      : null;

  if (!order) {
    return (
      <AdminLayout>
        <p>Loading...</p>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h2 className="text-xl font-bold">{order.orderNumber}</h2>
            <span className="text-sm text-gray-500">{cardOrderLabel}</span>
          </div>
          {order.customerNotes ? (
            <p className="mt-1 text-sm text-[var(--text)]">{order.customerNotes}</p>
          ) : null}
          {priceNotes.length > 0 ? (
            <ul className="mt-2 space-y-1 text-sm text-[var(--text)]">
              {priceNotes.map((entry) => (
                <li key={entry.id}>
                  {entry.authorName}
                  {entry.cardName ? ` · ${entry.cardName}` : ""}
                  {entry.cash != null ? ` · cash $${entry.cash.toFixed(2)}` : ""}
                  {entry.credit != null ? ` · credit $${entry.credit.toFixed(2)}` : ""}
                  {" · "}
                  {entry.note}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2">
          {orderStillProcessing ? (
            <OrderProcessingStatus order={order} cards={cards} />
          ) : (
            <OrderStatusBadge status={order.status} />
          )}
          <OrderReadyEmailStatus order={order} customerEmail={customer?.email} />
          {latestReopen && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-right text-xs text-amber-950">
              <p className="font-semibold">
                Reopened {order.reopenHistory!.length} time
                {order.reopenHistory!.length === 1 ? "" : "s"}
              </p>
              <p className="mt-0.5 text-amber-900">
                {latestReopen.reopenedByName} ·{" "}
                {new Date(latestReopen.reopenedAt).toLocaleDateString()}
                {latestReopen.previousPurchaseAmount != null &&
                  ` · was $${latestReopen.previousPurchaseAmount.toFixed(2)}`}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        {customer ? (
          <div className="min-w-0 text-sm">
            <p className="font-medium text-gray-900">
              {customer.firstName} {customer.lastName}
            </p>
            <p className="text-gray-600">
              {customer.email} · {customer.phone}
            </p>
          </div>
        ) : (
          <div />
        )}

        {order.status !== "paid" && order.status !== "cancelled" && (
          <Button
            disabled={saving}
            className="shrink-0"
            onClick={() => adminAction({ action: "reprocess" })}
          >
            Reprocess cards
          </Button>
        )}
      </div>

      {saveError ? (
        <p className="mt-4 rounded-lg border border-red-400/40 bg-red-400/10 px-4 py-2 text-sm text-red-200">
          {saveError}
        </p>
      ) : null}
      {analysisError ? (
        <p className="mt-4 rounded-lg border border-red-400/40 bg-red-400/10 px-4 py-2 text-sm text-red-200">
          {analysisError}
        </p>
      ) : null}

      {shelfLines ? <ShelfReceipt lines={shelfLines} /> : null}
      <ClerkOrderSheet
        cards={cards}
        storeRules={storeRules}
        saving={saving}
        authorName={priceAuthor}
        showStockChannel={order.status === "paid"}
        onUpdate={updateCard}
        onRemove={(cardId) => void removeCard(cardId)}
        onPatched={patchCard}
        onReload={() => void loadOrder()}
      />
      <OrderOfferFooter
        orderStatus={order.status}
        totals={totals}
        offerType={order.offerType}
        completedAt={order.completedAt}
        purchaseAmount={order.purchaseAmount}
        saving={saving}
        onCompleteCash={() =>
          adminAction(
            {
              action: "complete_purchase",
              offerType: "cash",
            },
            { redirectToOrders: true },
          )
        }
        onCompleteTrade={() =>
          adminAction(
            {
              action: "complete_purchase",
              offerType: "trade",
            },
            { redirectToOrders: true },
          )
        }
        onCancelSale={() =>
          adminAction({ action: "cancel_sale" }, { redirectToOrders: true })
        }
        onReopen={(employeeName) =>
          adminAction({
            action: "reopen_order",
            employeeName,
          })
        }
        onAddToInventory={() =>
          adminAction({
            action: "add_to_inventory",
            channels: Object.fromEntries(
              cards.map((card) => [
                card.id,
                card.stockChannel === "instore" || card.stockChannel === "both"
                  ? card.stockChannel
                  : defaultBuybackStockChannel(card),
              ]),
            ),
          })
        }
        instoreCount={channelCounts.instore}
        onlineCount={channelCounts.both}
        onPrintInStoreQr={() => void printInStoreQr()}
        printingQr={printingQr}
        printNote={printNote}
      />
      <div className="h-28" aria-hidden />
    </AdminLayout>
  );
}

function ShelfReceipt({ lines }: { lines: ShelfLine[] }) {
  const suit = lines.filter((line) => line.channel !== "instore");
  const instore = lines.filter((line) => line.channel === "instore");
  return (
    <section className="mt-6 rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="text-base font-semibold text-gray-900">Added to inventory</h2>
      <ShelfGroup title="SUIT I" lines={suit} />
      <ShelfGroup title="In-store" lines={instore} />
    </section>
  );
}

function ShelfGroup({ title, lines }: { title: string; lines: ShelfLine[] }) {
  return (
    <div className="mt-4">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
        {title} · {lines.length}
      </h3>
      {lines.length ? (
        <ul className="mt-2 divide-y divide-gray-200">
          {lines.map((line) => (
            <li key={line.cardId} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm text-gray-900">
              <span>
                {line.name}
                {line.setName || line.cardNumber ? (
                  <span className="text-gray-500">
                    {" "}
                    · {[line.setName, line.cardNumber].filter(Boolean).join(" ")}
                  </span>
                ) : null}
              </span>
              <span className="text-gray-700">
                {line.ok
                  ? [line.shelfLocation || "Shelved", line.warning].filter(Boolean).join(" · ")
                  : line.warning || "Not added"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-gray-500">None</p>
      )}
    </div>
  );
}

function OrderOfferFooter({
  orderStatus,
  totals,
  offerType,
  completedAt,
  purchaseAmount,
  saving,
  onCompleteCash,
  onCompleteTrade,
  onCancelSale,
  onReopen,
  onAddToInventory,
  instoreCount = 0,
  onlineCount = 0,
  onPrintInStoreQr,
  printingQr = false,
  printNote,
}: {
  orderStatus: BuybackOrder["status"];
  totals: ReturnType<typeof computeProductionOrderRunningTotals>;
  offerType?: "cash" | "trade";
  completedAt?: string;
  purchaseAmount?: number;
  saving: boolean;
  onCompleteCash: () => void;
  onCompleteTrade: () => void;
  onCancelSale: () => void;
  onReopen: (employeeName: string) => void;
  onAddToInventory?: () => void;
  instoreCount?: number;
  onlineCount?: number;
  onPrintInStoreQr?: () => void;
  printingQr?: boolean;
  printNote?: string | null;
}) {
  const finalized = orderStatus === "paid" || orderStatus === "cancelled";
  const [showReopen, setShowReopen] = useState(false);
  const [employeeName, setEmployeeName] = useState("");
  const [reopenError, setReopenError] = useState<string | null>(null);

  function handleReopen() {
    setReopenError(null);
    const name = employeeName.trim();
    if (!name) {
      setReopenError("Enter your name to reopen this order.");
      return;
    }
    onReopen(name);
    setShowReopen(false);
    setEmployeeName("");
  }

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 px-4 py-4 shadow-[0_-4px_24px_rgba(0,0,0,0.08)] backdrop-blur-sm">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            {finalized ? "Finalized" : "Running total"}
          </p>
          {finalized ? (
            <>
              <p className="text-lg font-bold text-gray-900 capitalize">
                {orderStatus === "paid"
                  ? `Purchased · ${offerType ?? "cash"}`
                  : "Sale cancelled"}
              </p>
              {orderStatus === "paid" && purchaseAmount != null && (
                <p className="text-sm text-gray-700">
                  Paid ${purchaseAmount.toFixed(2)} · {totals.includedCount} card
                  {totals.includedCount === 1 ? "" : "s"}
                </p>
              )}
              {orderStatus === "paid" ? (
                <p className="text-sm text-gray-700">
                  Online & in-store {onlineCount} · In-store only {instoreCount}
                </p>
              ) : null}
              {printNote ? <p className="text-xs text-gray-500">{printNote}</p> : null}
              {completedAt && (
                <p className="text-xs text-gray-500">
                  {new Date(completedAt).toLocaleString()}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="text-lg font-bold text-gray-900">
                {totals.includedCount} card{totals.includedCount === 1 ? "" : "s"} ·
                Market ${totals.market.toFixed(2)}
              </p>
              <p className="text-sm text-gray-700">
                Cash ${totals.cash.toFixed(2)} · Trade ${totals.trade.toFixed(2)}
              </p>
            </>
          )}
        </div>
        {!finalized && (
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={saving || totals.includedCount === 0}
              onClick={onCompleteCash}
            >
              Cash ${totals.cash.toFixed(2)}
            </Button>
            <Button
              variant="secondary"
              disabled={saving || totals.includedCount === 0}
              onClick={onCompleteTrade}
            >
              Trade ${totals.trade.toFixed(2)}
            </Button>
            <Button
              variant="ghost"
              disabled={saving}
              className="text-red-600 hover:text-red-800"
              onClick={() => {
                if (window.confirm("Cancel this sale? No cards will be purchased.")) {
                  onCancelSale();
                }
              }}
            >
              Cancel sale
            </Button>
          </div>
        )}
        {finalized && (
          <div className="flex w-full flex-wrap items-start gap-2 sm:w-auto">
            {orderStatus === "paid" && onAddToInventory ? (
              <Button disabled={saving} onClick={onAddToInventory}>
                Add to inventory
              </Button>
            ) : null}
            {orderStatus === "paid" && onPrintInStoreQr ? (
              <Button variant="secondary" disabled={saving || printingQr || instoreCount === 0} onClick={onPrintInStoreQr}>
                {printingQr ? "Printing…" : "In-store QR"}
              </Button>
            ) : null}
            {!showReopen ? (
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => setShowReopen(true)}
              >
                Reopen order
              </Button>
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-xs font-medium text-amber-950">
                  Reopening is logged with your name
                </p>
                <input
                  value={employeeName}
                  onChange={(e) => setEmployeeName(e.target.value)}
                  placeholder="Your name"
                  className="mt-2 w-full rounded-lg border border-amber-200 px-3 py-2 text-sm sm:min-w-[200px]"
                />
                {reopenError && (
                  <p className="mt-1 text-xs text-red-600">{reopenError}</p>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button disabled={saving} onClick={handleReopen}>
                    Confirm reopen
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={saving}
                    onClick={() => {
                      setShowReopen(false);
                      setEmployeeName("");
                      setReopenError(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

